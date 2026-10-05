import {AppError} from './core.ts';
import type {Start} from './core.ts';
import type {DeliveryStorage,OwnMessage} from './evolution.ts';

export const MINIMUM_REPLY_DELAY_MS=5000;
export type ConversationControl={id:string;ai_enabled:boolean;control_version:number;deleting:boolean;replay?:boolean};
export interface WhatsAppControlPort {
 state(contact:string):Promise<ConversationControl|null>;
 pause(message:OwnMessage):Promise<ConversationControl|null>;
}
type ControlData={bot_ids:string[];human_ids:string[];pending:OwnMessage[];paused_version?:number};
type Checkpoint={epoch:number;version?:number;enabled?:boolean};
const empty=():ControlData=>({bot_ids:[],human_ids:[],pending:[]});

// Control events bypass the conversation's generation queue. Only short control
// mutations are serialized here; neither the five-second timer nor Evolution
// delivery holds this queue. Store identifiers, not message text.
export class WhatsAppDelivery {
 private controlTail:Promise<unknown>=Promise.resolve();
 private epoch=0;
 private sending=false;
 constructor(private storage:DeliveryStorage,private port:WhatsAppControlPort,
  private now=Date.now,private sleep=(ms:number)=>new Promise<void>(resolve=>setTimeout(resolve,ms))){}
 private serial<T>(fn:()=>Promise<T>):Promise<T>{
  const task=this.controlTail.then(fn);this.controlTail=task.catch(()=>undefined);return task;
 }
 private async data(){return await this.storage.get<ControlData>('whatsapp:control')??empty();}
 checkpoint():Checkpoint{return {epoch:this.epoch};}
 async started(checkpoint:Checkpoint,start:Start,contact:string):Promise<Start>{
  await this.reconcile(contact);
  const state=await this.port.state(contact);
  // Legacy agent_begin_v3 does not return control_version. Resolve it from the
  // scoped conversation while this run is pending, before any LLM/tool work.
  checkpoint.version=start.control_version??state?.control_version;
  checkpoint.enabled=start.ai_enabled===true&&state?.ai_enabled===true;
  const d=await this.data();
  const blocked=!state||state.deleting||checkpoint.version!==state.control_version||
   d.pending.length||d.paused_version!==undefined||checkpoint.epoch!==this.epoch;
  return {...start,control_version:checkpoint.version,...(blocked?{ai_enabled:false}:{})};
 }
 async observe(message:OwnMessage){
  const result=await this.serial(async()=>{
   const d=await this.data();
   if(d.bot_ids.includes(message.message_id)||d.human_ids.includes(message.message_id)||d.pending.some(x=>x.message_id===message.message_id))return 'ignored';
   if(d.pending.length>=100)throw new AppError('whatsapp_control_capacity',503);
   d.pending.push(message);
   // Echoes can reach the webhook before sendText returns its message ID.
   // Resolve them after its acknowledgement without blocking that webhook.
   if(!this.sending)this.epoch++;
   await this.storage.put('whatsapp:control',d);
   return this.sending?'observed':'human';
  });
  if(result==='human')await this.reconcile(message.contact);
  return result;
 }
 async reconcile(contact:string):Promise<void>{
  await this.serial(async()=>{
   if(this.sending)return;
   const d=await this.data();
   while(d.pending.length){
    const item=d.pending[0]!;
    if(d.bot_ids.includes(item.message_id)){d.pending.shift();continue;}
    let state:ConversationControl|null;
    try{state=await this.port.pause(item);}catch(e){
     // Rolling-deploy compatibility: local interruption remains durable if
     // an older database adapter still reports an active run.
     if(e instanceof AppError&&e.code==='conversation_busy'){await this.storage.put('whatsapp:control',d);return;}
     throw e;
    }
    if(!state){await this.storage.put('whatsapp:control',d);return;}
    if(!state.replay||!state.ai_enabled)d.paused_version=state.control_version;
    d.human_ids=[...d.human_ids,item.message_id].slice(-1000);
    d.pending.shift();
   }
   if(d.paused_version!==undefined){
    const state=await this.port.state(contact);
    // Only an explicit, newer operator resume can release a human takeover.
    if(state?.ai_enabled&&!state.deleting&&state.control_version>d.paused_version)delete d.paused_version;
   }
   await this.storage.put('whatsapp:control',d);
  });
 }
 async send(checkpoint:Checkpoint,contact:string,dispatch:()=>Promise<string>,handoff=false):Promise<string>{
  const readyAt=this.now();
  await this.reconcile(contact);
  // Recheck the deadline after waking; early timers must not shorten the wait.
  while(this.now()-readyAt<MINIMUM_REPLY_DELAY_MS)await this.sleep(MINIMUM_REPLY_DELAY_MS-(this.now()-readyAt));
  await this.reconcile(contact);
  const state=await this.port.state(contact);
  return this.serial(async()=>{
   const d=await this.data();
   if(!checkpoint.enabled||checkpoint.version===undefined||!state||state.deleting||
    state.control_version!==checkpoint.version||(!state.ai_enabled&&!handoff)||
    checkpoint.epoch!==this.epoch||d.pending.length||d.paused_version!==undefined)throw new AppError('delivery_cancelled',409);
   // Set synchronously before dispatch, then release the control queue.
   this.sending=true;
  }).then(async()=>{
   let id:string|undefined;
   try{id=await dispatch();return id;}
   finally{
    await this.serial(async()=>{
     const d=await this.data();
     if(id)d.bot_ids=[...d.bot_ids,id].slice(-1000);
     this.sending=false;
     const human=d.pending.some(x=>!d.bot_ids.includes(x.message_id));
     if(human)this.epoch++;
     d.pending=d.pending.filter(x=>!d.bot_ids.includes(x.message_id));
     await this.storage.put('whatsapp:control',d);
    });
    // If delivery was ambiguous, unknown own events conservatively keep the
    // conversation stopped. An accepted WhatsApp message cannot be withdrawn.
    await this.reconcile(contact);
   }
  });
 }
}

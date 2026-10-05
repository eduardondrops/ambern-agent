import test from 'node:test';
import assert from 'node:assert/strict';
import {AppError} from '../src/core.ts';
import {WhatsAppDelivery,MINIMUM_REPLY_DELAY_MS} from '../src/whatsapp-delivery.ts';
import type {ConversationControl,WhatsAppControlPort} from '../src/whatsapp-delivery.ts';
import {SupabaseRepository} from '../src/repository.ts';
const contact='5551999999999@s.whatsapp.net';
const own=(id='staff')=>({contact,message_id:id,request_id:'00000000-0000-8000-a000-000000000001'});
function fixture(){
 const map=new Map<string,unknown>();
 const storage={get:async<T>(key:string)=>structuredClone(map.get(key)) as T|undefined,put:async(key:string,v:unknown)=>{map.set(key,structuredClone(v));}};
 let state:ConversationControl|null={id:'conversation',ai_enabled:true,control_version:0,deleting:false},clock=0,sends=0;
 const pauses=new Set<string>();let busy=false;
 const port:WhatsAppControlPort={
  state:async()=>structuredClone(state),
  pause:async message=>{
   if(busy)throw new AppError('conversation_busy',409);
   if(state&&!pauses.has(message.request_id)){state.ai_enabled=false;state.control_version++;pauses.add(message.request_id);}
   return structuredClone(state);
  }
 };
 const waits:number[]=[];let onSleep:undefined|(()=>Promise<void>);
 const sleep=async(ms:number)=>{waits.push(ms);clock+=ms;if(onSleep)await onSleep();};
 const delivery=new WhatsAppDelivery(storage,port,()=>clock,sleep);
 const prepare=async(d=delivery)=>{const checkpoint=d.checkpoint();await d.started(checkpoint,{status:'pending',run_id:'run',ai_enabled:true,control_version:state?.control_version??0},contact);return checkpoint;};
 const send=async()=>{sends++;return 'bot-'+sends;};
 return {delivery,storage,port,sleep,prepare,send,waits,count:()=>sends,time:()=>clock,setTime:(v:number)=>{clock=v},state:()=>state,setState:(v:ConversationControl|null)=>{state=v},setBusy:(v:boolean)=>{busy=v},duringSleep:(fn:()=>Promise<void>)=>{onSleep=fn}};
}
test('every reply waits a fresh five seconds, even after a slow previous turn',async()=>{
 const f=fixture();const first=await f.prepare();await f.delivery.send(first,contact,f.send);
 f.setTime(f.time()+100000);
 const second=await f.prepare(),ready=f.time();await f.delivery.send(second,contact,f.send);
 assert.equal(f.time()-ready,5000);assert.deepEqual(f.waits,[5000,5000]);assert.equal(f.count(),2);
 assert.equal(MINIMUM_REPLY_DELAY_MS,5000);
});
test('early timer wakeups never shorten the five-second window',async()=>{
 const f=fixture();let clock=0;const waits:number[]=[];
 const d=new WhatsAppDelivery(f.storage,f.port,()=>clock,async ms=>{waits.push(ms);clock+=waits.length===1?1000:ms});
 const checkpoint=await f.prepare(d);await d.send(checkpoint,contact,f.send);
 assert.deepEqual(waits,[5000,4000]);assert.equal(clock,5000);
});
test('operator pause and even pause/resume during the wait cancel the old reply',async()=>{
 for(const resume of [false,true]){
  const f=fixture(),checkpoint=await f.prepare();
  f.duringSleep(async()=>{const s=f.state()!;s.ai_enabled=resume;s.control_version+=resume?2:1;});
  await assert.rejects(()=>f.delivery.send(checkpoint,contact,f.send),/delivery_cancelled/);assert.equal(f.count(),0);
 }
});
test('clinic reply interrupts waiting immediately and survives recreation until explicit resume',async()=>{
 const f=fixture(),checkpoint=await f.prepare();
 f.duringSleep(async()=>{await f.delivery.observe(own());});
 await assert.rejects(()=>f.delivery.send(checkpoint,contact,f.send),/delivery_cancelled/);
 assert.equal(f.state()!.ai_enabled,false);assert.equal(f.count(),0);
 const recreated=new WhatsAppDelivery(f.storage,f.port,()=>f.time(),f.sleep);
 f.duringSleep(async()=>{});
 const old=await f.prepare(recreated);await assert.rejects(()=>recreated.send(old,contact,f.send),/delivery_cancelled/);
 const s=f.state()!;s.ai_enabled=true;s.control_version++;
 const next=await f.prepare(recreated);assert.equal(await recreated.send(next,contact,f.send),'bot-1');
 assert.equal(await recreated.observe(own()),'ignored');assert.equal(s.ai_enabled,true);
});
test('human takeover while generation is busy stays durable and is reconciled after completion',async()=>{
 const f=fixture();f.setBusy(true);
 assert.equal(await f.delivery.observe(own()),'human');
 const checkpoint=f.delivery.checkpoint();
 const start=await f.delivery.started(checkpoint,{status:'pending',run_id:'run',ai_enabled:true},contact);
 assert.equal(start.ai_enabled,false);
 f.setBusy(false);await f.delivery.reconcile(contact);
 assert.equal(f.state()!.ai_enabled,false);
 assert.equal((await f.storage.get<any>('whatsapp:control')).pending.length,0);
});
test('bot echoes arriving before or after the send acknowledgement do not pause the clinic',async()=>{
 const f=fixture(),checkpoint=await f.prepare();
 await f.delivery.send(checkpoint,contact,async()=>{
  assert.equal(await f.delivery.observe(own('bot-1')),'observed');
  return f.send();
 });
 assert.equal(f.state()!.ai_enabled,true);
 assert.equal(await f.delivery.observe(own('bot-1')),'ignored');
 assert.equal(f.state()!.control_version,0);
});
test('a distinct staff reply during an in-flight send pauses subsequent replies',async()=>{
 const f=fixture(),checkpoint=await f.prepare();
 await f.delivery.send(checkpoint,contact,async()=>{await f.delivery.observe(own('staff'));return f.send();});
 assert.equal(f.state()!.ai_enabled,false);
 const next=await f.prepare();await assert.rejects(()=>f.delivery.send(next,contact,f.send),/delivery_cancelled/);
 assert.equal(f.count(),1);
});
test('database failure or a deleting conversation prevents dispatch',async()=>{
 for(const failure of [false,true]){
  const f=fixture(),checkpoint=await f.prepare();
  if(failure)f.port.state=async()=>{throw new AppError('database_unreachable',503)};
  else f.state()!.deleting=true;
  await assert.rejects(()=>f.delivery.send(checkpoint,contact,f.send));
  assert.equal(f.count(),0);
 }
});
test('policy handoff notice still waits five seconds and is sent once without external takeover',async()=>{
 const f=fixture(),checkpoint=await f.prepare();f.state()!.ai_enabled=false;
 await f.delivery.send(checkpoint,contact,f.send,true);
 assert.equal(f.time(),5000);assert.equal(f.count(),1);
});
test('an own message before the first inbound run stops that run without creating a phantom patient message',async()=>{
 const f=fixture();f.setState(null);await f.delivery.observe(own());
 f.setState({id:'new',ai_enabled:true,control_version:0,deleting:false});
 const cp=f.delivery.checkpoint(),s=await f.delivery.started(cp,{status:'pending',run_id:'run',ai_enabled:true},contact);
 assert.equal(s.ai_enabled,false);assert.equal(f.state()!.ai_enabled,false);
});
test('Supabase handoff uses one atomic RPC with trusted organization, agent and contact',async()=>{
 const calls:{url:string;body:any}[]=[];
 let state={id:'conversation',ai_enabled:true,control_version:0,deleting:false};
 const repo=new SupabaseRepository({url:'https://db.test',key:'fake',organization:'trusted-org',agent:'trusted-agent'},async(input,init)=>{
  const url=new URL(String(input));calls.push({url:url.toString(),body:init?.body?JSON.parse(String(init.body)):null});
  if(url.pathname.endsWith('/contacts')){assert.equal(url.searchParams.get('organization_id'),'eq.trusted-org');assert.equal(url.searchParams.get('external_id'),'eq.'+contact);return Response.json([{id:'contact'}]);}
  if(url.pathname.endsWith('/conversations')){assert.equal(url.searchParams.get('organization_id'),'eq.trusted-org');assert.equal(url.searchParams.get('agent_id'),'eq.trusted-agent');return Response.json([state]);}
  if(url.pathname.endsWith('/whatsapp_handoff')){state={...state,ai_enabled:false,control_version:1};return Response.json(state);}
  throw Error('unexpected request');
 });
 assert.equal((await repo.whatsappState(contact))?.control_version,0);
 assert.equal((await repo.whatsappPause(own()))?.ai_enabled,false);
 const body=calls.find(x=>x.body)?.body;
 assert.equal(body.p_org,'trusted-org');assert.equal(body.p_agent,'trusted-agent');assert.equal(body.p_contact,contact);
 assert.equal(calls.filter(x=>x.body).length,1);
 await assert.rejects(()=>repo.whatsappState('group@g.us'),/invalid_contact/);
});

test('legacy begin without a control version reads the current version so resume works after the first takeover',async()=>{
 const f=fixture(),state=f.state()!;state.control_version=7;
 const cp=f.delivery.checkpoint();
 const start=await f.delivery.started(cp,{status:'pending',run_id:'run',ai_enabled:true},contact);
 assert.equal(start.control_version,7);
 assert.equal(await f.delivery.send(cp,contact,f.send),'bot-1');
});

test('replaying a database-committed handoff after explicit resume never leaves the local pause stuck',async()=>{
 const f=fixture(),s=f.state()!;s.control_version=4;
 f.port.pause=async()=>({...s,replay:true});
 await f.delivery.observe(own());
 const cp=await f.prepare();
 assert.equal(await f.delivery.send(cp,contact,f.send),'bot-1');
});
test('calendar preflight rejects paused, deleting and stale control before dispatch',async()=>{
 let state={id:'conversation',ai_enabled:true,control_version:3,deleting:false};
 const repo=new SupabaseRepository({url:'https://db.test',key:'fake',organization:'org',agent:'agent'},async input=>{
  return Response.json(String(input).includes('/contacts?')?[{id:'contact'}]:[state]);
 });
 await repo.assertWhatsAppActive(contact,3);
 await assert.rejects(()=>repo.assertWhatsAppActive(contact,2),/conversation_interrupted/);
 state={...state,ai_enabled:false};await assert.rejects(()=>repo.assertWhatsAppActive(contact,3),/conversation_interrupted/);
 state={...state,ai_enabled:true,deleting:true};await assert.rejects(()=>repo.assertWhatsAppActive(contact,3),/conversation_interrupted/);
});
test('Supabase interruption remains a typed control error rather than a database outage',async()=>{
 const repo=new SupabaseRepository({url:'https://db.test',key:'fake',organization:'org',agent:'agent'},async()=>Response.json({message:'conversation_interrupted'},{status:400}));
 await assert.rejects(()=>repo.finish('run','reply','active','fake',{}),(e:unknown)=>e instanceof AppError&&e.code==='conversation_interrupted'&&e.status===409);
});

import type {OwnMessage} from './evolution.ts';
import type {ConversationControl} from './whatsapp-delivery.ts';
import type {Patient} from './secretary.ts';
import type {PlaygroundSnapshot} from './playground.ts';
import {readMemory} from './memory.ts';
import type {Memory} from './memory.ts';
import {AppError} from './core.ts';
import type {Input,Repository,Start} from './core.ts';
export class SupabaseRepository implements Repository {
  booking?:Repository['booking'];
  playgroundSecretary=false;
  patientContact?:string;
  constructor(private config:{url:string;key:string;organization:string;agent:string},private transport:typeof fetch=(input,init)=>globalThis.fetch(input,init)){}
  async rpc(name:string,body:Record<string,unknown>):Promise<any>{
    let response:Response;
    try {response=await this.transport(this.config.url+'/rest/v1/rpc/'+name,{method:'POST',headers:{apikey:this.config.key,Authorization:'Bearer '+this.config.key,'Content-Type':'application/json'},body:JSON.stringify(body),signal:AbortSignal.timeout(15000)});}catch{throw new AppError('database_unreachable',503);}
    if(!response.ok){
      const data=await response.json().catch(()=>({})) as {message?:string};
      if(['conversation_interrupted','conversation_busy','request_conflict','conversation_not_found','pause_required','reminder_human_active','conversation_deleting','conversation_deleted','deletion_preview_changed','deletion_scope_conflict','knowledge_capacity'].includes(data.message??'')) throw new AppError(data.message!,409);
      throw new AppError('database_failed',503);
    }
    return response.status===204?null:response.json();
  }
  begin(input:Input):Promise<Start>{return this.rpc(this.playgroundSecretary?'agent_begin_v5':'agent_begin_v3',{p_org:this.config.organization,p_agent:this.config.agent,p_request:input.request_id,p_contact:input.contact,p_message:input.message});}
  async finish(run:string,reply:string,state:string,model:string,usage:Record<string,unknown>,memory:Memory={}){await this.rpc('agent_finish_v2',{p_org:this.config.organization,p_run:run,p_reply:reply,p_state:state,p_model:model,p_usage:usage,p_memory:memory});}
  async fail(run:string,code:string){await this.rpc('agent_fail',{p_org:this.config.organization,p_run:run,p_code:code});}
  async select(table:string,params:Record<string,string>):Promise<any[]> {
    let response:Response;
    try{response=await this.transport(this.config.url+'/rest/v1/'+table+'?'+new URLSearchParams({...params,organization_id:'eq.'+this.config.organization}),{headers:{apikey:this.config.key,Authorization:'Bearer '+this.config.key},signal:AbortSignal.timeout(15000)});}catch{throw new AppError('database_unreachable',503);}
    if(!response.ok)throw new AppError('database_failed',503);
    return response.json();
  }
  async whatsappState(contact:string):Promise<ConversationControl|null>{
    if(!/^\d{7,16}@s\.whatsapp\.net$/.test(contact))throw new AppError('invalid_contact',400);
    const contacts=await this.select('contacts',{select:'id',external_id:'eq.'+contact,limit:'1'});
    if(!contacts[0])return null;
    const rows=await this.select('conversations',{select:'id,ai_enabled,control_version,deleting',contact_id:'eq.'+contacts[0].id,agent_id:'eq.'+this.config.agent,limit:'1'});
    return rows[0]??null;
  }
  async whatsappPause(message:OwnMessage):Promise<ConversationControl|null>{
    if(!/^\d{7,16}@s\.whatsapp\.net$/.test(message.contact))throw new AppError('invalid_contact',400);
    return this.rpc('whatsapp_handoff',{p_org:this.config.organization,p_agent:this.config.agent,p_contact:message.contact,p_request:message.request_id});
  }
  async assertWhatsAppActive(contact:string,version:number){
    const state=await this.whatsappState(contact);
    if(!Number.isInteger(version)||!state||!state.ai_enabled||state.deleting||state.control_version!==version)throw new AppError('conversation_interrupted',409);
  }
  async patient(phone:string,name?:string,insurance?:boolean):Promise<Patient|null>{const p=await this.rpc('playground_patient',{p_org:this.config.organization,p_agent:this.config.agent,p_phone:phone,p_name:name??null,p_insurance:insurance??null});if(p&&this.patientContact)await this.rpc('conversation_patient_bind',{p_org:this.config.organization,p_agent:this.config.agent,p_contact:this.patientContact,p_patient:p.id});return p;}
  control(contact:string,request:string,action:string,content:string){return this.rpc('playground_control',{p_org:this.config.organization,p_agent:this.config.agent,p_contact:contact,p_request:request,p_action:action,p_content:content});}
  async snapshot(contact:string):Promise<PlaygroundSnapshot> {
    // The web adapter supplies the signed-session namespace; no arbitrary JID lookup.
    if(!/^web-[0-9a-f-]{36}-[0-9a-f-]{36}$/i.test(contact))throw new AppError('invalid_contact',400);
    const empty:PlaygroundSnapshot={state:'active',memory:{},runs:[]};
    const contacts=await this.select('contacts',{select:'id',external_id:'eq.'+contact,limit:'1'});
    if(!contacts[0])return empty;
    const conversations=await this.select('conversations',{select:'id,state,memory',contact_id:'eq.'+contacts[0].id,agent_id:'eq.'+this.config.agent,limit:'1'});
    if(!conversations[0])return empty;
    const c=conversations[0];
    const runs=await this.select('agent_runs',{select:'id,request_id,input,reply,status,error_code,model,created_at',conversation_id:'eq.'+c.id,order:'created_at.desc,id.desc',limit:'40'});
    const actions=this.playgroundSecretary?await this.select('playground_actions',{select:'id,action,content,created_at',conversation_id:'eq.'+c.id,order:'created_at.desc',limit:'40'}):[];
    const op=this.playgroundSecretary?await this.select('operator_messages',{select:'id,kind,content,created_at',conversation_id:'eq.'+c.id,order:'created_at.desc',limit:'40'}):[];
    return {state:c.state,memory:readMemory(c.memory),runs:runs.reverse(),actions:[...actions,...op.map(m=>({...m,action:m.kind}))].sort((a,b)=>a.created_at.localeCompare(b.created_at))};
  }

}

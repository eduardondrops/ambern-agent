import type {Memory} from './memory.ts';
import {AppError} from './core.ts';
import type {Input,Repository,Start} from './core.ts';
export class SupabaseRepository implements Repository {
  constructor(private config:{url:string;key:string;organization:string;agent:string},private transport:typeof fetch=(input,init)=>globalThis.fetch(input,init)){}
  async rpc(name:string,body:Record<string,unknown>):Promise<any>{
    let response:Response;
    try {response=await this.transport(this.config.url+'/rest/v1/rpc/'+name,{method:'POST',headers:{apikey:this.config.key,Authorization:'Bearer '+this.config.key,'Content-Type':'application/json'},body:JSON.stringify(body),signal:AbortSignal.timeout(15000)});}catch{throw new AppError('database_unreachable',503);}
    if(!response.ok){
      const data=await response.json().catch(()=>({})) as {message?:string};
      if(['conversation_busy','request_conflict'].includes(data.message??'')) throw new AppError(data.message!,409);
      throw new AppError('database_failed',503);
    }
    return response.status===204?null:response.json();
  }
  begin(input:Input):Promise<Start>{return this.rpc('agent_begin_v3',{p_org:this.config.organization,p_agent:this.config.agent,p_request:input.request_id,p_contact:input.contact,p_message:input.message});}
  async finish(run:string,reply:string,state:string,model:string,usage:Record<string,unknown>,memory:Memory={}){await this.rpc('agent_finish_v2',{p_org:this.config.organization,p_run:run,p_reply:reply,p_state:state,p_model:model,p_usage:usage,p_memory:memory});}
  async fail(run:string,code:string){await this.rpc('agent_fail',{p_org:this.config.organization,p_run:run,p_code:code});}
}

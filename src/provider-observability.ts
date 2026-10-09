import {AppError,type Provider,type Completion} from './core.ts';
import {ProviderError,type ProviderDiagnostic} from './provider-errors.ts';
import type {CalendarStorage} from './google-calendar.ts';
type Purpose='interpretation'|'wording'|'other';
export type ProviderMetrics={day:string;http_requests:number;successful:number;failed:number;cooldown_skipped:number;prompt_tokens:number;completion_tokens:number;by_purpose:Record<Purpose,number>;last_call?:{purpose:Purpose;http_requests:number;latency_ms:number;status:'success'|'failed'|'cooldown';at:string;code?:string}};
const count=(v:unknown)=>typeof v==='number'&&Number.isSafeInteger(v)&&v>=0&&v<=1e9?v:0;

// Operational metadata only. Never persist model input/output or raw error bodies here.
export function trackedProvider(provider:Provider,storage:Pick<CalendarStorage,'put'|'delete'>&Partial<Pick<CalendarStorage,'get'>>,now=Date.now):Provider {
 return {async complete(...args){
  const name=args[1]?.schemaName,purpose:Purpose=name==='secretary_plan'?'interpretation':name==='secretary_reply'?'wording':'other',started=now();
  const record=async(status:'success'|'failed'|'cooldown',requests:number,result?:Completion,error?:AppError)=>{
   try{
    const day=new Date(now()).toISOString().slice(0,10),old=await storage.get?.<ProviderMetrics>('llm-metrics');
    const metrics:ProviderMetrics=old?.day===day?old:{day,http_requests:0,successful:0,failed:0,cooldown_skipped:0,prompt_tokens:0,completion_tokens:0,by_purpose:{interpretation:0,wording:0,other:0}};
    metrics.http_requests=count(metrics.http_requests)+requests;
    const counter=status==='success'?'successful':status==='failed'?'failed':'cooldown_skipped';metrics[counter]=count(metrics[counter])+1;
    metrics.by_purpose={interpretation:count(metrics.by_purpose?.interpretation),wording:count(metrics.by_purpose?.wording),other:count(metrics.by_purpose?.other)};metrics.by_purpose[purpose]+=requests;
    metrics.prompt_tokens=count(metrics.prompt_tokens)+count(result?.usage.prompt_tokens);metrics.completion_tokens=count(metrics.completion_tokens)+count(result?.usage.completion_tokens);
    metrics.last_call={purpose,http_requests:requests,latency_ms:Math.max(0,now()-started),status,at:new Date(now()).toISOString(),...(error&&/^provider_[a-z_]{1,60}$/.test(error.code)?{code:error.code}:{})};
    await storage.put('llm-metrics',metrics);
   }catch{/* Telemetry failure must not change an appointment or the response outcome. */}
  };
  // Respect the actual retry hint across turns/restarts, with a one-minute floor.
  // Blocking a call never refreshes the original failure clock or tries another model.
  const previous=await storage.get?.<{code:string;at:string}&Partial<ProviderDiagnostic>>('last-llm-error').catch(()=>undefined);
  const age=previous?now()-Date.parse(previous.at):NaN;
  const wait=Math.max(60000,count(previous?.retry_after_ms));
  if(previous?.code==='provider_rate_limited'&&age>=0&&age<wait){
   await record('cooldown',0);
   throw new ProviderError('provider_rate_limited',{http_status:previous.http_status??429,parameter:previous.parameter??'unknown',response_format:previous.response_format??'text',schema_name:previous.schema_name??'other',compatibility_attempted:previous.compatibility_attempted??false,rate_limit_source:previous.rate_limit_source??'unknown',retry_after_ms:Math.ceil(wait-age),attempts:0,retry_managed:true});
  }
  try{
   const result=await provider.complete(...args);
   await record('success',count(result.telemetry?.http_requests)||count(result.recovery?.attempts)||1,result);
   await storage.put('last-llm-model',{model:result.model,at:new Date(now()).toISOString()}).catch(()=>undefined);
   await storage.delete('last-llm-error').catch(()=>undefined);
   if(result.recovery)await storage.put('last-llm-recovery',{...result.recovery,model:result.model,at:new Date(now()).toISOString()}).catch(()=>undefined);
   return result;
  }catch(error){
   await record('failed',error instanceof ProviderError?count(error.diagnostic.attempts)||1:1,undefined,error instanceof AppError?error:undefined);
   if(error instanceof AppError&&/^provider_[a-z_]{1,60}$/.test(error.code)){
    await storage.put('last-llm-error',{code:error.code,at:new Date(now()).toISOString(),...(error instanceof ProviderError?error.diagnostic:{})}).catch(()=>undefined);
   }
   throw error;
  }
 }};
}


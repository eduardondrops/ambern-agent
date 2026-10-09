import {AppError} from './core.ts';
import {providerErrorCode,ProviderError,rejectedParameter,structuredOutputRefusal,optionalParameterRefusal,rateLimitDiagnostic} from './provider-errors.ts';
import type {ProviderDiagnostic} from './provider-errors.ts';
import type {Provider,Message,Completion,CompletionOptions} from './core.ts';
export type RecoveryModel={model:string;format?:'json_schema'|'json_object'};
export type ChatProviderConfig={provider:'openrouter'|'openai';key:string;model:string;fallbackModel?:string;timeoutMs?:number;attemptTimeoutMs?:number;recoveryModels?:RecoveryModel[]};
const plain=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==='object'&&!Array.isArray(v);
const modelID=(s:string)=>s.replace(/:free$/,'');
export class ChatProvider implements Provider {
 constructor(private config:ChatProviderConfig,private transport:typeof fetch=(input,init)=>globalThis.fetch(input,init)){}
 async complete(messages:Message[],options?:CompletionOptions):Promise<Completion>{
  const url=this.config.provider==='openrouter'?'https://openrouter.ai/api/v1/chat/completions':'https://api.openai.com/v1/chat/completions';
  const schemaName=options?.schemaName??'response';
  const wording=schemaName==='secretary_reply',started=Date.now();
  const body:Record<string,any>={...(!wording&&this.config.provider==='openrouter'&&this.config.fallbackModel&&this.config.fallbackModel!==this.config.model?{models:[this.config.model,this.config.fallbackModel]}:{model:this.config.model}),messages,max_tokens:wording?512:1200,temperature:0.2,...(options?.schema?{response_format:{type:'json_schema',json_schema:{name:schemaName,strict:true,schema:options.schema}},...(this.config.provider==='openrouter'?{provider:{require_parameters:true},reasoning:{enabled:false}}:{})}:this.config.provider==='openrouter'?{response_format:{type:'json_object'},reasoning:{enabled:false}}:{})};
  const peers=!wording&&this.config.provider==='openrouter'?(this.config.recoveryModels??[]).filter(p=>/^[-a-zA-Z0-9_./:]{1,160}$/.test(p.model)&&p.model!==this.config.model).slice(0,2):[];
  const managed=peers.length>0||wording,maximum=wording?1:managed?4:2,deadline=AbortSignal.timeout(wording?Math.min(this.config.timeoutMs??4000,4000):this.config.timeoutMs??45000);
  const failed=new Set<string>();let compatibility=false,fallback=false,previousError:string|undefined;
  let schemaInstruction=false;
  const explainSchema=()=>{
   if(options?.schema&&!schemaInstruction){body.messages=[...messages,{role:'system',content:'Retorne somente um objeto JSON com os campos do esquema solicitado: '+JSON.stringify(options.schema)+'. Use null quando não houver informação explícita. Não acrescente campos.'}];schemaInstruction=true;}
  };
  for(let attempt=1;attempt<=maximum;attempt++){
   let http=0,upstream:unknown,actualModel:string|undefined,supportMismatch=false,rate:Partial<ProviderDiagnostic>={};
   const diagnostic=():ProviderDiagnostic=>({http_status:http,parameter:rejectedParameter(upstream),response_format:body.response_format?.type??'text',schema_name:['secretary_plan','secretary_reply','response','reply'].includes(schemaName)?schemaName as ProviderDiagnostic['schema_name']:'other',compatibility_attempted:compatibility,attempts:attempt,latency_ms:Date.now()-started,...rate,...(managed?{fallback_attempted:fallback,retry_managed:true}:{})});
   const error=(code:string)=>new ProviderError(code,diagnostic());
   const signal=managed&&this.config.attemptTimeoutMs?AbortSignal.any([deadline,AbortSignal.timeout(this.config.attemptTimeoutMs)]):deadline;
   try{
    let response:Response;
    try{response=await this.transport(url,{method:'POST',headers:{Authorization:'Bearer '+this.config.key,'Content-Type':'application/json'},body:JSON.stringify(body),signal});}
    catch(e){throw error(e instanceof Error&&['TimeoutError','AbortError'].includes(e.name)?'provider_timeout':'provider_unreachable');}
    http=response.status;
    rate=rateLimitDiagnostic(http,response.headers,undefined);
    let data:any;
    try{data=await response.json();}catch(e){
     if(signal.aborted||e instanceof Error&&['TimeoutError','AbortError'].includes(e.name))throw error('provider_timeout');
     throw error(response.ok?'provider_invalid_response':providerErrorCode(response.status));
    }
    upstream=plain(data?.error)?data.error:undefined;
    const status=!response.ok?response.status:upstream?Number.isInteger((upstream as any).code)?(upstream as any).code:0:undefined;
    if(status!==undefined){
     rate=rateLimitDiagnostic(status,response.headers,(upstream as any)?.metadata);
     // Each optional parameter can be removed once; all adjustments share the
     // same total budget as failover. Format and reasoning refusals may coexist.
     if(attempt<maximum&&!deadline.aborted&&this.config.provider==='openrouter'){
      if(body.response_format?.type==='json_schema'&&structuredOutputRefusal(status,upstream)){
       body.response_format={type:'json_object'};explainSchema();compatibility=true;previousError=providerErrorCode(status);continue;
      }
      const optional=optionalParameterRefusal(status,upstream);
      if(optional&&body[optional]!==undefined){delete body[optional];compatibility=true;previousError=providerErrorCode(status);continue;}
     }
     const refusal=structuredOutputRefusal(status,upstream)||!!optionalParameterRefusal(status,upstream);
     const rejected=error(providerErrorCode(status,(upstream as any)?.metadata));
     supportMismatch=refusal;
     throw rejected;
    }
    actualModel=typeof data?.model==='string'?data.model:undefined;
    const choice=data?.choices?.[0];
    if(choice?.finish_reason==='content_filter'||choice?.message?.refusal)throw error('provider_permission_denied');
    if(choice?.finish_reason==='length')throw error('provider_truncated_response');
    const text=choice?.message?.content;
    if(typeof text!=='string'||!text.trim()||text.length>6000)throw error('provider_invalid_response');
    // Syntax/shape recovery only. The consumer still grounds facts, intent and consent.
    if(options?.schema||options?.validate){try{const value=JSON.parse(text);if(!plain(value)||options?.validate&&!options.validate(value))throw Error();}catch{throw error('provider_invalid_response');}}
    return {text:text.trim(),model:actualModel??body.model??this.config.model,usage:plain(data.usage)?data.usage:{},telemetry:{http_requests:attempt,latency_ms:Date.now()-started},...(attempt>1?{recovery:{attempts:attempt,fallback_used:fallback,compatibility_changed:compatibility,previous_error:previousError!}}:{})};
   }catch(e){
    const failure=e instanceof ProviderError?e:error(e instanceof AppError?e.code:'provider_failed');
    const eligible=['provider_unavailable','provider_timeout','provider_unreachable','provider_model_unavailable','provider_truncated_response','provider_invalid_response'].includes(failure.code)||supportMismatch;
    if(!managed||!eligible||attempt===maximum||deadline.aborted)throw failure;
    failed.add(modelID(body.model??this.config.model));if(actualModel)failed.add(modelID(actualModel));
    const next=peers.find(p=>!failed.has(modelID(p.model)));
    if(!next)throw failure;
    // Never replay an inference that already failed; peers use the clinic's own credential.
    body.model=next.model;delete body.models;body.max_tokens=2048;
    if(next.format==='json_object'){body.response_format={type:'json_object'};explainSchema();}
    fallback=true;previousError=failure.code;
   }
  }
  throw new AppError('provider_failed',503);
 }
}


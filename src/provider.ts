import {AppError} from './core.ts';
import {providerErrorCode,ProviderError,rejectedParameter,structuredOutputRefusal} from './provider-errors.ts';
import type {Provider,Message,Completion,CompletionOptions} from './core.ts';
export class ChatProvider implements Provider {
 constructor(private config:{provider:'openrouter'|'openai';key:string;model:string;fallbackModel?:string;timeoutMs?:number},private transport:typeof fetch=(input,init)=>globalThis.fetch(input,init)){}
 async complete(messages:Message[],options?:CompletionOptions):Promise<Completion>{
  const url=this.config.provider==='openrouter'?'https://openrouter.ai/api/v1/chat/completions':'https://api.openai.com/v1/chat/completions';
  const schemaName=options?.schemaName??'response';
  const body:Record<string,any>={...(this.config.provider==='openrouter'&&this.config.fallbackModel&&this.config.fallbackModel!==this.config.model?{models:[this.config.model,this.config.fallbackModel]}:{model:this.config.model}),messages,max_tokens:1200,temperature:0.2,...(options?.schema?{response_format:{type:'json_schema',json_schema:{name:schemaName,strict:true,schema:options.schema}},...(this.config.provider==='openrouter'?{provider:{require_parameters:true},reasoning:{enabled:false}}:{})}:this.config.provider==='openrouter'?{response_format:{type:'json_object'},reasoning:{enabled:false}}:{})};
  // One deadline spans format negotiation; this does not repeat any business tool.
  const signal=AbortSignal.timeout(this.config.timeoutMs??45000);
  for(let attempt=0;attempt<2;attempt++){
   let response:Response;
   try{response=await this.transport(url,{method:'POST',headers:{Authorization:'Bearer '+this.config.key,'Content-Type':'application/json'},body:JSON.stringify(body),signal});}
   catch(error){throw new AppError(error instanceof Error&&['TimeoutError','AbortError'].includes(error.name)?'provider_timeout':'provider_unreachable',503);}
   let data:any;
   try{data=await response.json();}catch{
    if(!response.ok)throw new ProviderError(providerErrorCode(response.status),{http_status:response.status,parameter:'unknown',response_format:body.response_format?.type??'text',schema_name:['secretary_plan','secretary_reply','response','reply'].includes(schemaName)?schemaName as 'secretary_plan'|'secretary_reply'|'response'|'reply':'other',compatibility_attempted:attempt>0});
    throw new AppError('provider_invalid_response',502);
   }
   const envelope=data?.error&&typeof data.error==='object'&&!Array.isArray(data.error)?data.error:undefined;
   const status=!response.ok?response.status:envelope?Number.isInteger(envelope.code)?envelope.code:0:undefined;
   if(status!==undefined){
    if(attempt===0&&this.config.provider==='openrouter'&&body.response_format?.type==='json_schema'&&structuredOutputRefusal(status,envelope)){
     body.response_format={type:'json_object'};
     // Keep routing/model/temperature/token limits unchanged; server grounding and
     // validation still reject invented slots, invalid JSON and unsupported actions.
     body.messages=[...messages,{role:'system',content:'Retorne somente um objeto JSON com os campos do esquema solicitado: '+JSON.stringify(options!.schema)+'. Use null quando não houver informação explícita. Não acrescente campos.'}];
     continue;
    }
    throw new ProviderError(providerErrorCode(status,envelope?.metadata),{http_status:response.status,parameter:rejectedParameter(envelope),response_format:body.response_format?.type??'text',schema_name:['secretary_plan','secretary_reply','response','reply'].includes(schemaName)?schemaName as 'secretary_plan'|'secretary_reply'|'response'|'reply':'other',compatibility_attempted:attempt>0});
   }
   const text=data?.choices?.[0]?.message?.content;
   if(data?.choices?.[0]?.finish_reason==='length')throw new AppError('provider_truncated_response',502);
   if(typeof text!=='string'||!text.trim()||text.length>6000)throw new AppError('provider_invalid_response',502);
   return {text:text.trim(),model:typeof data.model==='string'?data.model:this.config.model,usage:data.usage&&typeof data.usage==='object'?data.usage:{}};
  }
  throw new AppError('provider_failed',503);
 }
}

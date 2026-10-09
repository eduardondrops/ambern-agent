import {AppError} from './core.ts';

export const providerErrorMessages:Record<string,string>={
  "provider_insufficient_credits": "O provedor de IA recusou a chamada por saldo ou limite financeiro insuficiente. Confira o saldo da conta e o limite da chave em Painel → Integrações. O histórico foi preservado.",
  "provider_key_limit_exceeded": "O limite financeiro desta chave de IA foi atingido. Confira o limite da chave em Painel → Integrações. O histórico foi preservado.",
  "provider_budget_limited": "O provedor está com o orçamento de chamadas simultâneas ocupado. Aguarde antes de tentar novamente. O histórico foi preservado.",
  "provider_invalid_key": "O provedor recusou a chave de IA. Confira a credencial da clínica em Integrações. O histórico foi preservado.",
  "provider_permission_denied": "O provedor recusou o acesso ao modelo. Confira as permissões da conta e do modelo. O histórico foi preservado.",
  "provider_request_invalid": "O provedor recusou os parâmetros da chamada de IA. A Ambern precisa conferir a configuração. O histórico foi preservado.",
  "provider_model_unavailable": "Não há um endpoint disponível para o modelo e os parâmetros configurados. Confira o modelo em Integrações. O histórico foi preservado.",
  "provider_timeout": "O provedor de IA não respondeu a tempo. Tente novamente em alguns instantes. O histórico foi preservado.",
  "provider_unavailable": "O provedor de IA está temporariamente indisponível. Tente novamente em alguns instantes. O histórico foi preservado."
};

// Persist only a controlled category, never upstream text, prompts or credentials.
export function providerErrorCode(status:number,metadata?:unknown):string {
 const source=metadata&&typeof metadata==='object'&&!Array.isArray(metadata)?(metadata as Record<string,unknown>).limit_source:undefined;
 if(status===402){
  if(source==='openrouter_key_limit')return 'provider_key_limit_exceeded';
  if(source==='openrouter_in_flight_budget')return 'provider_budget_limited';
  return 'provider_insufficient_credits';
 }
 if(status===401)return 'provider_invalid_key';
 if(status===403)return 'provider_permission_denied';
 if(status===400||status===422)return 'provider_request_invalid';
 if(status===404)return 'provider_model_unavailable';
 if(status===429)return 'provider_rate_limited';
 if(status===408||status===504)return 'provider_timeout';
 if([500,502,503].includes(status))return 'provider_unavailable';
 return 'provider_failed';
}

// Only read-only interpretation is retried. Financial/configuration errors need intervention.
export function transientProviderError(error:unknown):boolean {
 return error instanceof AppError&&!(error instanceof ProviderError&&error.diagnostic.retry_managed)&&['provider_unavailable','provider_timeout','provider_unreachable'].includes(error.code);
}

export type ProviderDiagnostic={
 http_status:number;
 parameter:'response_format'|'reasoning'|'max_tokens'|'temperature'|'model'|'messages'|'unknown';
 response_format:'json_schema'|'json_object'|'text';
 schema_name:'secretary_plan'|'secretary_reply'|'response'|'reply'|'other';
 compatibility_attempted:boolean;
 attempts?:number;
 fallback_attempted?:boolean;
 retry_managed?:boolean;
 latency_ms?:number;
 rate_limit_source?:'platform'|'upstream'|'unknown';
 retry_after_ms?:number;
 rate_limit_limit?:number;
 rate_limit_remaining?:number;
};
export class ProviderError extends AppError {
 constructor(code:string,public readonly diagnostic:ProviderDiagnostic){super(code,503);}
}
// Headers/controlled categories only: never persist the upstream message or provider payload.
export function rateLimitDiagnostic(status:number,headers:Headers,metadata:unknown,now=Date.now()):Partial<ProviderDiagnostic>{
 if(status!==429)return {};
 const numeric=(key:string)=>{const s=headers.get(key);return s&&/^\d{1,12}$/.test(s)?Number(s):undefined;};
 const limit=numeric('x-ratelimit-limit'),remaining=numeric('x-ratelimit-remaining'),reset=numeric('x-ratelimit-reset');
 const m=metadata&&typeof metadata==='object'&&!Array.isArray(metadata)?metadata as Record<string,unknown>:{};
 const hint=headers.get('retry-after');
 const retry=hint&&/^\d+(?:\.\d+)?$/.test(hint)?Number(hint)*1000:hint?Date.parse(hint)-now:undefined;
 const resetMs=reset!==undefined?(reset>1e12?reset:reset*1000)-now:undefined;
 const wait=[retry,resetMs].filter((n):n is number=>n!==undefined&&Number.isFinite(n)&&n>=0&&n<=7*86400000);
 return {rate_limit_source:limit!==undefined||remaining!==undefined||reset!==undefined?'platform':m.provider_code!==undefined&&m.provider_code!==null?'upstream':'unknown',...(wait.length?{retry_after_ms:Math.ceil(Math.max(...wait))}:{}),...(limit!==undefined?{rate_limit_limit:limit}:{}),...(remaining!==undefined?{rate_limit_remaining:remaining}:{})};
}
type Parameter=ProviderDiagnostic['parameter'];
function refusalDetails(error:unknown):{field:string;text:string} {
 if(!error||typeof error!=='object'||Array.isArray(error))return {field:'',text:''};
 const e=error as Record<string,unknown>,metadata=e.metadata&&typeof e.metadata==='object'&&!Array.isArray(e.metadata)?e.metadata as Record<string,unknown>:{};
 let inner:Record<string,unknown>={};
 if(typeof metadata.raw==='string'&&metadata.raw.length<=16384){
  try{const data=JSON.parse(metadata.raw),value=data?.error??data;if(value&&typeof value==='object'&&!Array.isArray(value))inner=value;}catch{/* Unstructured/raw bodies are never logged or used as instructions. */}
 }else if(metadata.raw&&typeof metadata.raw==='object'&&!Array.isArray(metadata.raw)){
  const raw=metadata.raw as Record<string,unknown>,value=raw.error??raw;if(value&&typeof value==='object'&&!Array.isArray(value))inner=value as Record<string,unknown>;
 }
 const field=[e.param,metadata.param,inner.param].find(v=>typeof v==='string') as string|undefined;
 const text=[e.message,inner.message].filter((v):v is string=>typeof v==='string').map(v=>v.slice(0,2000)).join(' ').toLowerCase();
 return {field:field??'',text};
}
export function rejectedParameter(error:unknown):Parameter {
 const {field,text}=refusalDetails(error);
 const allowed:Parameter[]=['response_format','reasoning','max_tokens','temperature','model','messages'];
 const direct=allowed.find(k=>field===k||field.startsWith(k+'.'));if(direct)return direct;
 if(/response_format|json[_ ]schema|structured outputs/.test(text))return 'response_format';
 return allowed.filter(k=>k!=='model'&&k!=='messages').find(k=>new RegExp('\\b'+k+'\\b').test(text))??'unknown';
}
export function structuredOutputRefusal(status:number,error:unknown):boolean {
 // Only a named format/schema refusal permits negotiation. Never retry a generic 400,
 // a safety block, credit refusal, oversized input or an unrelated bad parameter.
 if(![400,422].includes(status)||rejectedParameter(error)!=='response_format')return false;
 const {text}=refusalDetails(error);
 if(/context length|too many tokens|max_tokens|moderation|content policy|safety|guardrail/.test(text))return false;
 return /unsupported|not support|doesn't support|invalid|not allowed|not available|cannot|failed to|unable to/.test(text);
}

export function optionalParameterRefusal(status:number,error:unknown):'reasoning'|'temperature'|undefined {
 if(![400,422].includes(status))return undefined;
 const parameter=rejectedParameter(error),{text}=refusalDetails(error);
 if(!['reasoning','temperature'].includes(parameter)||/context length|too many tokens|max_tokens|moderation|content policy|safety|guardrail/.test(text))return undefined;
 return /unsupported|not support|doesn't support|not allowed|cannot.*(?:disable|set)|only.*(?:default|supported)/.test(text)?parameter as 'reasoning'|'temperature':undefined;
}


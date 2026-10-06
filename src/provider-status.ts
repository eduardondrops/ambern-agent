import {playgroundProviderConfig} from './provider-routing.ts';
import type {Env} from './worker.ts';
const finite=(v:unknown)=>typeof v==='number'&&Number.isFinite(v)&&v>=0?v:null;
export async function providerStatus(env:Env,transport:typeof fetch=(i,o)=>globalThis.fetch(i,o)){
 const provider=env.LLM_PROVIDER||'openrouter',model=provider==='openai'?env.OPENAI_MODEL:env.PLAYGROUND_LLM_MODEL??env.OPENROUTER_MODEL;
 const routing=playgroundProviderConfig(env);
 const base={recovery_models:(routing.recoveryModels??[]).map(p=>p.model),recovery_timeout_ms:routing.timeoutMs,provider,configured_model:model??null,fallback_model:provider==='openrouter'?env.OPENROUTER_MODEL??null:null,checked_at:new Date().toISOString()};
 if(provider!=='openrouter')return {...base,status:'not_supported',message:'Saldo OpenAI não é consultado por esta integração.'};
 if(!env.OPENROUTER_API_KEY)return {...base,status:'missing_key',message:'Cadastre a chave OpenRouter desta clínica.'};
 const get=async(path:string)=>{try{const r=await transport('https://openrouter.ai/api/v1/'+path,{headers:{Authorization:'Bearer '+env.OPENROUTER_API_KEY},redirect:'manual',signal:AbortSignal.timeout(10000)});if(!r.ok)return {status:r.status};const body=await r.json() as any;return {status:r.status,data:body?.data};}catch{return {status:0};}};
 const [key,credits]=await Promise.all([get('key'),get('credits')]);
 if(key.status!==200||!key.data)return {...base,status:key.status===401?'invalid_key':key.status===429?'rate_limited':'unavailable',message:key.status===401?'A chave foi recusada pelo OpenRouter.':'Não foi possível consultar o OpenRouter agora. Nenhuma mensagem de IA foi enviada.'};
 const k=key.data,credit=credits.data,total=finite(credit?.total_credits),usage=finite(credit?.total_usage),quota=k.free_model_daily_requests;
 const balance=total!==null&&usage!==null?Math.round((total-usage)*1e6)/1e6:null;
 const creditState=balance!==null&&balance<0?'negative_balance':finite(k.limit)!==null&&finite(k.limit_remaining)===0?'key_limit_exhausted':'not_confirmed';
 const message=creditState==='negative_balance'?'Saldo da conta negativo. O OpenRouter pode recusar até modelos gratuitos. Adicione créditos para deixar o saldo positivo. O limite restante da chave não é saldo disponível.':creditState==='key_limit_exhausted'?'O limite financeiro desta chave foi esgotado. Confira o limite da chave antes de usar modelos pagos.':'Chave reconhecida. Saldo e franquia são informações de consulta; não garantem disponibilidade do modelo.';
 const free=quota&&[quota.used,quota.limit,quota.remaining].every((n:unknown)=>finite(n)!==null)?{used:quota.used,limit:quota.limit,remaining:quota.remaining}:null;
 return {...base,status:'authenticated',message,credit_state:creditState,account_balance_usd:balance,account_balance_available:credits.status===200&&total!==null&&usage!==null,key_limit_usd:finite(k.limit),key_remaining_usd:finite(k.limit_remaining),usage_daily_usd:finite(k.usage_daily),usage_monthly_usd:finite(k.usage_monthly),free_tier:typeof k.is_free_tier==='boolean'?k.is_free_tier:null,free_requests:free};
}

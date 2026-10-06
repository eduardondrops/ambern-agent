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
 return error instanceof AppError&&['provider_unavailable','provider_timeout','provider_unreachable'].includes(error.code);
}

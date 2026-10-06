import type {ChatProviderConfig} from './provider.ts';

// Only a free primary enables these free peers; every attempt uses this clinic's key.
export const freeRecoveryModels=[
 {model:'google/gemma-4-31b-it:free',format:'json_object' as const},
 {model:'google/gemma-4-26b-a4b-it:free',format:'json_object' as const}
];
export function playgroundProviderConfig(env:Record<string,string|undefined>):ChatProviderConfig {
 const provider=env.LLM_PROVIDER==='openai'?'openai':'openrouter';
 const model=(provider==='openai'?env.OPENAI_MODEL:env.PLAYGROUND_LLM_MODEL??env.OPENROUTER_MODEL)!;
 const recoveryModels=provider==='openrouter'&&(model==='openrouter/free'||model?.endsWith(':free'))?freeRecoveryModels.filter(p=>p.model!==model):[];
 return {provider,model,key:(provider==='openai'?env.OPENAI_API_KEY:env.OPENROUTER_API_KEY)!,
  fallbackModel:provider==='openrouter'&&env.PLAYGROUND_LLM_MODEL?env.OPENROUTER_MODEL:undefined,
  recoveryModels,timeoutMs:recoveryModels.length?30000:15000,...(recoveryModels.length?{attemptTimeoutMs:12000}:{})};
}

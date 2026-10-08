import {AppError,type Provider} from './core.ts';
import {ProviderError} from './provider-errors.ts';
import type {CalendarStorage} from './google-calendar.ts';

// Operational metadata only. Never persist model input/output or raw error bodies here.
export function trackedProvider(provider:Provider,storage:Pick<CalendarStorage,'put'|'delete'>&Partial<Pick<CalendarStorage,'get'>>,now=Date.now):Provider {
 return {async complete(...args){
  // Respect a real 429 for one minute across turns/restarts. Optional wording
  // falls back to its approved base; do not rotate models or refresh this clock.
  const previous=await storage.get?.<{code:string;at:string}>('last-llm-error').catch(()=>undefined);
  const age=previous?now()-Date.parse(previous.at):NaN;
  if(previous?.code==='provider_rate_limited'&&age>=0&&age<60000)throw new AppError('provider_rate_limited',503);
  try{
   const result=await provider.complete(...args);
   await storage.put('last-llm-model',{model:result.model,at:new Date(now()).toISOString()}).catch(()=>undefined);
   await storage.delete('last-llm-error').catch(()=>undefined);
   if(result.recovery)await storage.put('last-llm-recovery',{...result.recovery,model:result.model,at:new Date().toISOString()}).catch(()=>undefined);
   return result;
  }catch(error){
   if(error instanceof AppError&&/^provider_[a-z_]{1,60}$/.test(error.code)){
    await storage.put('last-llm-error',{code:error.code,at:new Date(now()).toISOString(),...(error instanceof ProviderError?error.diagnostic:{})}).catch(()=>undefined);
   }
   throw error;
  }
 }};
}


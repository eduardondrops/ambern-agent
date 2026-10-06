import {AppError,type Provider} from './core.ts';
import {ProviderError} from './provider-errors.ts';
import type {CalendarStorage} from './google-calendar.ts';

// Operational metadata only. Never persist model input/output or raw error bodies here.
export function trackedProvider(provider:Provider,storage:Pick<CalendarStorage,'put'|'delete'>):Provider {
 return {async complete(...args){
  try{
   const result=await provider.complete(...args);
   await storage.put('last-llm-model',{model:result.model,at:new Date().toISOString()}).catch(()=>undefined);
   await storage.delete('last-llm-error').catch(()=>undefined);
   if(result.recovery)await storage.put('last-llm-recovery',{...result.recovery,model:result.model,at:new Date().toISOString()}).catch(()=>undefined);
   return result;
  }catch(error){
   if(error instanceof AppError&&/^provider_[a-z_]{1,60}$/.test(error.code)){
    await storage.put('last-llm-error',{code:error.code,at:new Date().toISOString(),...(error instanceof ProviderError?error.diagnostic:{})}).catch(()=>undefined);
   }
   throw error;
  }
 }};
}

import {AppError} from './core.ts';
import type {Provider, Message, Completion} from './core.ts';
export class ChatProvider implements Provider {
  constructor(private config: {provider:'openrouter'|'openai'; key:string; model:string;timeoutMs?:number}, private transport:typeof fetch=(input,init)=>globalThis.fetch(input,init)) {}
  async complete(messages:Message[]):Promise<Completion> {
    const url=this.config.provider==='openrouter' ? 'https://openrouter.ai/api/v1/chat/completions' : 'https://api.openai.com/v1/chat/completions';
    let response:Response;
    try {
      response=await this.transport(url,{method:'POST',headers:{Authorization:'Bearer '+this.config.key,'Content-Type':'application/json'},body:JSON.stringify({model:this.config.model,messages,max_tokens:1200,temperature:0.2,...(this.config.provider==='openrouter'?{response_format:{type:'json_object'},reasoning:{enabled:false}}:{})}),signal:AbortSignal.timeout(this.config.timeoutMs??45000)});
    } catch { throw new AppError('provider_unreachable',503); }
    if (!response.ok) throw new AppError(response.status===429?'provider_rate_limited':'provider_failed',503);
    let data:any;
    try { data=await response.json(); } catch {throw new AppError('provider_invalid_response',502);}
    const text=data?.choices?.[0]?.message?.content;
    if(data?.choices?.[0]?.finish_reason==='length')throw new AppError('provider_truncated_response',502);
    if (typeof text!=='string'||!text.trim()||text.length>6000) throw new AppError('provider_invalid_response',502);
    return {text:text.trim(),model:typeof data.model==='string'?data.model:this.config.model,usage:data.usage&&typeof data.usage==='object'?data.usage:{}};
  }
}

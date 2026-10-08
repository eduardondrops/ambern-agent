import {test} from 'node:test';
import assert from 'node:assert/strict';
import {trackedProvider} from '../src/provider-observability.ts';
import {ChatProvider} from '../src/provider.ts';
import {AppError} from '../src/core.ts';
function fixture(){
 const data=new Map<string,unknown>();
 const storage={async get<T>(key:string){return structuredClone(data.get(key)) as T|undefined;},async put<T>(key:string,value:T){data.set(key,structuredClone(value));},async delete(key:string){return data.delete(key);}};
 return {data,storage};
}
test('tracking stores safe refusal metadata, never upstream body, prompt or credential',async()=>{
 const {data,storage}=fixture();
 const provider=trackedProvider(new ChatProvider({provider:'openrouter',key:'private-key',model:'mock'},async()=>Response.json({error:{param:'temperature',message:'private patient text private-key',metadata:{raw:'private prompt'}}},{status:422})),storage);
 await assert.rejects(provider.complete([{role:'user',content:'private prompt'}]),/provider_request_invalid/);
 const error=data.get('last-llm-error') as Record<string,unknown>;
 assert.equal(error.code,'provider_request_invalid');assert.equal(error.parameter,'temperature');assert.equal(error.http_status,422);
 assert.doesNotMatch(JSON.stringify([...data]),/private-key|private patient|private prompt|raw/);
});
test('a successful call clears the previous operational error and records the actual model',async()=>{
 const {data,storage}=fixture();data.set('last-llm-error',{code:'provider_request_invalid'});
 const provider=trackedProvider({async complete(){return {text:'reply',model:'actual/free',usage:{}};}},storage);
 assert.equal((await provider.complete([])).text,'reply');assert.equal(data.has('last-llm-error'),false);assert.equal((data.get('last-llm-model') as {model:string}).model,'actual/free');
});
test('auxiliary telemetry failures cannot turn model success or refusal into another outcome',async()=>{
 const storage={async put(){throw Error('storage unavailable');},async delete(){throw Error('storage unavailable');}};
 const p=trackedProvider({async complete(){return {text:'ok',model:'mock',usage:{}};}},storage);
 assert.equal((await p.complete([])).text,'ok');
 const e=new AppError('provider_timeout',503),f=trackedProvider({async complete(){throw e;}},storage);
 await assert.rejects(f.complete([]),error=>error===e);
});

test('successful recovery is recorded without content and retained across ordinary successful wording calls',async()=>{
 const {data,storage}=fixture();let calls=0;
 const gateway=new ChatProvider({provider:'openrouter',model:'primary:free',key:'private-key',recoveryModels:[{model:'peer:free',format:'json_object'}]},async()=>++calls===1?Response.json({choices:[{finish_reason:'length',message:{content:'private incomplete'}}]}):Response.json({model:'peer',choices:[{message:{content:'{"reply":"private answer"}'}}]}));
 const tracked=trackedProvider(gateway,storage);
 await tracked.complete([{role:'user',content:'private prompt'}],{schema:{type:'object'},schemaName:'secretary_reply'});
 const recovery=data.get('last-llm-recovery') as Record<string,unknown>;
 assert.equal(recovery.model,'peer');assert.equal(recovery.attempts,2);assert.equal(recovery.fallback_used,true);assert.equal(recovery.previous_error,'provider_truncated_response');
 await tracked.complete([],{schema:{type:'object'}});
 assert.deepEqual(data.get('last-llm-recovery'),recovery);assert.equal(data.has('last-llm-error'),false);
 assert.doesNotMatch(JSON.stringify([...data]),/private-key|private incomplete|private answer|private prompt/);
});
test('exhausted recovery stores only safe attempts and failure categories',async()=>{
 const {data,storage}=fixture();
 const gateway=new ChatProvider({provider:'openrouter',model:'primary:free',key:'private-key',recoveryModels:[{model:'peer:free'}]},async()=>Response.json({error:{message:'private-key private patient'}},{status:503}));
 await assert.rejects(trackedProvider(gateway,storage).complete([]),/provider_unavailable/);
 const error=data.get('last-llm-error') as Record<string,unknown>;
 assert.equal(error.attempts,2);assert.equal(error.fallback_attempted,true);assert.equal(error.retry_managed,true);
 assert.doesNotMatch(JSON.stringify([...data]),/private-key|private patient/);
});

test('a real rate limit cools down across wrapper restarts without extending the failure clock',async()=>{
 const {storage,data}=fixture();let calls=0,time=Date.parse('2026-10-08T19:01:00Z');
 const upstream={async complete(){calls++;if(calls===1)throw new AppError('provider_rate_limited',503);return {text:'ok',model:'configured',usage:{}};}};
 await assert.rejects(trackedProvider(upstream,storage,()=>time).complete([]),/provider_rate_limited/);
 const recorded=structuredClone(data.get('last-llm-error'));
 for(let i=0;i<3;i++){time+=15000;await assert.rejects(trackedProvider(upstream,storage,()=>time).complete([]),/provider_rate_limited/);}
 assert.equal(calls,1);assert.deepEqual(data.get('last-llm-error'),recorded);
 time+=15000;assert.equal((await trackedProvider(upstream,storage,()=>time).complete([])).text,'ok');assert.equal(calls,2);assert.equal(data.has('last-llm-error'),false);
});


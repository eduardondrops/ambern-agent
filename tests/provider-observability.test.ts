import {test} from 'node:test';
import assert from 'node:assert/strict';
import {trackedProvider} from '../src/provider-observability.ts';
import {ChatProvider} from '../src/provider.ts';
import {AppError} from '../src/core.ts';
function fixture(){
 const data=new Map<string,unknown>();
 const storage={async put<T>(key:string,value:T){data.set(key,structuredClone(value));},async delete(key:string){return data.delete(key);}};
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

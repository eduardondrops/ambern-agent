import {test} from 'node:test';
import assert from 'node:assert/strict';
import {ChatProvider,type ChatProviderConfig} from '../src/provider.ts';
import {ProviderError,transientProviderError} from '../src/provider-errors.ts';
import {playgroundProviderConfig,freeRecoveryModels} from '../src/provider-routing.ts';
const config:ChatProviderConfig={provider:'openrouter',key:'clinic-private-key',model:'primary:free',fallbackModel:'openrouter/free',recoveryModels:freeRecoveryModels,timeoutMs:30000,attemptTimeoutMs:12000};
const schema={type:'object',properties:{intent:{type:'string'}},required:['intent'],additionalProperties:false};
const messages=[{role:'system' as const,content:'Contexto e estado administrativo privado'},{role:'user' as const,content:'qria continuar meu agendamento'}];
const ok=(model='recovered')=>Response.json({choices:[{finish_reason:'stop',message:{content:'{"intent":"answer"}'}}],model,usage:{completion_tokens:8}});
test('truncated output selects a concrete free peer with identical context before returning one completion',async()=>{
 const requests:any[]=[];
 const p=new ChatProvider(config,async(_url,options)=>{
  const b=JSON.parse(String(options?.body));requests.push(b);assert.equal(new Headers(options?.headers).get('Authorization'),'Bearer clinic-private-key');
  if(requests.length===1)return Response.json({model:'primary',choices:[{finish_reason:'length',message:{content:'{"intent":'}}]});
  assert.equal(b.model,freeRecoveryModels[0].model);assert.equal(b.models,undefined);assert.equal(b.response_format.type,'json_object');assert.equal(b.max_tokens,2048);
  assert.deepEqual(b.messages.slice(0,messages.length),messages);assert.match(b.messages.at(-1).content,/"properties"/);
  return ok('google/gemma-4-31b-it');
 });
 const r=await p.complete(messages,{schema,schemaName:'secretary_plan'});
 assert.equal(requests.length,2);assert.equal(r.model,'google/gemma-4-31b-it');assert.deepEqual(r.recovery,{attempts:2,fallback_used:true,compatibility_changed:false,previous_error:'provider_truncated_response'});
});
test('malformed JSON, empty content, array output and malformed envelopes recover before consuming the result',async()=>{
 for(const bad of [Response.json(null),new Response('not JSON'),Response.json({choices:[{message:{content:''}}]}),Response.json({choices:[{message:{content:'{"intent":'}}]}),Response.json({choices:[{message:{content:'[]'}}]})]){
  let calls=0;const p=new ChatProvider(config,async()=>++calls===1?bad:ok());
  assert.equal((await p.complete(messages,{schema})).text,'{"intent":"answer"}');assert.equal(calls,2);
 }
});
test('transient/model endpoint failures recover under both HTTP errors and a 200 error envelope',async()=>{
 for(const code of [404,408,500,502,503,504]){
  for(const status of [code,200]){
   let calls=0;const p=new ChatProvider(config,async()=>++calls===1?Response.json({error:{code,message:'private upstream'}},{status}):ok());
   assert.equal((await p.complete(messages,{schema})).recovery?.fallback_used,true);assert.equal(calls,2);
  }
 }
});
test('transport failure and timeout use another peer without exposing transport text',async()=>{
 for(const name of ['TypeError','TimeoutError','AbortError']){
  let calls=0;const p=new ChatProvider(config,async()=>{if(++calls===1){const e=Error('clinic-private-key');e.name=name;throw e;}return ok();});
  assert.equal((await p.complete(messages,{schema})).recovery?.fallback_used,true);assert.equal(calls,2);
 }
});
test('financial, authorization, quota, unknown request and safety failures stop without switching models',async()=>{
 for(const [status,error] of [[401,{param:'reasoning',message:'Unsupported reasoning'}],[402,{param:'response_format',message:'Unsupported format'}],[403,{param:'response_format',message:'Invalid content policy'}],[429,{message:'Quota exhausted'}],[400,{message:'Bad request'}],[422,{param:'max_tokens',message:'Unsupported max_tokens'}],[400,{param:'reasoning',message:'Unsupported reasoning: content policy'}],[400,{param:'reasoning',message:'Invalid reasoning'}]] as const){
  let calls=0;const p=new ChatProvider(config,async()=>{calls++;return Response.json({error},{status});});
  await assert.rejects(p.complete(messages,{schema}),ProviderError);assert.equal(calls,1);
 }
 for(const choice of [{finish_reason:'content_filter',message:{content:'{}'}},{finish_reason:'stop',message:{refusal:'Private safety refusal',content:'{}'}}]){
  let calls=0;const p=new ChatProvider(config,async()=>{calls++;return Response.json({choices:[choice]});});
  await assert.rejects(p.complete(messages,{schema}),/provider_permission_denied/);assert.equal(calls,1);
 }
});
test('identified optional parameter refusal adjusts only that parameter and consumes the same bounded budget',async()=>{
 for(const parameter of ['reasoning','temperature']){
  const bodies:any[]=[];const p=new ChatProvider(config,async(_u,o)=>{
   const b=JSON.parse(String(o?.body));bodies.push(b);
   if(bodies.length===1)return Response.json({error:{param:parameter,message:'Unsupported '+parameter+' for this model'}},{status:400});
   assert.equal(b[parameter],undefined);assert.equal(b.response_format.type,'json_schema');assert.deepEqual(b.models,['primary:free','openrouter/free']);assert.deepEqual(b.messages,messages);return ok();
  });
  const r=await p.complete(messages,{schema});assert.equal(bodies.length,2);assert.equal(r.recovery?.compatibility_changed,true);assert.equal(r.recovery?.fallback_used,false);
 }
});
test('exhausted schema compatibility plus model recovery is capped at four attempts and not retried by the consumer',async()=>{
 const models:string[]=[],formats:string[]=[];
 const p=new ChatProvider(config,async(_u,o)=>{const b=JSON.parse(String(o?.body));models.push(b.model??b.models[0]);formats.push(b.response_format.type);return Response.json({error:{param:'response_format',message:'Unsupported response_format private input'}},{status:400});});
 await assert.rejects(p.complete(messages,{schema}),e=>{
  assert.ok(e instanceof ProviderError);assert.equal(e.diagnostic.attempts,4);assert.equal(e.diagnostic.fallback_attempted,true);assert.equal(e.diagnostic.retry_managed,true);assert.equal(transientProviderError(e),false);
  assert.doesNotMatch(JSON.stringify(e),/private input|clinic-private-key/);return true;
 });
 assert.deepEqual(models,['primary:free','primary:free',...freeRecoveryModels.map(p=>p.model)]);assert.deepEqual(formats,['json_schema','json_object','json_object','json_object']);
});
test('temporary failure visits each concrete peer once and cannot multiply through the outer retry',async()=>{
 let calls=0;const p=new ChatProvider(config,async()=>{calls++;return Response.json({error:{message:'Unavailable'}},{status:503});});
 await assert.rejects(p.complete(messages,{schema}),e=>e instanceof ProviderError&&e.code==='provider_unavailable'&&e.diagnostic.attempts===3&&!transientProviderError(e));
 assert.equal(calls,3);
});
test('the native router actual model is excluded from explicit peers after it already produced an invalid answer',async()=>{
 const bodies:any[]=[];const p=new ChatProvider(config,async(_u,o)=>{const b=JSON.parse(String(o?.body));bodies.push(b);return bodies.length===1?Response.json({model:'google/gemma-4-31b-it',choices:[{finish_reason:'length',message:{content:'{'}}]}):ok();});
 await p.complete(messages,{schema});assert.equal(bodies.length,2);assert.equal(bodies[1].model,freeRecoveryModels[1].model);
});
test('the total deadline stops recovery even when the first model times out',async()=>{
 let calls=0;const p=new ChatProvider({...config,timeoutMs:10,attemptTimeoutMs:1000},async(_u,o)=>{
  calls++;await new Promise<void>((_resolve,reject)=>{o!.signal!.addEventListener('abort',()=>reject(o!.signal!.reason),{once:true});});throw Error('unreachable');
 });
 const keepAlive=setTimeout(()=>{},1000);
 try{await assert.rejects(p.complete(messages,{schema}),e=>e instanceof ProviderError&&e.code==='provider_timeout'&&e.diagnostic.attempts===1);assert.equal(calls,1);}finally{clearTimeout(keepAlive);}
});
test('an attempt timeout can recover while time remains in the shared deadline',async()=>{
 let calls=0;const p=new ChatProvider({...config,timeoutMs:1000,attemptTimeoutMs:10},async(_u,o)=>{
  if(++calls===1){await new Promise<void>((_r,reject)=>o!.signal!.addEventListener('abort',()=>reject(o!.signal!.reason),{once:true}));}
  return ok();
 });
 const keepAlive=setTimeout(()=>{},1000);
 try{assert.equal((await p.complete(messages,{schema})).recovery?.previous_error,'provider_timeout');assert.equal(calls,2);}finally{clearTimeout(keepAlive);}
});
test('routing activates verified free peers only for free OpenRouter primaries and keeps the clinic credential',()=>{
 const a=playgroundProviderConfig({LLM_PROVIDER:'openrouter',PLAYGROUND_LLM_MODEL:'primary:free',OPENROUTER_MODEL:'openrouter/free',OPENROUTER_API_KEY:'key-a'});
 const b=playgroundProviderConfig({LLM_PROVIDER:'openrouter',OPENROUTER_MODEL:'openrouter/free',OPENROUTER_API_KEY:'key-b'});
 assert.equal(a.key,'key-a');assert.equal(b.key,'key-b');assert.deepEqual(a.recoveryModels,freeRecoveryModels);assert.equal(a.timeoutMs,30000);
 for(const env of [{LLM_PROVIDER:'openrouter',PLAYGROUND_LLM_MODEL:'paid/model',OPENROUTER_API_KEY:'paid-key'},{LLM_PROVIDER:'openai',OPENAI_MODEL:'gpt-model',OPENAI_API_KEY:'openai-key'}])assert.deepEqual(playgroundProviderConfig(env).recoveryModels,[]);
});

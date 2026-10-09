import {test} from 'node:test';
import assert from 'node:assert/strict';
import {ChatProvider} from '../src/provider.ts';
import {AppError} from '../src/core.ts';
import {ProviderError} from '../src/provider-errors.ts';
const config={provider:'openrouter' as const,key:'private-key',model:'configured/free'};
const privateBody={message:'private prompt private-key',metadata:{raw:'private patient text'}};

test('gateway reports actionable failure categories without exposing upstream data',async()=>{
 for(const [status,code] of [[400,'provider_request_invalid'],[401,'provider_invalid_key'],[402,'provider_insufficient_credits'],[403,'provider_permission_denied'],[404,'provider_model_unavailable'],[408,'provider_timeout'],[422,'provider_request_invalid'],[429,'provider_rate_limited'],[500,'provider_unavailable'],[502,'provider_unavailable'],[503,'provider_unavailable'],[504,'provider_timeout']] as const){
  const provider=new ChatProvider(config,async()=>Response.json({error:{code:status,...privateBody}},{status}));
  await assert.rejects(provider.complete([]),e=>{
   assert.ok(e instanceof AppError);assert.equal(e.code,code);assert.doesNotMatch(e.message+JSON.stringify(e),/private-key|private prompt|private patient/);return true;
  });
 }
});

test('402 key and simultaneous budget limits are distinct from insufficient account credits',async()=>{
 for(const [source,expected] of [['openrouter_key_limit','provider_key_limit_exceeded'],['openrouter_in_flight_budget','provider_budget_limited'],['openrouter_credits','provider_insufficient_credits']] as const){
  const p=new ChatProvider(config,async()=>Response.json({error:{code:402,message:'private-key',metadata:{limit_source:source,raw:'private prompt'}}},{status:402}));
  await assert.rejects(p.complete([]),e=>e instanceof AppError&&e.code===expected);
 }
});

test('an error envelope under HTTP 200 cannot be accepted as a successful reply',async()=>{
 for(const code of [402,429,503]){
  const p=new ChatProvider(config,async()=>Response.json({error:{code,...privateBody},choices:[{message:{content:'Consulta confirmada'}}]}));
  await assert.rejects(p.complete([]),e=>{assert.ok(e instanceof ProviderError);assert.equal(e.diagnostic.http_status,200);return e.code===({402:'provider_insufficient_credits',429:'provider_rate_limited',503:'provider_unavailable'} as Record<number,string>)[code];});
 }
 const unknown=new ChatProvider(config,async()=>Response.json({error:{message:'private-key'}}));
 await assert.rejects(unknown.complete([]),/provider_failed/);
});

test('malformed error bodies retain the HTTP category and malformed successes remain invalid',async()=>{
 const failure=new ChatProvider(config,async()=>new Response('private-key',{status:402}));
 await assert.rejects(failure.complete([]),/provider_insufficient_credits/);
 const success=new ChatProvider(config,async()=>new Response('private-key'));
 await assert.rejects(success.complete([]),/provider_invalid_response/);
});

test('timeouts and network failures are recorded separately without transport text',async()=>{
 for(const [name,expected] of [['TimeoutError','provider_timeout'],['AbortError','provider_timeout'],['TypeError','provider_unreachable']]){
  const p=new ChatProvider(config,async()=>{const e=new Error('private-key');e.name=name;throw e;});
  await assert.rejects(p.complete([]),e=>e instanceof AppError&&e.code===expected&&!e.message.includes('private-key'));
 }
});

test('successful calls keep the configured schema and existing explicit model fallback',async()=>{
 const schema={type:'object',properties:{intent:{type:'string'}},required:['intent'],additionalProperties:false};
 const p=new ChatProvider({...config,fallbackModel:'fallback/free'},async(input,options)=>{
  assert.equal(String(input),'https://openrouter.ai/api/v1/chat/completions');
  const body=JSON.parse(String(options?.body));
  assert.deepEqual(body.models,['configured/free','fallback/free']);
  assert.deepEqual(body.response_format.json_schema.schema,schema);
  assert.equal(body.provider.require_parameters,true);
  assert.equal(body.max_tokens,1200);
  return Response.json({choices:[{message:{content:' {"intent":"book"} '}}],model:'actual/free',usage:{prompt_tokens:5}});
 });
 const result=await p.complete([],{schema});assert.deepEqual({text:result.text,model:result.model,usage:result.usage},{text:'{"intent":"book"}',model:'actual/free',usage:{prompt_tokens:5}});assert.equal(result.telemetry?.http_requests,1);
});

test('a named structured-format refusal negotiates once, preserving models and the shared deadline',async()=>{
 let calls=0,firstSignal:AbortSignal|null|undefined;
 const schema={type:'object',properties:{intent:{type:'string'}},required:['intent'],additionalProperties:false};
 const p=new ChatProvider({...config,fallbackModel:'fallback/free'},async(_input,options)=>{
  calls++;const body=JSON.parse(String(options?.body));
  assert.deepEqual(body.models,['configured/free','fallback/free']);assert.equal(body.provider.require_parameters,true);assert.equal(body.max_tokens,1200);
  if(calls===1){firstSignal=options?.signal;assert.equal(body.response_format.type,'json_schema');return Response.json({error:{code:400,param:'response_format',message:'Unsupported JSON schema for this endpoint. private-key'}},{status:400});}
  assert.equal(options?.signal,firstSignal);assert.equal(body.response_format.type,'json_object');assert.equal(body.response_format.json_schema,undefined);
  assert.ok(body.messages.some((m:{content:string})=>m.content.includes('"properties"')));
  return Response.json({choices:[{message:{content:'{"intent":"book"}'}}]});
 });
 assert.equal((await p.complete([{role:'user',content:'qria consulta'}],{schema})).text,'{"intent":"book"}');assert.equal(calls,2);
});
test('format negotiation is bounded and does not hide the identified parameter or leak upstream text',async()=>{
 let calls=0;
 const p=new ChatProvider(config,async()=>{calls++;return Response.json({error:{param:'response_format',message:'Invalid JSON schema private-key'}},{status:400});});
 await assert.rejects(p.complete([],{schema:{type:'object'},schemaName:'private-key'}),e=>{
  assert.ok(e instanceof ProviderError);assert.equal(e.diagnostic.parameter,'response_format');assert.equal(e.diagnostic.response_format,'json_object');assert.equal(e.diagnostic.schema_name,'other');assert.equal(e.diagnostic.compatibility_attempted,true);
  assert.doesNotMatch(JSON.stringify(e)+e.message,/private-key/);return true;
 });assert.equal(calls,2);
});
test('credit, input, token and policy errors never permit structured-format negotiation',async()=>{
 for(const [status,error] of [[402,{param:'response_format',message:'Invalid credits'}],[403,{param:'response_format',message:'Invalid content policy'}],[400,{param:'max_tokens',message:'Invalid max_tokens'}],[400,{message:'Bad request'}],[400,{param:'response_format',message:'Invalid schema: context length is too large'}]] as const){
  let calls=0;const p=new ChatProvider(config,async()=>{calls++;return Response.json({error},{status});});
  await assert.rejects(p.complete([],{schema:{type:'object'}}),AppError);assert.equal(calls,1);
 }
 let calls=0;const openai=new ChatProvider({...config,provider:'openai'},async()=>{calls++;return Response.json({error:{param:'response_format',message:'Invalid JSON schema'}},{status:400});});
 await assert.rejects(openai.complete([],{schema:{type:'object'}}),AppError);assert.equal(calls,1);
});
test('a generic parameter refusal carries safe HTTP and parameter metadata',async()=>{
 const p=new ChatProvider(config,async()=>Response.json({error:{param:'max_tokens',message:'private-key',metadata:{raw:'private patient text'}}},{status:422}));
 await assert.rejects(p.complete([]),e=>{
  assert.ok(e instanceof ProviderError);assert.equal(e.diagnostic.http_status,422);assert.equal(e.diagnostic.parameter,'max_tokens');
  assert.doesNotMatch(JSON.stringify(e)+e.message,/private-key|private patient/);return true;
 });
});

test('a nested provider format refusal can negotiate without persisting its private raw body',async()=>{
 let calls=0;
 const p=new ChatProvider(config,async()=>{
  calls++;if(calls===1)return Response.json({error:{message:'Provider returned error',metadata:{raw:JSON.stringify({error:{param:'response_format',message:'Invalid JSON schema private-key private patient'}})}}},{status:400});
  return Response.json({choices:[{message:{content:'{"intent":"book"}'}}]});
 });
 assert.equal((await p.complete([],{schema:{type:'object'}})).text,'{"intent":"book"}');assert.equal(calls,2);
});


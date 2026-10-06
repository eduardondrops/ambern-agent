import {test} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {parseInput,respond,AppError} from '../src/core.ts';
import type {Repository,Provider,Start} from '../src/core.ts';
import {ChatProvider} from '../src/provider.ts';
import {createHandler} from '../src/http.ts';
import {SupabaseRepository} from '../src/repository.ts';
const input=()=>({request_id:randomUUID(),contact:'demo-test',message:'Vocês têm dermatologista?'});
function fixture(start:Partial<Start>={}){
 const calls:{finish:unknown[][];fail:unknown[][];llm:number}={finish:[],fail:[],llm:0};
 const repo:Repository={async begin(){return {status:'pending',run_id:randomUUID(),ai_enabled:true,facts:{specialties:['Dermatologia']},history:[],...start};},async finish(...a){calls.finish.push(a);},async fail(...a){calls.fail.push(a);}};
 const provider:Provider={async complete(messages){calls.llm++;assert.equal(messages.at(-1)?.role,'user');return {text:JSON.stringify({intent:'specialties'}),model:'fixture',usage:{}};}};
 return {repo,provider,calls};
}
test('validates input and rejects tenant injection',()=>{assert.equal(parseInput(input()).contact,'demo-test');assert.throws(()=>parseInput({...input(),organization_id:randomUUID()}));assert.throws(()=>parseInput({...input(),message:' '}));assert.throws(()=>parseInput({...input(),request_id:'invalid'}));});
test('persists completed response',async()=>{const f=fixture();const r=await respond(input(),f.repo,f.provider);assert.match(r.reply??'',/Dermatologia/);assert.equal(f.calls.finish.length,1);assert.equal(f.calls.llm,1);});
test('replay never invokes provider',async()=>{const f=fixture({status:'completed',reply:'cached'});assert.equal((await respond(input(),f.repo,f.provider)).reply,'cached');assert.equal(f.calls.llm,0);});
test('failed request is not silently retried',async()=>{const f=fixture({status:'failed'});await assert.rejects(respond(input(),f.repo,f.provider),/request_already_failed/);assert.equal(f.calls.llm,0);});
test('human handoff pauses without LLM',async()=>{const f=fixture();assert.equal((await respond({...input(),message:'Quero um atendente humano'},f.repo,f.provider)).state,'handoff');assert.equal(f.calls.llm,0);});
test('paused conversation stays silent',async()=>{const f=fixture({ai_enabled:false});assert.equal((await respond(input(),f.repo,f.provider)).reply,'');assert.equal(f.calls.llm,0);});
test('emergency follows configured policy',async()=>{const f=fixture();assert.match((await respond({...input(),message:'Estou com falta de ar'},f.repo,f.provider)).reply??'',/192/);assert.equal(f.calls.llm,0);});
test('provider error is recorded',async()=>{const f=fixture();f.provider.complete=async()=>{throw new AppError('provider_failed',503);};await assert.rejects(respond(input(),f.repo,f.provider),/provider_failed/);assert.equal(f.calls.fail[0]?.[1],'provider_failed');});
test('HTTP authentication and malformed input',async()=>{const f=fixture();const token='a'.repeat(32);const handler=createHandler(f.repo,f.provider,token);assert.equal((await handler(new Request('http://localhost/api/agent/test',{method:'POST'}))).status,401);assert.equal((await handler(new Request('http://localhost/api/agent/test',{method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:'bad'}))).status,400);});
test('HTTP happy path and payload bound',async()=>{const f=fixture();const token='a'.repeat(32),handler=createHandler(f.repo,f.provider,token);const send=(body:string)=>handler(new Request('http://localhost/api/agent/test',{method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body}));assert.equal((await send(JSON.stringify(input()))).status,200);assert.equal((await send('x'.repeat(17000))).status,413);});
test('gateway maps 429 and rejects truncated completions',async()=>{const config={provider:'openrouter' as const,key:'test',model:'test'};await assert.rejects(new ChatProvider(config,async()=>new Response('{}',{status:429})).complete([]),/rate_limited/);await assert.rejects(new ChatProvider(config,async()=>Response.json({choices:[{message:{content:'x'},finish_reason:'length'}]})).complete([]),/truncated_response/);});
test('gateway uses fixed provider endpoint and does not expose upstream errors',async()=>{const p=new ChatProvider({provider:'openrouter',key:'secret',model:'test'},async(url)=>{assert.equal(url,'https://openrouter.ai/api/v1/chat/completions');return new Response('secret upstream',{status:500});});await assert.rejects(p.complete([]),(e:Error)=>e.message==='provider_unavailable');});
test('repository always supplies configured tenant and handles conflict',async()=>{const repo=new SupabaseRepository({url:'https://example.com',key:'test',organization:'org',agent:'agent'},async(_url,init)=>{assert.equal(JSON.parse(String(init?.body)).p_org,'org');return Response.json({message:'conversation_busy'},{status:400});});await assert.rejects(repo.begin(input()),/conversation_busy/);});

test('unstructured model promises never reach patient',async()=>{const f=fixture();f.provider.complete=async()=>({text:'Sua consulta está agendada!',model:'bad',usage:{}});await assert.rejects(respond(input(),f.repo,f.provider),/invalid_intent/);assert.equal(f.calls.finish.length,0);});
test('booking intent cannot promise an appointment',async()=>{const f=fixture();f.provider.complete=async()=>({text:JSON.stringify({intent:'booking'}),model:'fixture',usage:{}});assert.match((await respond(input(),f.repo,f.provider)).reply??'',/Não consigo consultar horários/);});

test('structured dialogue output requires compatible OpenRouter endpoints without changing the legacy gateway',async()=>{
 const schema={type:'object',properties:{reply:{type:'string'}},required:['reply'],additionalProperties:false};
 const p=new ChatProvider({provider:'openrouter',key:'test',model:'test'},async(_url,init)=>{const body=JSON.parse(init!.body as string);assert.deepEqual(body.response_format,{type:'json_schema',json_schema:{name:'reply',strict:true,schema}});assert.equal(body.provider.require_parameters,true);return Response.json({choices:[{message:{content:'{"reply":"Olá"}'}}]});});
 assert.equal((await p.complete([],{schema,schemaName:'reply'})).text,'{"reply":"Olá"}');
});


test('optional provider fallback is one OpenRouter request and preserves returned model attribution',async()=>{
 let calls=0;const p=new ChatProvider({provider:'openrouter',key:'test',model:'primary:free',fallbackModel:'openrouter/free'},async(_url,init)=>{calls++;const body=JSON.parse(init!.body as string);assert.deepEqual(body.models,['primary:free','openrouter/free']);assert.equal(body.model,undefined);return Response.json({model:'fallback:free',choices:[{message:{content:'{}'}}]});});
 assert.equal((await p.complete([])).model,'fallback:free');assert.equal(calls,1);
});

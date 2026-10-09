import {test} from 'node:test';
import assert from 'node:assert/strict';
import {ChatProvider} from '../src/provider.ts';
import {trackedProvider} from '../src/provider-observability.ts';
import {ProviderError} from '../src/provider-errors.ts';
import {planTurn,speak,type TurnContext} from '../src/conversation.ts';
import {clinicConfig} from '../src/clinic-config.ts';
const config={provider:'openrouter' as const,key:'private-key',model:'primary:free',fallbackModel:'openrouter/free',recoveryModels:[{model:'peer:free',format:'json_object' as const}]};
const output=(text:string)=>Response.json({model:'actual-model',choices:[{finish_reason:'stop',message:{content:text}}],usage:{prompt_tokens:100,completion_tokens:12}});
function fixture(){
 const data=new Map<string,unknown>();
 return {data,storage:{async get<T>(key:string){return structuredClone(data.get(key)) as T|undefined;},async put<T>(key:string,value:T){data.set(key,structuredClone(value));},async delete(key:string){return data.delete(key);}}};
}
test('optional conversational wording makes one bounded request and returns the approved base on failure',async()=>{
 const bodies:any[]=[];
 const p=new ChatProvider(config,async(_u,o)=>{bodies.push(JSON.parse(String(o?.body)));return Response.json({error:{message:'Unavailable'}},{status:503});});
 const base='Qual é seu telefone com DDD?';
 assert.equal(await speak(base,'phone','oi',[],p),base);
 assert.equal(bodies.length,1);assert.equal(bodies[0].model,'primary:free');assert.equal(bodies[0].models,undefined);assert.equal(bodies[0].max_tokens,512);
});
test('independent format and reasoning refusals are adjusted within one shared budget',async()=>{
 const bodies:any[]=[],p=new ChatProvider(config,async(_u,o)=>{
  const b=JSON.parse(String(o?.body));bodies.push(b);
  if(b.response_format.type==='json_schema')return Response.json({error:{param:'response_format',message:'Unsupported response_format'}},{status:400});
  if(b.reasoning)return Response.json({error:{param:'reasoning',message:'Unsupported reasoning'}},{status:400});
  return output('{"intent":"book"}');
 });
 const r=await p.complete([],{schemaName:'secretary_plan',schema:{type:'object'}});
 assert.equal(bodies.length,3);assert.deepEqual(bodies[2].models,['primary:free','openrouter/free']);assert.equal(bodies[2].reasoning,undefined);assert.equal(r.recovery?.fallback_used,false);
});
test('invalid plan shape is recovered as a provider fault before it can become a patient clarification',async()=>{
 const c:TurnContext={history:[],intake:{},request:{},clinic:clinicConfig(undefined,'calendar')};
 for(const text of ['{"intent":77}','{"intent":"answer","insurance":"sim"}','{"intent":"answer","calendar_id":"other"}']){
  let calls=0;const p=new ChatProvider(config,async()=>++calls===1?output(text):output('{"intent":"book"}'));
  const plan=await planTurn('qria dar sequencia nessa ideia',c,p,Date.parse('2026-10-09T15:00:00Z'));
  assert.equal(plan.intent,'book');assert.equal(calls,2);
 }
});
test('exhausted malformed plans report a provider error rather than blame the patient or execute tools',async()=>{
 const c:TurnContext={history:[],intake:{},request:{},clinic:clinicConfig(undefined,'calendar')};let calls=0;
 const p=new ChatProvider(config,async()=>{calls++;return output('{"intent":"answer","calendar_id":"other"}');});
 await assert.rejects(planTurn('qria dar sequencia nessa ideia',c,p),e=>e instanceof ProviderError&&e.code==='provider_invalid_response');assert.equal(calls,2);
});
test('429 diagnostics distinguish platform, upstream and unknown limits without copying provider text',async()=>{
 for(const [metadata,headers,source] of [[{}, {'X-RateLimit-Limit':'20','X-RateLimit-Remaining':'0'},'platform'],[{provider_code:429},{},'upstream'],[{}, {},'unknown']] as const){
  let calls=0;const p=new ChatProvider(config,async()=>{calls++;return Response.json({error:{message:'private patient private-key',metadata}},{status:429,headers:{...headers,'Retry-After':'120'}});});
  await assert.rejects(p.complete([]),e=>{assert.ok(e instanceof ProviderError);const d=e.diagnostic as any;assert.equal(d.rate_limit_source,source);assert.equal(d.retry_after_ms,120000);assert.doesNotMatch(JSON.stringify(d),/private patient|private-key/);return true;});assert.equal(calls,1);
 }
});
test('rate limit backoff respects Retry-After across restarts and retains the original diagnostic',async()=>{
 const {data,storage}=fixture();let calls=0,time=Date.parse('2026-10-09T15:00:00Z');
 const p=new ChatProvider(config,async()=>++calls===1?Response.json({error:{metadata:{provider_code:429}}},{status:429,headers:{'Retry-After':'120'}}):output('{"intent":"book"}'));
 await assert.rejects(trackedProvider(p,storage,()=>time).complete([]),/provider_rate_limited/);const original=structuredClone(data.get('last-llm-error'));
 time+=61000;await assert.rejects(trackedProvider(p,storage,()=>time).complete([]),e=>e instanceof ProviderError&&(e.diagnostic as any).rate_limit_source==='upstream');assert.equal(calls,1);assert.deepEqual(data.get('last-llm-error'),original);
 time+=59000;await trackedProvider(p,storage,()=>time).complete([]);assert.equal(calls,2);
});
test('non-JSON rate limit responses retain safe headers and date-based reset hints',async()=>{
 const reset=new Date(Date.now()+180000).toUTCString(),p=new ChatProvider(config,async()=>new Response('private gateway body',{status:429,headers:{'Retry-After':reset,'X-RateLimit-Remaining':'0'}}));
 await assert.rejects(p.complete([]),e=>{assert.ok(e instanceof ProviderError);assert.equal(e.diagnostic.rate_limit_source,'platform');assert.ok(e.diagnostic.retry_after_ms!>=178000);assert.doesNotMatch(JSON.stringify(e.diagnostic),/private gateway body/);return true;});
});
test('daily telemetry counts actual HTTP attempts separately from cooldown and optional wording',async()=>{
 const {data,storage}=fixture();let calls=0,time=Date.parse('2026-10-09T15:00:00Z');
 const p=new ChatProvider(config,async()=>{calls++;if(calls===1)return Response.json({error:{}},{status:503});if(calls===3)return Response.json({error:{}},{status:429});return output('{"intent":"book"}');});
 const tracked=trackedProvider(p,storage,()=>time);
 await tracked.complete([],{schemaName:'secretary_plan'});
 await assert.rejects(tracked.complete([],{schemaName:'secretary_reply'}),/provider_rate_limited/);
 await assert.rejects(tracked.complete([],{schemaName:'secretary_plan'}),/provider_rate_limited/);
 const stats=data.get('llm-metrics') as any;
 assert.equal(stats.day,'2026-10-09');assert.equal(stats.http_requests,3);assert.equal(stats.successful,1);assert.equal(stats.failed,1);assert.equal(stats.cooldown_skipped,1);assert.equal(stats.by_purpose.interpretation,2);assert.equal(stats.by_purpose.wording,1);assert.equal(stats.prompt_tokens,100);assert.equal(stats.completion_tokens,12);
 assert.doesNotMatch(JSON.stringify([...data]),/private-key|"intent"|messages/);
 time+=86400000;await tracked.complete([],{schemaName:'secretary_plan'});assert.equal((data.get('llm-metrics') as any).http_requests,1);
});

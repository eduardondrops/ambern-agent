import assert from 'node:assert/strict';
import {build} from 'esbuild';
import {Miniflare,convertV4MiniflareOptions} from 'miniflare';
const bundle=await build({entryPoints:['src/worker.ts'],bundle:true,write:false,format:'esm',platform:'browser',external:['node:crypto']});
let sends=0,active=0,maxActive=0;
const states=new Map(),runs=new Map(),ready=new Map(),sentAt=[];
const contact='5551999999999@s.whatsapp.net';
let targetReady,resolveReady,releaseModel,modelReached;
const modelWait=new Promise(resolve=>{releaseModel=resolve}),modelStarted=new Promise(resolve=>{modelReached=resolve});
const untilReady=id=>{targetReady=id;return new Promise(resolve=>{resolveReady=resolve});};
const mf=new Miniflare(convertV4MiniflareOptions({modules:true,compatibilityDate:'2026-09-29',compatibilityFlags:['nodejs_compat'],script:bundle.outputFiles[0].text,durableObjects:{GOOGLE_CALENDAR_CONNECTIONS:{className:'GoogleCalendarConnection',useSQLite:true},WHATSAPP_CONVERSATIONS:{className:'WhatsAppConversation',useSQLite:true}},bindings:{LLM_PROVIDER:'openrouter',OPENROUTER_MODEL:'fake',OPENROUTER_API_KEY:'fake',SUPABASE_URL:'https://db.test',SUPABASE_SECRET_KEY:'fake',ORGANIZATION_ID:'org',AGENT_ID:'agent',EVOLUTION_WEBHOOK_SECRET:'x'.repeat(32),EVOLUTION_API_URL:'https://evolution.test',EVOLUTION_API_KEY:'fake',EVOLUTION_INSTANCE:'demo'},outboundService:async request=>{
 const url=new URL(request.url);
 if(url.pathname.endsWith('/agent_begin_v3')){
  const b=await request.json();active++;maxActive=Math.max(maxActive,active);
  const state=states.get(b.p_contact)??{id:b.p_contact,ai_enabled:true,control_version:0,deleting:false};states.set(b.p_contact,state);
  const run='run-'+b.p_request;runs.set(run,{contact:b.p_contact,version:state.control_version,enabled:state.ai_enabled});
  return Response.json({status:'pending',run_id:run,ai_enabled:state.ai_enabled,facts:{}});
 }
 if(url.pathname.endsWith('/agent_finish_v2')){
  const b=await request.json(),run=runs.get(b.p_run),ct=run.contact,s=states.get(ct);
  if(run.version!==s.control_version||run.enabled&&!s.ai_enabled)return Response.json({message:'conversation_interrupted'},{status:400});
  s.ai_enabled=b.p_state!=='handoff';active--;
  if(b.p_reply)ready.set(ct,Date.now());
  if(ct===targetReady)resolveReady();
  return new Response(null,{status:204});
 }
 if(url.pathname.endsWith('/contacts')){
  assert.equal(url.searchParams.get('organization_id'),'eq.org');
  const ct=url.searchParams.get('external_id').slice(3);
  return Response.json(states.has(ct)?[{id:ct}]:[]);
 }
 if(url.pathname.endsWith('/conversations')){
  assert.equal(url.searchParams.get('organization_id'),'eq.org');assert.equal(url.searchParams.get('agent_id'),'eq.agent');
  const s=states.get(url.searchParams.get('contact_id').slice(3));return Response.json(s?[s]:[]);
 }
 if(url.pathname.endsWith('/whatsapp_handoff')){
  const b=await request.json();
  const s=states.get(b.p_contact)??{id:b.p_contact,ai_enabled:true,control_version:0,deleting:false};states.set(b.p_contact,s);
  assert.equal(b.p_org,'org');assert.equal(b.p_agent,'agent');
  s.ai_enabled=false;s.control_version++;return Response.json(s);
 }
 if(url.hostname==='openrouter.ai'){
  const b=await request.json();if(b.messages.at(-1).content==='Teste de intervenção durante o processamento'){modelReached();await modelWait;}
  return Response.json({choices:[{message:{content:'{"intent":"greeting"}'}}]});
 }
 if(url.pathname.endsWith('/agent_fail')){active--;return new Response(null,{status:204});}
 if(url.pathname==='/message/sendText/demo'){
  const b=await request.json(),ct=b.number+'@s.whatsapp.net',at=Date.now();
  assert.ok(at-ready.get(ct)>=5000,'response sent before the full five-second window');
  sentAt.push(at);sends++;return Response.json({key:{id:'outbound-'+sends}});
 }
 throw Error('Unexpected outbound request: '+url.pathname);
}}));
const request=(id,fromMe=false,jid=contact,message={conversation:'Olá'})=>mf.dispatchFetch('https://worker.test/webhooks/evolution',{method:'POST',headers:{Authorization:'Bearer '+'x'.repeat(32),'Content-Type':'application/json'},body:JSON.stringify({event:'messages.upsert',instance:'demo',data:{key:{id,fromMe,remoteJid:jid},message}})});
try{
 const results=await Promise.all([request('one'),request('two'),request('one')]);
 for(const response of results)assert.equal(response.status,200,await response.text());
 assert.equal(sends,2);assert.equal(maxActive,1);assert.ok(sentAt[1]-sentAt[0]>=5000);
 assert.equal((await request('outbound-1',true)).status,200);assert.equal(states.get(contact).ai_enabled,true);

 const noticed=untilReady(contact),pending=request('three');await noticed;
 const takeover=await request('staff-one',true);assert.equal(takeover.status,200,await takeover.text());
 const stopped=await pending;assert.equal(stopped.status,200);assert.equal((await stopped.json()).status,'cancelled');
 assert.equal(sends,2);assert.equal(states.get(contact).ai_enabled,false);
 assert.equal((await request('three')).status,200);assert.equal(sends,2);

 // Explicit operator resume cannot release an old queued reply or replay.
 const s=states.get(contact);s.ai_enabled=true;s.control_version++;
 assert.equal((await request('three')).status,200);assert.equal(sends,2);
 assert.equal((await request('four')).status,200);assert.equal(sends,3);

 // Staff audio also stops the agent; patient audio transcription remains separate.
 assert.equal((await request('staff-audio',true,contact,{audioMessage:{url:'https://media.test'}})).status,200);
 assert.equal((await request('five')).status,200);assert.equal(sends,3);

 // A different patient's conversation remains independent.
 assert.equal((await request('other',false,'5551888888888@s.whatsapp.net')).status,200);assert.equal(sends,4);
 const heldContact='5551777777777@s.whatsapp.net';
 const held=request('held',false,heldContact,{conversation:'Teste de intervenção durante o processamento'});
 await modelStarted;
 assert.equal((await request('doctor-while-model',true,heldContact)).status,200);
 assert.equal(states.get(heldContact).ai_enabled,false,'pause must commit while the model is pending');
 releaseModel();
 const cancelled=await held;assert.equal(cancelled.status,200);assert.equal((await cancelled.json()).status,'cancelled');
 assert.equal(sends,4);assert.equal(states.get(heldContact).ai_enabled,false);

 const firstOwn='5551666666666@s.whatsapp.net';
 assert.equal((await request('staff-first',true,firstOwn)).status,200);
 assert.equal(states.get(firstOwn).ai_enabled,false);
 assert.equal((await request('patient-after-staff',false,firstOwn)).status,200);assert.equal(sends,4);
 console.log('Worker + Durable Object: real five-second waits, serialized processing, authenticated staff takeover, bot echo filtering, cancelled replay, explicit resume and conversation isolation passed (mock external services).');
}finally{await mf.dispose()}

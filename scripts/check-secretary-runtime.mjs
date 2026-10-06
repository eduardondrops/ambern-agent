import assert from 'node:assert/strict';
import {randomUUID,createECDH,randomBytes} from 'node:crypto';
import {build} from 'esbuild';
import {Miniflare,convertV4MiniflareOptions} from 'miniflare';
const bundle=await build({entryPoints:['src/worker.ts'],bundle:true,write:false,format:'esm',platform:'browser',external:['node:crypto']});
const token='t'.repeat(48),origin='https://worker.test';let modelCalls=0,dbCalls=0,eventWrites=0,recoveryCalls=0;let recoveryInjected=false;const events=new Map(),patients=new Map();let deletes=0,pushes=0;const operationRecords=[],reminderMessages=[];
const multi=process.env.SECRETARY_MULTI==='1',natural=process.env.NATURAL_LANGUAGE==='1';
const clinic={name:'Teste',services:['Dermatologia','Retorno de cirurgia'],professionals:[{id:'principal',name:'Principal',calendar_id:'calendar'},{id:'segundo',name:'Segundo',calendar_id:'other-calendar'}],hours:{weekdays:[1,2,3,4,5],open:480,close:1080},faq:[]};
const mf=new Miniflare(convertV4MiniflareOptions({modules:true,compatibilityDate:'2026-09-29',compatibilityFlags:['nodejs_compat'],script:bundle.outputFiles[0].text,durableObjects:{CLINIC_NOTIFICATIONS:{className:'ClinicNotifications',useSQLite:true},GOOGLE_CALENDAR_CONNECTIONS:{className:'GoogleCalendarConnection',useSQLite:true},WHATSAPP_CONVERSATIONS:{className:'WhatsAppConversation',useSQLite:true}},bindings:{...(multi?{PLAYGROUND_CLINIC_CONFIG:JSON.stringify(clinic)}:{}),ENABLE_PLAYGROUND_SECRETARY:'true',ENABLE_AGENT_TEST_ENDPOINT:'true',ENABLE_CALENDAR_BOOKING:'true',AGENT_TEST_TOKEN:token,LLM_PROVIDER:'openrouter',OPENROUTER_MODEL:natural?'openrouter/free':'fake',...(natural?{PLAYGROUND_LLM_MODEL:'fixture/primary:free'}:{}),OPENROUTER_API_KEY:'fake',SUPABASE_URL:'https://db.test',SUPABASE_SECRET_KEY:'fake',ORGANIZATION_ID:'org',AGENT_ID:'agent',GOOGLE_CLIENT_ID:'mock',GOOGLE_CLIENT_SECRET:'mock',GOOGLE_REDIRECT_URI:origin+'/api/calendar/callback',GOOGLE_CALENDAR_ID:'calendar'},outboundService:async req=>{
 const url=new URL(req.url);
 if(url.hostname==='fcm.googleapis.com'){pushes++;assert.match(req.headers.get('Authorization'),/^vapid /);return new Response('',{status:201});}
 if(url.hostname==='oauth2.googleapis.com')return Response.json({access_token:'mock-access',refresh_token:'mock-refresh',expires_in:3600,scope:'https://www.googleapis.com/auth/calendar.freebusy https://www.googleapis.com/auth/calendar.events'});
 if(url.hostname==='www.googleapis.com'){
  if(url.pathname.endsWith('/freeBusy')){const b=await req.json();return Response.json({calendars:{[b.items[0].id]:{busy:[...events.values()].filter(e=>(e.__calendar??'calendar')===b.items[0].id&&Date.parse(e.start.dateTime)<Date.parse(b.timeMax)&&Date.parse(e.end.dateTime)>Date.parse(b.timeMin)).map(e=>({start:e.start.dateTime,end:e.end.dateTime}))}}});}
  const id=url.pathname.split('/').at(-1),calendar=decodeURIComponent(url.pathname.split('/')[4]);
  if(req.method==='GET')return id==='events'?Response.json({items:[...events.values()].filter(e=>Date.parse(e.start.dateTime)<Date.parse(url.searchParams.get('timeMax'))&&Date.parse(e.end.dateTime)>Date.parse(url.searchParams.get('timeMin')))}):events.has(id)?Response.json(events.get(id)):Response.json({error:'notFound'},{status:404});
  if(req.method==='GET'&&id!=='events'&&events.has(id))assert.equal(events.get(id).__calendar,calendar);
  if(req.method==='DELETE'){assert.equal(req.headers.get('if-match'),events.get(id).etag);events.delete(id);deletes++;return new Response(null,{status:204});}
  const b=await req.json(),key=req.method==='POST'?b.id:id,old=events.get(key);
  if(req.method==='PATCH')assert.equal(req.headers.get('if-match'),old.etag);
  eventWrites++;const e={...old,...b,__calendar:calendar,id:key,etag:'etag-'+eventWrites};if(b.extendedProperties?.private){const properties={...old?.extendedProperties?.private,...b.extendedProperties.private};for(const [k,v] of Object.entries(properties))if(v===null)delete properties[k];e.extendedProperties={private:properties};}events.set(key,e);return Response.json(e);
 }
 if(url.hostname==='db.test'){
 dbCalls++;
 if(url.pathname.endsWith('/playground_patient')){const b=await req.json();if(b.p_name&&!patients.has(b.p_phone))patients.set(b.p_phone,{id:randomUUID(),name:b.p_name,phone:b.p_phone,insurance:b.p_insurance});return Response.json(patients.get(b.p_phone)??null);}
 if((url.pathname.endsWith('/agent_begin_v4')||url.pathname.endsWith('/agent_begin_v5'))){const b=await req.json();assert.match(b.p_contact,/^web-/);return Response.json({status:'pending',run_id:randomUUID(),ai_enabled:true,facts:{},memory:{}});}
 if(url.pathname.endsWith('/agent_finish_v2'))return new Response(null,{status:204});
 if(url.pathname.endsWith('/conversation_patient_bind'))return new Response(null,{status:204});
 if(url.pathname.endsWith('/clinic_knowledge_search'))return Response.json([]);
 if(url.pathname.endsWith('/contacts'))return Response.json([]);
 if(url.pathname.endsWith('/operational_record')){operationRecords.push(await req.json());return new Response(null,{status:204});}
 if(url.pathname.endsWith('/operations_message')){reminderMessages.push(await req.json());return Response.json(randomUUID());}
 if(url.pathname.endsWith('/operations_conversations'))return Response.json([]);
 }
 if(url.hostname==='openrouter.ai'){
  if(req.method==='GET'&&['/api/v1/key','/api/v1/credits'].includes(url.pathname))return Response.json({data:url.pathname.endsWith('/key')?{limit:null,is_free_tier:true}:{total_credits:0,total_usage:0}});
  modelCalls++;const b=await req.json(),last=b.messages.at(-1);
  if(natural&&last.role==='user'&&last.content.startsWith('qria')&&!recoveryInjected){recoveryInjected=true;assert.equal(b.models[0],'fixture/primary:free');return Response.json({model:'fixture/primary',choices:[{finish_reason:'length',message:{content:'{"intent":'}}]});}
  if(b.model==='google/gemma-4-31b-it:free'){recoveryCalls++;assert.equal(b.models,undefined);assert.equal(b.response_format.type,'json_object');}
  let decision;
  if(last.role==='system'&&b.response_format.json_schema?.name==='secretary_reply')decision={reply:JSON.parse(last.content).base};
  else {
   const message=b.messages.filter(m=>m.role==='user').at(-1).content,text=message.toLowerCase(),date=message.match(/\d{4}-\d{2}-\d{2}/)?.[0];
   decision=text.includes('agendar consulta')||text.startsWith('qria')?{intent:'book',service:text.includes('retorno')?'Retorno de cirurgia':'Dermatologia',date,time:'15h'}:
    text.startsWith('mudar o objetivo')?{intent:'reason',service:'Retorno de cirurgia'}:
    text.startsWith('remarcar')||text.startsWith('não consigo')?{intent:'move',date,time:'16h'}:
    text.startsWith('cancelar consulta')||text.startsWith('tira')?{intent:'cancel'}:
    text==='minhas consultas'?{intent:'list'}:
    text.startsWith('meu nome')?{intent:'answer',name:'Eduardo'}:
    process.env.PROCEDURES==='1'&&/^\d{4}-\d{2}-\d{2}/.test(text)?{intent:'answer',date,time:'15h'}:
    ['principal','segundo'].includes(text)?{intent:'answer',professional:text}:{intent:'greeting'};
   for(const k of ['service','insurance','professional','period'])if(decision[k]!==undefined)decision[k+'_text']=message;
  }
  return Response.json({choices:[{message:{content:JSON.stringify(decision)}}]});
 }
 throw Error('Unexpected upstream: web must not depend on Evolution');
}}));
const send=(path,method='GET',body,cookie)=>mf.dispatchFetch(origin+path,{method,redirect:'manual',headers:{Origin:origin,'Content-Type':'application/json',...(cookie?{Cookie:cookie}:{})},...(body?{body:JSON.stringify(body)}:{})});
try{
 assert.equal((await send('/playground')).status,200);
 const callback=await send('/api/calendar/callback');assert.equal(callback.status,303,await callback.clone().text());assert.match(callback.headers.get('location'),/calendar_invalid_state/);
 assert.equal((await send('/api/playground/session')).status,401);assert.equal(dbCalls,0);
 const login=await send('/api/playground/session','POST',{token});assert.equal(login.status,200);const cookie=login.headers.get('set-cookie').split(';')[0];
 const start=await send('/api/calendar/connect','POST',undefined,cookie);assert.equal(start.status,200);
 const oauthCookie=start.headers.get('set-cookie').split(';')[0];
 const state=new URL((await start.json()).url).searchParams.get('state');
 const done=await send('/api/calendar/callback?code=mock-code&state='+state,'GET',undefined,oauthCookie);
 assert.equal(done.status,303);assert.equal(done.headers.get('location'),origin+'/playground?calendar=connected');assert.match(done.headers.get('set-cookie'),/Max-Age=0/);
 const status=await send('/api/calendar/status','GET',undefined,cookie);assert.equal((await status.json()).connected,true);
 if(process.env.ONBOARDING==='1'){
  const get=await send('/api/panel/onboarding','GET',undefined,cookie);assert.equal(get.status,200);const initial=await get.json();
  assert.equal((await send('/api/panel/onboarding')).status,401);
  const blank={...initial.clinic,name:''};let saved=await (await send('/api/panel/onboarding/draft','POST',{clinic:blank,base_revision:initial.revision,draft_revision:0},cookie)).json();
  assert.equal((await (await send('/api/panel/onboarding','GET',undefined,cookie)).json()).clinic.name,initial.clinic.name);
  let review=await (await send('/api/panel/onboarding/review','POST',{base_revision:initial.revision,draft_revision:saved.draft.revision},cookie)).json();assert.ok(review.issues.some(i=>i.field==='name'));
  assert.equal((await send('/api/panel/onboarding/publish','POST',{base_revision:initial.revision,draft_revision:saved.draft.revision},cookie)).status,400);
  const complete={...initial.clinic,assistant_name:'Ana',tone:'warm',service_details:initial.clinic.services.map(name=>({name,duration_minutes:name==='Dermatologia'?60:30})),payment:{private_allowed:true,insurance_mode:'listed',accepted:[{name:'Unimed',aliases:[]}]},appointment_rules:{buffer_minutes:15,min_notice_minutes:30,horizon_days:90,cancel_notice_hours:0,move_notice_hours:0},reception:{ask_payment:true,reminders_24h:true,handoff_triggers:['reembolso']}};
  if(process.env.PROCEDURES==='1')complete.procedures=[{id:'rinoplastia',name:'Rinoplastia',aliases:['cirurgia do nariz'],description:'Avaliação individual.',evaluation_service:'Dermatologia',providers:[{professional_id:initial.clinic.professionals[0].id,payment:{private_allowed:true,insurance_mode:'listed',accepted:['Unimed']}}]}];
  saved=await (await send('/api/panel/onboarding/draft','POST',{clinic:complete,base_revision:initial.revision,draft_revision:saved.draft.revision},cookie)).json();
  review=await (await send('/api/panel/onboarding/review','POST',{base_revision:initial.revision,draft_revision:saved.draft.revision},cookie)).json();assert.equal(review.issues.length,0);
  const publish=await send('/api/panel/onboarding/publish','POST',{base_revision:initial.revision,draft_revision:saved.draft.revision},cookie);assert.equal(publish.status,200,await publish.clone().text());
  assert.equal((await (await send('/api/calendar/status','GET',undefined,cookie)).json()).connected,true);assert.equal(eventWrites,0);
 }
 const peer=createECDH('prime256v1');peer.generateKeys();
 const subscription={endpoint:'https://fcm.googleapis.com/fcm/send/test-token',keys:{p256dh:peer.getPublicKey().toString('base64url'),auth:randomBytes(16).toString('base64url')}};
 assert.equal((await send('/api/notifications/subscribe','POST',{subscription},cookie)).status,200);
 const id=randomUUID();const reply=await send('/api/playground/messages','POST',{conversation_id:id,request_id:randomUUID(),message:'Olá'},cookie);assert.equal(reply.status,200,await reply.clone().text());assert.match((await reply.json()).reply,/Olá/);
 assert.ok(modelCalls>0);assert.equal((await send('/api/playground/conversations/'+id,'GET',undefined,cookie)).status,200);
 const next=new Date(Date.now()+86400000);while([0,6].includes(next.getUTCDay()))next.setUTCDate(next.getUTCDate()+1);const day=next.toISOString().slice(0,10);
 const following=new Date(next.getTime()+86400000);while([0,6].includes(following.getUTCDay()))following.setUTCDate(following.getUTCDate()+1);const later=following.toISOString().slice(0,10);
 const chat=async message=>{const r=await send('/api/playground/messages','POST',{conversation_id:id,request_id:randomUUID(),message},cookie);assert.equal(r.status,200,await r.clone().text());return (await r.json()).reply;};
 if(process.env.PROCEDURES==='1'){assert.match(await chat('Vocês fazer rinoplastia?'),/Sim.*Rinoplastia/);assert.match(await chat('Sim'),/telefone/);}else assert.match(await chat((natural?'qria uma cnsulta de pele pra ':'Agendar consulta de Dermatologia para ')+day+' às 15h'),/telefone/);
 assert.match(await chat('11999990001'),/chama/);assert.match(await chat('Meu nome é Eduardo'),/convênio/);assert.match(await chat('não'),process.env.PROCEDURES==='1'?/data e horário/:multi?/Qual profissional/:/confirm/);if(process.env.PROCEDURES==='1')assert.match(await chat(day+' às 15h'),/Rinoplastia.*Posso confirmar/);if(multi)assert.match(await chat('principal'),/confirm/);assert.equal(eventWrites,0);
 assert.match(await chat('confirmo'),/confirmada/);const original=[...events.values()][0];if(process.env.PROCEDURES==='1'){assert.equal(original.extendedProperties.private.ambernProcedure,'rinoplastia');assert.equal(original.extendedProperties.private.ambernInsurance,'false');assert.match(original.description,/Avaliação solicitada sobre: Rinoplastia/);}
 if(process.env.ONBOARDING==='1')assert.equal((Date.parse(original.end.dateTime)-Date.parse(original.start.dateTime))/60000,60);
 if(process.env.OPERATIONS==='1'){
  assert.equal((await send('/painel')).status,200);
  assert.equal((await send('/api/panel/overview')).status,401);
  const read=await send('/api/panel/overview','GET',undefined,cookie);assert.equal(read.status,200,await read.clone().text());
  const operations=await read.json();assert.equal(operations.appointments.length,1);assert.equal(operations.appointments[0].status,'booked');assert.ok(operationRecords.length>=1);
  assert.equal((await send('/api/panel/simulate-reminder','POST',{id:original.id},cookie)).status,200);
  assert.equal(reminderMessages.length,1);
  assert.match(await chat('sim'),/presença está confirmada/);assert.equal(eventWrites,1);
  const present=await (await send('/api/panel/overview','GET',undefined,cookie)).json();assert.equal(present.appointments[0].presence,'confirmed');
 }

 assert.match(await chat('Mudar o objetivo de dermatologia para retorno de cirurgia'),/alterar apenas/i);await chat('confirmo');
 assert.equal(events.get(original.id).start.dateTime,original.start.dateTime);assert.match(events.get(original.id).summary,/Retorno de cirurgia/);if(process.env.PROCEDURES==='1')assert.equal(events.get(original.id).extendedProperties.private.ambernProcedure,undefined);
 await chat((natural?'não consigo nessa data, troca para ':'Remarcar para ')+later+' às 16h');await chat('confirmo');
 assert.equal(events.size,1);assert.equal(eventWrites,3);assert.match(events.get(original.id).start.dateTime,new RegExp(later+'T16:00'));assert.match(events.get(original.id).summary,/Retorno de cirurgia/);if(process.env.PROCEDURES==='1')assert.equal(events.get(original.id).extendedProperties.private.ambernProcedure,undefined);
 await chat('confirmo');assert.equal(eventWrites,3);
 const second=randomUUID();
 const other=async message=>{const r=await send('/api/playground/messages','POST',{conversation_id:second,request_id:randomUUID(),message},cookie);assert.equal(r.status,200,await r.clone().text());return (await r.json()).reply;};
 assert.match(await other('minhas consultas'),/telefone/);assert.match(await other('11999990001'),/Encontrei/);assert.match(await other('sim'),/Retorno de cirurgia/);
 assert.match(await other(natural?'tira minha consulta da agenda':'cancelar consulta'),/confirm/);assert.match(await other('confirmo'),/cancelada/);assert.equal(events.size,0);assert.equal(deletes,1);
 assert.match(await other('confirmo'),/Não há uma proposta/);assert.equal(deletes,1);assert.ok(modelCalls>0);
 if(natural&&process.env.PROCEDURES!=='1'){
  assert.equal(recoveryCalls,1);assert.equal(recoveryInjected,true);
  const ai=await (await send('/api/panel/ai-status','GET',undefined,cookie)).json();assert.equal(ai.last_recovery.attempts,2);assert.equal(ai.last_recovery.fallback_used,true);assert.equal(ai.last_recovery.previous_error,'provider_truncated_response');assert.ok(ai.recovery_models.includes('google/gemma-4-31b-it:free'));
  console.log('Secretary workerd: truncated primary recovered through a free concrete model, identity and draft retained, one creation and no duplicated calendar mutations passed (mock upstreams).');
 }
 if(multi){
  await other('Agendar consulta de Dermatologia para '+day+' às 15h');await other('principal');await other('confirmo');
  await other('Agendar consulta de Dermatologia para '+day+' às 15h');await other('segundo');await other('confirmo');
  assert.equal(events.size,2);assert.deepEqual(new Set([...events.values()].map(e=>e.__calendar)),new Set(['calendar','other-calendar']));
 }
 for(let i=0;i<30&&pushes===0;i++)await new Promise(r=>setTimeout(r,200));
 assert.ok(pushes>=1,'confirmed booking must reach push provider through both durable outboxes');
 if(process.env.OPERATIONS==='1'){const final=await(await send('/api/panel/overview','GET',undefined,cookie)).json();assert.equal(final.appointments[0].status,'cancelled');assert.equal(final.appointments[0].reminder_status,'cancelled');assert.equal(reminderMessages.length,1);}
 if(natural&&!multi&&process.env.ONBOARDING!=='1'){
  const conversation=randomUUID(),before=eventWrites;
  const afternoonChat=async message=>{const response=await send('/api/playground/messages','POST',{conversation_id:conversation,request_id:randomUUID(),message},cookie);assert.equal(response.status,200,await response.clone().text());const result=await response.json();assert.doesNotMatch(result.reply,/IA ficará pausad|encaminhar à equipe/);return result.reply;};
  assert.match(await afternoonChat('Agendar consulta de retorno de cirurgia'),/telefone/);
  assert.match(await afternoonChat('Cláudia Teste meu whatsapp é ddd 51 numero 99999-0002'),/convênio|particular/);
  assert.match(await afternoonChat('particular'),/data e horário/);
  const options=await afternoonChat(day);assert.match(options,/08:00/);assert.match(options,/12:00/);
  for(const phrase of ['e a tarde?','nao tem horario a tarde?','e a tarde?']){
   const offered=await afternoonChat(phrase);assert.match(offered,/à tarde/);assert.doesNotMatch(offered,/\b(?:08|09|10|11):\d\d/);
  }
  assert.match(await afternoonChat('14h30'),/Cláudia Teste.*14:30.*Posso confirmar/);assert.equal(eventWrites,before);
  assert.match(await afternoonChat('sim confirma'),/confirmada/);assert.equal(eventWrites,before+1);
  const created=[...events.values()].find(e=>e.start.dateTime===day+'T14:30:00-03:00');assert.ok(created);assert.match(created.summary,/Cláudia Teste.*Retorno de cirurgia|Retorno de cirurgia.*Cláudia Teste/);assert.ok(patients.has('5551999990002'));
  console.log('Secretary workerd: narrated DDD/name intake, same-day afternoon filtering, repeated availability without handoff and explicit booking consent passed (mock upstreams).');
 }
 console.log('Secretary workerd: authenticated patient intake/reuse, Google OAuth, booking, reason change, reschedule, conditional DELETE 204, duplicate confirmation and no Evolution dependency passed (mock upstreams).');
}finally{await mf.dispose();}

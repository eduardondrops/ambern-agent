import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {build} from 'esbuild';
import {Miniflare,convertV4MiniflareOptions} from 'miniflare';
const bundle=await build({entryPoints:['src/worker.ts'],bundle:true,write:false,format:'esm',platform:'browser',external:['node:crypto']});
const token='t'.repeat(48),origin='https://worker.test',orgs=[],reads=[],keys=[],google=[],models=[];
const mf=new Miniflare(convertV4MiniflareOptions({modules:true,compatibilityDate:'2026-09-29',compatibilityFlags:['nodejs_compat'],script:bundle.outputFiles[0].text,durableObjects:{AMBERN_DIRECTORY:{className:'AgencyDirectory',useSQLite:true},GOOGLE_CALENDAR_CONNECTIONS:{className:'GoogleCalendarConnection',useSQLite:true},CLINIC_NOTIFICATIONS:{className:'ClinicNotifications',useSQLite:true}},bindings:{ENABLE_PLAYGROUND_SECRETARY:'true',ENABLE_AGENT_TEST_ENDPOINT:'true',ENABLE_CALENDAR_BOOKING:'true',AGENT_TEST_TOKEN:token,LLM_PROVIDER:'openrouter',OPENROUTER_MODEL:'primary-model',OPENROUTER_API_KEY:'primary-private',SUPABASE_URL:'https://db.test',SUPABASE_SECRET_KEY:'db-private',ORGANIZATION_ID:'primary-org',AGENT_ID:'primary-agent',GOOGLE_CLIENT_ID:'client',GOOGLE_CLIENT_SECRET:'secret',GOOGLE_REDIRECT_URI:origin+'/api/calendar/callback',GOOGLE_CALENDAR_ID:'primary-calendar',EVOLUTION_API_KEY:'primary-evolution-private',PLAYGROUND_DEMO_PROFILE:'lorenzo-v2'},outboundService:async req=>{
 const u=new URL(req.url);
 if(u.hostname==='db.test'){
  if(u.pathname.endsWith('/ambern_provision_agency')){const b=await req.json();orgs.push(b);return new Response(null,{status:204});}
  if(u.pathname.endsWith('/agent_begin_v5')){const b=await req.json();reads.push(b.p_org);return Response.json({status:'pending',run_id:randomUUID(),ai_enabled:true,facts:{},history:[],memory:{},control_version:0});}
  if(req.method==='POST')return new Response(null,{status:204});
  reads.push(u.searchParams.get('organization_id'));return Response.json([]);
 }
 if(u.hostname==='oauth2.googleapis.com')return Response.json({access_token:'access',refresh_token:'refresh',expires_in:3600,scope:'https://www.googleapis.com/auth/calendar.freebusy https://www.googleapis.com/auth/calendar.events'});
 if(u.hostname==='www.googleapis.com'&&u.pathname.endsWith('/freeBusy')){const b=await req.json();google.push(b.items[0].id);return Response.json({calendars:{[b.items[0].id]:{busy:[]}}});}
 if(u.hostname==='openrouter.ai'){
  keys.push(req.headers.get('authorization'));if(u.pathname.endsWith('/key'))return Response.json({data:{limit:null,limit_remaining:null,is_free_tier:true}});
  if(u.pathname.endsWith('/credits'))return Response.json({data:{total_credits:10,total_usage:3}});
  models.push(await req.json());throw Error('location must not spend model requests');
 }
 throw Error('Unexpected upstream');
}}));
const send=(path,method='GET',body,cookie,pin)=>mf.dispatchFetch(origin+path,{method,redirect:'manual',headers:{Origin:origin,'Content-Type':'application/json',...(cookie?{Cookie:cookie}:{}),...(pin?{'X-Ambern-Agency-ID':pin}:{})},...(body?{body:JSON.stringify(body)}:{})});
const data=async r=>{assert.equal(r.status,200,await r.clone().text());return r.json();};
try{
 assert.equal((await send('/agencias')).status,200);assert.equal((await send('/api/agencies/list')).status,401);
 const login=await send('/api/playground/session','POST',{token});const auth=login.headers.get('set-cookie').split(';')[0];
 const before=await data(await send('/api/panel/configuration','GET',undefined,auth));const ids=[];
 for(const suffix of ['a','b']){
  const request_id=randomUUID(),r=await send('/api/agencies/create','POST',{request_id,name:'Clinic '+suffix},auth);assert.equal(r.status,201,await r.clone().text());const {agency:a}=await r.json();ids.push(a.id);
  await data(await send('/api/agencies/create','POST',{request_id,name:a.name},auth));
  await data(await send('/api/agencies/settings','POST',{id:a.id,revision:1,name:a.name,provider:'openrouter',model:'model-'+suffix,api_key:'sk-or-private-'+suffix,calendar_id:'calendar-'+suffix},auth));
  const selected=await send('/api/agencies/select','POST',{id:a.id},auth),cookie=auth+'; '+selected.headers.get('set-cookie').split(';')[0];
  assert.equal((await send('/api/playground/messages','POST',{message:'oi'},cookie,a.id)).status,409);
  const draft=await data(await send('/api/panel/configuration','GET',undefined,cookie,a.id));assert.equal(draft.clinic.name,a.name);assert.equal(draft.clinic.professionals.length,0);
  const clinic={...draft.clinic,assistant_name:'Ana '+suffix,services:['Consulta'],professionals:[{id:'doctor',name:'Doctor '+suffix,calendar_id:'calendar-'+suffix}],hours:{weekdays:[1,2,3,4,5],open:480,close:1080},address:'Test address '+suffix,location:{maps_url:'https://maps.app.goo.gl/location-'+suffix,send_on_confirmation:true,reference:''}};
  await data(await send('/api/panel/configuration','POST',clinic,cookie,a.id));
  const start=await send('/api/calendar/connect','POST',undefined,cookie,a.id),oauth=await data(start),state=new URL(oauth.url).searchParams.get('state');
  const callback=await send('/api/calendar/callback?code=test&state='+state,'GET',undefined,cookie+'; '+start.headers.get('set-cookie').split(';')[0]);assert.equal(callback.status,303,await callback.clone().text());assert.match(callback.headers.get('location'),/calendar=connected/);
  await data(await send('/api/agencies/activate','POST',{id:a.id,revision:2},cookie));
  const answer=await data(await send('/api/playground/messages','POST',{message:'Qual o endereço?',conversation_id:randomUUID(),request_id:randomUUID()},cookie,a.id));assert.match(answer.reply,new RegExp('location-'+suffix));assert.doesNotMatch(answer.reply,new RegExp('location-'+(suffix==='a'?'b':'a')));
  const status=await data(await send('/api/panel/ai-status','GET',undefined,cookie,a.id));assert.equal(status.status,'authenticated',JSON.stringify(status));assert.equal(status.configured_model,'model-'+suffix);assert.equal(status.account_balance_usd,7);assert.doesNotMatch(JSON.stringify(status),/sk-or-private|db-private/);
  const documents=await data(await send('/api/panel/knowledge','GET',undefined,cookie,a.id));assert.deepEqual(documents.documents,[]);
 }
 assert.equal(orgs.length,2);assert.notEqual(orgs[0].p_org,orgs[1].p_org);assert.deepEqual(google,['calendar-a','calendar-b']);assert.equal(models.length,0);assert.ok(reads.includes(orgs[0].p_org)&&reads.includes(orgs[1].p_org));assert.ok(reads.includes('eq.'+orgs[0].p_org)&&reads.includes('eq.'+orgs[1].p_org));assert.ok(keys.every(k=>k!=='Bearer primary-private'));
 const switchB=await send('/api/agencies/select','POST',{id:ids[1]},auth),bCookie=auth+'; '+switchB.headers.get('set-cookie').split(';')[0];
 assert.equal((await send('/api/panel/configuration','POST',{},bCookie,ids[0])).status,409);assert.equal((await send('/api/panel/configuration','GET',undefined,bCookie,ids[0])).status,409);
 assert.equal((await send('/api/agencies/runtime','GET',undefined,auth)).status,404);
 const list=await data(await send('/api/agencies/list','GET',undefined,auth));assert.equal(list.agencies.length,3);assert.doesNotMatch(JSON.stringify(list),/sk-or-private|primary-private|db-private|primary-evolution/);
 const after=await data(await send('/api/panel/configuration','GET',undefined,auth));assert.deepEqual(after,before);
 console.log('Workerd: two clinics isolated; provisioning retry, own OAuth/model/key/location/RAG scope, draft gate, stale tabs and primary preservation verified. External APIs mocked.');
}finally{await mf.dispose();}

import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {build} from 'esbuild';
import {Miniflare,convertV4MiniflareOptions} from 'miniflare';
const bundle=await build({entryPoints:['src/worker.ts'],bundle:true,write:false,format:'esm',platform:'browser',external:['node:crypto']});
const token='t'.repeat(48),origin='https://worker.test';let modelCalls=0,dbCalls=0;
const mf=new Miniflare(convertV4MiniflareOptions({modules:true,compatibilityDate:'2026-09-29',compatibilityFlags:['nodejs_compat'],script:bundle.outputFiles[0].text,durableObjects:{GOOGLE_CALENDAR_CONNECTIONS:{className:'GoogleCalendarConnection',useSQLite:true},WHATSAPP_CONVERSATIONS:{className:'WhatsAppConversation',useSQLite:true}},bindings:{ENABLE_AGENT_TEST_ENDPOINT:'true',AGENT_TEST_TOKEN:token,LLM_PROVIDER:'openrouter',OPENROUTER_MODEL:'fake',OPENROUTER_API_KEY:'fake',SUPABASE_URL:'https://db.test',SUPABASE_SECRET_KEY:'fake',ORGANIZATION_ID:'org',AGENT_ID:'agent',GOOGLE_CLIENT_ID:'mock',GOOGLE_CLIENT_SECRET:'mock',GOOGLE_REDIRECT_URI:origin+'/api/calendar/callback',GOOGLE_CALENDAR_ID:'calendar'},outboundService:async req=>{
 const url=new URL(req.url);
 if(url.hostname==='oauth2.googleapis.com')return Response.json({access_token:'mock-access',refresh_token:'mock-refresh',expires_in:3600,scope:'https://www.googleapis.com/auth/calendar.freebusy'});
 if(url.hostname==='www.googleapis.com')return Response.json({calendars:{calendar:{busy:[]}}});
 if(url.hostname==='db.test'){
 dbCalls++;
 if(url.pathname.endsWith('/agent_begin_v3')){const b=await req.json();assert.match(b.p_contact,/^web-/);return Response.json({status:'pending',run_id:randomUUID(),ai_enabled:true,facts:{},memory:{}});}
 if(url.pathname.endsWith('/agent_finish_v2'))return new Response(null,{status:204});
 if(url.pathname.endsWith('/contacts'))return Response.json([]);
 }
 if(url.hostname==='openrouter.ai'){modelCalls++;return Response.json({choices:[{message:{content:'{"intent":"greeting"}'}}]});}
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
 const id=randomUUID();const reply=await send('/api/playground/messages','POST',{conversation_id:id,request_id:randomUUID(),message:'Olá'},cookie);assert.equal(reply.status,200,await reply.clone().text());assert.match((await reply.json()).reply,/Olá/);
 assert.equal(modelCalls,1);assert.equal((await send('/api/playground/conversations/'+id,'GET',undefined,cookie)).status,200);
 console.log('Playground Worker: cookie login, authorized message, engine, history, Google OAuth callback redirects and no Evolution dependency passed (mock upstreams).');
}finally{await mf.dispose();}

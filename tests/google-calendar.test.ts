import {test} from 'node:test';
import assert from 'node:assert/strict';
import {GoogleCalendarConnection,calendarRoute,type CalendarStorage} from '../src/google-calendar.ts';
class Storage implements CalendarStorage {
 data=new Map<string,unknown>();
 async get<T>(key:string){return structuredClone(this.data.get(key)) as T|undefined;}
 async put<T>(key:string,value:T){this.data.set(key,structuredClone(value));}
 async delete(key:string){return this.data.delete(key);}
 async setAlarm(){}
}
const env={GOOGLE_CLIENT_ID:'client',GOOGLE_CLIENT_SECRET:'secret-test',GOOGLE_REDIRECT_URI:'https://agent.test/api/calendar/callback',GOOGLE_CALENDAR_ID:'selected-calendar',ORGANIZATION_ID:'org-A'};
const scope='https://www.googleapis.com/auth/calendar.freebusy https://www.googleapis.com/auth/calendar.events';
test('calendar rejection is diagnosed; a lost successful response is reconciled by id without another write',async()=>{
 for(const mode of ['rejected','lost'] as const){
  const storage=new Storage(),e={...env,AGENT_ID:'agent',ENABLE_CALENDAR_BOOKING:'true'};let posts=0,event:any;
  await storage.put('tokens',{access:'test',refresh:'test',expires:Date.now()+3600000,calendar:e.GOOGLE_CALENDAR_ID,client:e.GOOGLE_CLIENT_ID,organization:e.ORGANIZATION_ID,scopes:scope.split(' ')});
  const transport:typeof fetch=async(input,init)=>{const u=new URL(String(input));if(u.pathname.endsWith('/freeBusy'))return Response.json({calendars:{[e.GOOGLE_CALENDAR_ID]:{busy:[]}}});if(init?.method==='POST'){
   posts++;const b=JSON.parse(String(init.body));assert.ok(Object.values(b.extendedProperties.private).every(v=>typeof v==='string'));if(mode==='rejected')return Response.json({error:{message:'private payload detail',errors:[{reason:'invalid'}]}},{status:400});event={...b,etag:'tag'};throw Error('response lost after commit');
  }return event?Response.json(event):new Response(null,{status:404});};
  const c=new GoogleCalendarConnection({storage},e,transport),day=new Date(Date.now()+86400000);while([0,6].includes(day.getUTCDay()))day.setUTCDate(day.getUTCDate()+1);
  const send=(message:string)=>c.fetch(new Request('https://internal/chat',{method:'POST',body:JSON.stringify({agent:'agent',input:{request_id:crypto.randomUUID(),contact:'test-contact',message},memory:{name:'Teste'}})}));
  const proposal=await send('Agendar consulta de Dermatologia para '+day.toISOString().slice(0,10)+' às 15h');assert.equal(proposal.status,200,await proposal.clone().text());
  const done=await send('confirmo');assert.equal(posts,1);
  if(mode==='lost'){assert.equal(done.status,200,await done.clone().text());assert.match((await done.json()).reply,/confirmada/);}
  else{assert.equal((await done.json()).error,'calendar_write_rejected');const status=await (await c.fetch(new Request('https://internal/status'))).json();assert.equal(status.last_write_error.status,400);assert.ok(!JSON.stringify(status).includes('private payload detail'));}
 }
});
function fixture(){
 const storage=new Storage(),calls:{url:string;body:string}[]=[];
 const state={invalidGrant:false,denied:false,apiDisabled:false};
 const transport:typeof fetch=async(input,init)=>{
  const url=String(input);calls.push({url,body:String(init?.body)});
  if(url==='https://oauth2.googleapis.com/token')return state.invalidGrant?Response.json({error:'invalid_grant'},{status:400}):Response.json({access_token:'access-test',refresh_token:'refresh-test',expires_in:3600,scope});
  assert.equal(url,'https://www.googleapis.com/calendar/v3/freeBusy');
  if(state.apiDisabled)return Response.json({error:{errors:[{reason:'accessNotConfigured'}],message:'private upstream detail'}},{status:403});
  const body=JSON.parse(String(init?.body));assert.deepEqual(body.items,[{id:env.GOOGLE_CALENDAR_ID}]);
  return Response.json({calendars:{[env.GOOGLE_CALENDAR_ID]:state.denied?{errors:[{reason:'notFound'}]}:{busy:[]}}});
 };
 const connection=new GoogleCalendarConnection({storage},env,transport);
 return {storage,calls,state,connection};
}
async function start(c:GoogleCalendarConnection){
 const response=await c.fetch(new Request('https://internal/start'));
 const {url}=await response.json();
 assert.equal(new URL(url).origin,'https://accounts.google.com');
 assert.equal(new URL(url).searchParams.get('access_type'),'offline');
 const cookie=response.headers.get('set-cookie')!.split(';')[0]!;
 return {state:new URL(url).searchParams.get('state')!,cookie};
}
async function authorize(c:GoogleCalendarConnection){
 const {state,cookie}=await start(c);
 const request=new Request('https://internal/callback?code=test&state='+state,{headers:{cookie}});
 const r=await c.fetch(request);assert.equal(r.status,303);assert.equal(r.headers.get('location'),'https://agent.test/playground?calendar=connected');return request;
}
test('calendar status exposes missing names only and public routes require login',async()=>{
 const c=new GoogleCalendarConnection({storage:new Storage()},{});
 const status=await (await c.fetch(new Request('https://internal/status'))).json();
 assert.equal(status.connected,false);assert.equal(status.booking_enabled,false);assert.ok(status.missing.includes('GOOGLE_CLIENT_ID'));
 for(const path of ['status','busy','connect'])assert.equal((await calendarRoute(new Request('https://agent.test/api/calendar/'+path,{method:path==='connect'?'POST':'GET'}),env)).status,401);
});
test('OAuth state requires matching browser cookie, expires and cannot be replayed',async()=>{
 const f=fixture(),s=await start(f.connection);
 const bad=await f.connection.fetch(new Request('https://internal/callback?state='+s.state+'&code=test'));
 assert.match(bad.headers.get('location')!,/calendar_invalid_state/);assert.equal(f.calls.length,0);
 await f.storage.put('pending',{state:s.state,expires:Date.now()-1});
 const expired=await f.connection.fetch(new Request('https://internal/callback?state='+s.state+'&code=test',{headers:{cookie:s.cookie}}));
 assert.match(expired.headers.get('location')!,/calendar_invalid_state/);assert.equal(f.calls.length,0);
 const request=await authorize(f.connection),count=f.calls.length;
 const replay=await f.connection.fetch(request);assert.match(replay.headers.get('location')!,/calendar_invalid_state/);assert.equal(f.calls.length,count);
});
test('OAuth persists tokens privately and queries only configured calendar',async()=>{
 const f=fixture();await authorize(f.connection);
 const status=await (await f.connection.fetch(new Request('https://internal/status'))).text();
 assert.equal(JSON.parse(status).connected,true);assert.ok(!status.includes('access-test'));assert.ok(!status.includes('refresh-test'));
 const date=new Date(Date.now()+86400000).toISOString().slice(0,10);
 const busy=await f.connection.fetch(new Request('https://internal/busy?date='+date+'&calendar_id=other'));
 assert.equal(busy.status,200);assert.deepEqual((await busy.json()).busy,[]);
 f.state.denied=true;assert.equal((await f.connection.fetch(new Request('https://internal/busy?date='+date))).status,403);
});
test('expired credentials refresh; revoked grants clear authorization',async()=>{
 const f=fixture();await authorize(f.connection);
 const token=await f.storage.get<Record<string,unknown>>('tokens');await f.storage.put('tokens',{...token,expires:0});
 const date=new Date(Date.now()+86400000).toISOString().slice(0,10),request=new Request('https://internal/busy?date='+date);
 assert.equal((await f.connection.fetch(request)).status,200);assert.ok(f.calls.some(c=>c.body.includes('grant_type=refresh_token')));
 await f.storage.put('tokens',{...token,expires:0});f.state.invalidGrant=true;
 assert.equal((await f.connection.fetch(request)).status,503);assert.equal(await f.storage.get('tokens'),undefined);
});
test('authorization cannot migrate across organizations or calendar configuration',async()=>{
 const f=fixture();await authorize(f.connection);
 for(const changed of [{ORGANIZATION_ID:'other'},{GOOGLE_CALENDAR_ID:'other'}]){
  const c=new GoogleCalendarConnection({storage:f.storage},{...env,...changed});
  assert.equal((await (await c.fetch(new Request('https://internal/status'))).json()).connected,false);
 }
});
test('invalid dates and invalid redirect configuration fail safely',async()=>{
 const f=fixture();
 for(const date of ['2026-02-30','not-a-date','2020-01-01'])assert.equal((await f.connection.fetch(new Request('https://internal/busy?date='+date))).status,400);
 const c=new GoogleCalendarConnection({storage:f.storage},{...env,GOOGLE_REDIRECT_URI:'invalid'});
 const response=await c.fetch(new Request('https://internal/callback'));assert.equal(response.status,500);assert.equal(response.headers.get('location'),null);
});

test('disabled Calendar API has actionable sanitized callback diagnostic',async()=>{
 const f=fixture();f.state.apiDisabled=true;const {state,cookie}=await start(f.connection);
 const response=await f.connection.fetch(new Request('https://internal/callback?code=test&state='+state,{headers:{cookie}}));
 assert.match(response.headers.get('location')!,/calendar_api_disabled/);
 const status=await (await f.connection.fetch(new Request('https://internal/status'))).text();
 assert.equal(JSON.parse(status).last_error,'calendar_api_disabled');assert.equal(JSON.parse(status).connected,false);assert.ok(!status.includes('private upstream detail'));
 f.state.apiDisabled=false;await authorize(f.connection);
 assert.equal((await (await f.connection.fetch(new Request('https://internal/status'))).json()).last_error,null);
});

test('old read-only grants cannot write and internal chat route is not public',async()=>{
 const f=fixture();await authorize(f.connection);const t=await f.storage.get<Record<string,unknown>>('tokens');await f.storage.put('tokens',{...t,scopes:['https://www.googleapis.com/auth/calendar.freebusy']});
 const status=await (await f.connection.fetch(new Request('https://internal/status'))).json();assert.equal(status.connected,true);assert.equal(status.booking_enabled,false);
 const result=await f.connection.fetch(new Request('https://internal/chat',{method:'POST',body:JSON.stringify({input:{request_id:'12345678-1234-4123-8123-123456789012',contact:'test',message:'Agendar consulta'},memory:{}})}));
 assert.equal((await result.json()).error,'calendar_write_scope_required');
 assert.equal((await calendarRoute(new Request('https://agent.test/api/calendar/chat',{method:'POST'}),env)).status,404);
});
test('notification handoff retries without clearing a live OAuth flow',async()=>{
 const storage=new Storage();let attempts=0,fail=true;
 const connection=new GoogleCalendarConnection({storage},{...env,...({CLINIC_NOTIFICATIONS:{idFromName:()=> 'org-A',get:()=>({fetch:async()=>{attempts++;if(fail)throw Error('temporary');return Response.json({queued:true});}})}} as any)});
 const notice={id:'operation',title:'Nova consulta',body:'06/10 14h30',url:'https://calendar.google.com/calendar/event?eid=test'};
 await storage.put('pending',{state:'valid-state',expires:Date.now()+600000});
 await storage.put('push-outbox',{next:Date.now()-1,notices:[notice]});
 await connection.alarm();assert.equal(attempts,1);assert.ok(await storage.get('pending'));
 const outbox=await storage.get<{next:number;notices:unknown[]}>('push-outbox');assert.equal(outbox!.notices.length,1);assert.ok(outbox!.next>Date.now());
 fail=false;await storage.put('push-outbox',{...outbox,next:Date.now()-1});await connection.alarm();assert.equal(await storage.get('push-outbox'),undefined);assert.ok(await storage.get('pending'));
});

test('internal LLM status includes safe last-error metadata without needing Calendar OAuth',async()=>{
 const f=fixture();await f.storage.put('last-llm-model',{model:'actual/free',at:'2026-10-06T15:45:00Z'});
 await f.storage.put('last-llm-error',{code:'provider_request_invalid',http_status:422,parameter:'response_format',response_format:'json_schema'});
 const response=await f.connection.fetch(new Request('https://internal/llm-status'));assert.equal(response.status,200);
 const body=await response.json();assert.equal(body.model,'actual/free');assert.equal(body.last_error.parameter,'response_format');assert.equal(f.calls.length,0);
});


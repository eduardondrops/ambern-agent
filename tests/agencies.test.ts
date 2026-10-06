import {test} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {Script} from 'node:vm';
import {AgencyDirectory,agenciesRoute} from '../src/agencies.ts';
import {agencyEnvironment,durableAgencyEnvironment,selectedAgency,selectionCookie} from '../src/agency-runtime.ts';
import {agencyAsset} from '../src/agency-ui.ts';
import {GoogleCalendarConnection,type CalendarStorage} from '../src/google-calendar.ts';
import {clinicConfig} from '../src/clinic-config.ts';
import {createPlaygroundHandler} from '../src/playground.ts';
import worker,{type Env} from '../src/worker.ts';
class Store implements CalendarStorage {
 data=new Map<string,unknown>();async get<T>(key:string){return structuredClone(this.data.get(key)) as T|undefined;}
 async put<T>(key:string,v:T){this.data.set(key,structuredClone(v));}async delete(k:string){return this.data.delete(k);}async setAlarm(){}
 async list<T>({prefix}:{prefix:string}){return new Map([...this.data].filter(([k])=>k.startsWith(prefix))) as Map<string,T>;}
}
const origin='https://clinic.test',key='t'.repeat(48);
function fixture(){
 const env:Env={AGENT_TEST_TOKEN:key,ENABLE_AGENT_TEST_ENDPOINT:'true',ENABLE_CALENDAR_BOOKING:'true',ENABLE_PLAYGROUND_SECRETARY:'true',SUPABASE_URL:'https://db.test',SUPABASE_SECRET_KEY:'database-private',ORGANIZATION_ID:'primary-org',AGENT_ID:'primary-agent',GOOGLE_CLIENT_ID:'client',GOOGLE_CLIENT_SECRET:'oauth-private',GOOGLE_REDIRECT_URI:origin+'/api/calendar/callback',GOOGLE_CALENDAR_ID:'primary-calendar',LLM_PROVIDER:'openrouter',OPENROUTER_MODEL:'primary-model',OPENROUTER_API_KEY:'primary-private',EVOLUTION_API_KEY:'primary-evo-private',EVOLUTION_INSTANCE:'primary-instance',PLAYGROUND_DEMO_PROFILE:'lorenzo-v2'};
 const storage=new Store(),rpc:any[]=[],google=new Map<string,{storage:Store;connection:GoogleCalendarConnection}>();
 const directory=new AgencyDirectory({storage},env,async(_u,init)=>{rpc.push(JSON.parse(String(init?.body)));return new Response(null,{status:204});});
 (env as any).AMBERN_DIRECTORY={idFromName:(name:string)=>name,get:()=>directory};
 (env as any).GOOGLE_CALENDAR_CONNECTIONS={idFromName:(name:string)=>name,get:(name:string)=>{if(!google.has(name)){const storage=new Store();google.set(name,{storage,connection:new GoogleCalendarConnection({storage},env,async()=>{throw Error('unexpected upstream');})});}return google.get(name)!.connection;}};
 const send=(path:string,b?:any)=>directory.fetch(new Request('https://directory.internal/'+path,{...(b?{method:'POST',body:JSON.stringify(b)}:{})}));
 const create=async(name='Clinic A')=>(await (await send('create',{name,request_id:randomUUID()})).json()).agency;
 return {env,storage,rpc,google,directory,send,create};
}
async function cookie(){const h=createPlaygroundHandler({async begin(){throw Error();},async finish(){},async fail(){},async snapshot(){return {state:'active',memory:{},runs:[]};}},{async complete(){throw Error();}},key);const r=await h(new Request(origin+'/api/playground/session',{method:'POST',headers:{Origin:origin,'Content-Type':'application/json'},body:JSON.stringify({token:key})}));return r.headers.get('Set-Cookie')!.split(';')[0]!;}
test('agency provisioning is retryable, strips secrets and never inherits primary provider, RAG seed or Evolution credentials',async()=>{
 const f=fixture(),id=randomUUID(),b={name:'Clinic A',request_id:id};const a=await (await f.send('create',b)).json();assert.equal(a.agency.status,'draft');await f.send('create',b);assert.equal(f.rpc.length,1);
 assert.notEqual(f.rpc[0].p_org,f.env.ORGANIZATION_ID);assert.notEqual(f.rpc[0].p_agent,f.env.AGENT_ID);
 const env=await agencyEnvironment(id,f.env);assert.equal(env.OPENROUTER_API_KEY,'');assert.equal(env.EVOLUTION_INSTANCE,'');assert.equal(env.PLAYGROUND_DEMO_PROFILE,'');assert.equal(JSON.parse(env.PLAYGROUND_CLINIC_CONFIG!).professionals.length,0);
 assert.doesNotMatch(JSON.stringify(a),/private|settings|organization|agent_id/);assert.equal((await f.send('create',{...b,organization_id:'forged'})).status,400);
 assert.equal((await f.send('create',{...b,name:'Different'})).status,409);
});
test('agency settings are versioned, credentials stay private, and primary configuration is preserved',async()=>{
 const f=fixture(),a=await f.create();const b={id:a.id,revision:a.revision,name:'Clinic A',calendar_id:'calendar-a',provider:'openrouter',model:'clinic/model',api_key:'sk-or-tenant-private'};
 assert.equal((await f.send('settings',b)).status,200);assert.equal((await f.send('settings',b)).status,409);
 const runtime=await agencyEnvironment(a.id,f.env);assert.equal(runtime.OPENROUTER_API_KEY,'sk-or-tenant-private');assert.equal(runtime.PLAYGROUND_LLM_MODEL,'clinic/model');assert.equal(runtime.GOOGLE_CALENDAR_ID,'calendar-a');
 const list=await (await f.send('list')).json();assert.doesNotMatch(JSON.stringify(list),/tenant-private|primary-private/);
 assert.equal((await f.send('settings',{...b,revision:2,calendar_id:'calendar-b'})).status,409);
 const primary=await agencyEnvironment('primary',f.env);assert.equal(primary.OPENROUTER_API_KEY,'primary-private');assert.equal(primary.GOOGLE_CALENDAR_ID,'primary-calendar');assert.equal(primary.PLAYGROUND_DEMO_PROFILE,'lorenzo-v2');
});
test('signed selections reject tampering; DO context is pinned through restart and alarm resolution',async()=>{
 const f=fixture(),a=await f.create(),b=await f.create('Clinic B');
 const raw=selectionCookie(a.id,key).split(';')[0]!;assert.equal(selectedAgency(new Request(origin,{headers:{Cookie:raw}}),key),a.id);assert.equal(selectedAgency(new Request(origin,{headers:{Cookie:raw.replace(a.id,b.id)}}),key),null);
 const env=await agencyEnvironment(a.id,f.env),ns=(env as any).GOOGLE_CALENDAR_CONNECTIONS;const name='google-calendar:'+env.ORGANIZATION_ID;
 assert.equal((await ns.get(ns.idFromName(name)).fetch(new Request('https://calendar.internal/configuration'))).status,200);
 const store=f.google.get(name)!.storage;assert.equal((await durableAgencyEnvironment(store,f.env)).ORGANIZATION_ID,env.ORGANIZATION_ID);
 const other=await agencyEnvironment(b.id,f.env);const wrong=(other as any).GOOGLE_CALENDAR_CONNECTIONS.get(name);assert.equal((await wrong.fetch(new Request('https://calendar.internal/configuration'))).status,409);
 const g=new GoogleCalendarConnection({storage:store},f.env);const config=await (await g.fetch(new Request('https://calendar.internal/configuration'))).json();assert.equal(config.clinic.name,'Clinic A');
});
test('activation checks setup and tenant Google tokens without directory reentrancy deadlock',async()=>{
 const f=fixture(),a=await f.create();assert.equal((await f.send('activate',{id:a.id,revision:a.revision})).status,409);
 await f.send('settings',{id:a.id,revision:1,name:a.name,calendar_id:'calendar-a',provider:'openrouter',model:'clinic/model',api_key:'sk-or-test'});
 const env=await agencyEnvironment(a.id,f.env),name='google-calendar:'+env.ORGANIZATION_ID,stub=(env as any).GOOGLE_CALENDAR_CONNECTIONS.get(name),clinic=clinicConfig(undefined,'calendar-a');clinic.name=a.name;clinic.assistant_name='Ana';
 await stub.fetch(new Request('https://calendar.internal/configuration',{method:'POST',body:JSON.stringify(clinic)}));const store=f.google.get(name)!.storage;
 await store.put('tokens',{calendar:'calendar-a',client:'client',organization:env.ORGANIZATION_ID,access:'test',refresh:'test',expires:Date.now()+3600000,scopes:['https://www.googleapis.com/auth/calendar.events']});
 const r=await Promise.race([f.send('activate',{id:a.id,revision:2}),new Promise<Response>((_r,reject)=>setTimeout(()=>reject(Error('deadlocked activation')),1000))]);assert.equal(r.status,200,await r.clone().text());assert.equal((await r.json()).agency.status,'active');
});
test('public macro APIs require signed admin session and reject private runtime access or cross-origin writes',async()=>{
 const f=fixture();assert.equal((await agenciesRoute(new Request(origin+'/api/agencies/list'),f.env)).status,401);const c=await cookie();
 assert.equal((await agenciesRoute(new Request(origin+'/api/agencies/runtime',{headers:{Cookie:c}}),f.env)).status,404);
 assert.equal((await agenciesRoute(new Request(origin+'/api/agencies/create',{method:'POST',headers:{Cookie:c,Origin:'https://evil.test'}}),f.env)).status,403);
});
test('stale clinic tabs cannot read or mutate another tenant; draft test endpoint cannot bypass activation',async()=>{
 const f=fixture(),a=await f.create(),b=await f.create('Clinic B'),auth=await cookie(),c=auth+'; '+selectionCookie(b.id,key).split(';')[0];
 for(const method of ['GET','POST']){const r=await worker.fetch(new Request(origin+'/api/panel/configuration',{method,headers:{Cookie:c,Origin:origin,'X-Ambern-Agency-ID':a.id,'Content-Type':'application/json'},...(method==='POST'?{body:'{}'}:{})}),f.env);assert.equal(r.status,409);assert.equal((await r.json()).error,'agency_context_changed');}
 const empty=await worker.fetch(new Request(origin+'/api/panel/configuration',{method:'POST',headers:{Cookie:c,Origin:origin},body:'{}'}),f.env);assert.equal(empty.status,409);
 const draft=await worker.fetch(new Request(origin+'/api/agent/test',{method:'POST',headers:{Cookie:c,Authorization:'Bearer '+key,Origin:origin},body:'{}'}),f.env);assert.equal(draft.status,409);assert.equal((await draft.json()).error,'agency_not_active');
});
test('macro UI has a valid standalone script, strict CSP and no embedded credentials',async()=>{
 const html=agencyAsset('/agencias')!,script=await agencyAsset('/agencias.js')!.text();new Script(script);assert.match(html.headers.get('Content-Security-Policy')!,/frame-ancestors 'none'/);assert.doesNotMatch(script,/localStorage|sessionStorage|sk-or-v1/);assert.equal(agencyAsset('/agencias/private'),null);
});
test('central clinic photos require an administrative session and resolve only registered clinic configuration',async()=>{
 const f=fixture(),a=await f.create(),b=await f.create('Clinic B');
 const auth=await cookie(),send=(id:string,c=auth)=>agenciesRoute(new Request(origin+'/api/agencies/photo?id='+id,{headers:{Cookie:c}}),f.env);
 assert.equal((await send(a.id,'')).status,401);assert.equal((await send('forged')).status,400);assert.equal((await send(randomUUID())).status,404);
 const runtime=await agencyEnvironment(a.id,f.env),ns=(runtime as any).GOOGLE_CALENDAR_CONNECTIONS,name='google-calendar:'+runtime.ORGANIZATION_ID;
 await ns.get(ns.idFromName(name)).fetch(new Request('https://calendar.internal/configuration'));
 const photo='data:image/png;base64,'+Buffer.from('89504e470d0a1a0a','hex').toString('base64');
 const store=f.google.get(name)!.storage,config=clinicConfig(runtime.PLAYGROUND_CLINIC_CONFIG,runtime.GOOGLE_CALENDAR_ID!,true);await store.put('clinic-config',JSON.stringify({...config,photo}));
 const response=await send(a.id);assert.equal(response.status,200);assert.equal(response.headers.get('Content-Type'),'image/png');assert.equal(response.headers.get('Cache-Control'),'private, no-store');assert.equal(Buffer.from(await response.arrayBuffer()).toString('hex'),'89504e470d0a1a0a');
 assert.equal((await send(b.id)).status,204);assert.equal((await send('primary')).status,204);
 await store.put('clinic-config',JSON.stringify({...config,photo:'data:image/svg+xml;base64,PHN2Zz4='}));assert.equal((await send(a.id)).status,204);
});

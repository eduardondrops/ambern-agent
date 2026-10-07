import {AppError} from './core.ts';
import {createHmac,timingSafeEqual} from 'node:crypto';
import type {Env} from './worker.ts';
import type {CalendarNamespace,CalendarStorage} from './google-calendar.ts';
export const agencyCookie='__Host-ambern_agency';
export const validAgencyID=(s:unknown):s is string=>typeof s==='string'&&(s==='primary'||/^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(s));
const sign=(s:string,key:string)=>createHmac('sha256',key).update('agency|'+s).digest('base64url');
export function selectedAgency(req:Request,key:string){const value=req.headers.get('cookie')?.split(';').map(s=>s.trim()).find(s=>s.startsWith(agencyCookie+'='))?.slice(agencyCookie.length+1);if(!value)return 'primary';const [id,expires,sig]=value.split('.'),body=id+'.'+expires;if(!validAgencyID(id)||!/^\d+$/.test(expires??'')||Number(expires)<=Date.now()||!sig)return null;const expected=sign(body,key);return sig.length===expected.length&&timingSafeEqual(Buffer.from(sig),Buffer.from(expected))?id:null;}
export function selectionCookie(id:string,key:string){const payload=id+'.'+(Date.now()+8*3600000);return agencyCookie+'='+payload+'.'+sign(payload,key)+'; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=28800';}
export function directory(env:Env){const ns=(env as unknown as {AMBERN_DIRECTORY?:CalendarNamespace}).AMBERN_DIRECTORY;if(!ns)throw new AppError('directory_not_configured',503);return ns.get(ns.idFromName('ambern-directory'));}
function scopedNamespace(ns:CalendarNamespace,id:string,key:string):CalendarNamespace{
 const context=id+'.'+sign(id,key),wrap=(stub:{fetch(r:Request):Promise<Response>})=>({fetch(req:Request){const headers=new Headers(req.headers);headers.set('x-ambern-context',context);return stub.fetch(new Request(req,{headers}));}});
 return {idFromName:name=>ns.idFromName(name),get:value=>wrap(ns.get(value)),...('getByName' in ns?{getByName:(name:string)=>wrap((ns as any).getByName(name))}:{})};
}
export async function agencyEnvironment(id:string,base:Env):Promise<Env>{
 if(!validAgencyID(id))throw new AppError('agency_not_found',404);
 const r=await directory(base).fetch(new Request('https://directory.internal/runtime?id='+encodeURIComponent(id)));if(!r.ok)throw new AppError('agency_not_found',404);const data=await r.json() as {overrides:Env};const env={...base,...data.overrides,AMBERN_AGENCY_ID:id};
 for(const name of ['GOOGLE_CALENDAR_CONNECTIONS','CLINIC_NOTIFICATIONS','WHATSAPP_CONVERSATIONS','CONVERSATION_INBOX']){const ns=(base as any)[name];if(ns)(env as any)[name]=scopedNamespace(ns,id,base.AGENT_TEST_TOKEN!);}return env;
}
// Private DO requests carry a server signature. Alarm turns restore the pinned agency.
export async function durableAgencyEnvironment(storage:CalendarStorage,base:Env,req?:Request):Promise<Env>{
 let id=await storage.get<string>('agency-context');const context=req?.headers.get('x-ambern-context');
 if(context){const [received,sig]=context.split('.');if(!validAgencyID(received)||!base.AGENT_TEST_TOKEN||sig!==sign(received,base.AGENT_TEST_TOKEN))throw new AppError('unauthorized',403);if(id&&id!==received)throw new AppError('agency_context_conflict',409);if(!id){if(received!=='primary'&&(await storage.get('tokens')||await storage.get('clinic-config')))throw new AppError('agency_context_conflict',409);await storage.put('agency-context',received);id=received;}}
 return id?agencyEnvironment(id,base):base;
}

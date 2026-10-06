import {randomUUID} from 'node:crypto';
import {AppError} from './core.ts';
import {playgroundSession} from './playground.ts';
import {SupabaseRepository} from './repository.ts';
import {clinicConfig,validPhoto} from './clinic-config.ts';
import {setupIssues} from './onboarding.ts';
import {directory,selectionCookie,selectedAgency,agencyEnvironment,validAgencyID} from './agency-runtime.ts';
import type {Env} from './worker.ts';
import type {CalendarStorage,CalendarNamespace} from './google-calendar.ts';
type Agency={id:string;name:string;organization:string;agent:string;status:'draft'|'active';calendar_id:string;created_at:string;revision:number;settings:Record<string,string>};
const json=(v:unknown,status=200,headers:Record<string,string>={})=>Response.json(v,{status,headers:{'Cache-Control':'no-store',...headers}});
const publicAgency=(a:Agency)=>{const provider=a.settings.LLM_PROVIDER||'openrouter';return {id:a.id,name:a.name,status:a.status,calendar_id:a.calendar_id,revision:a.revision,created_at:a.created_at,provider,model:provider==='openai'?a.settings.OPENAI_MODEL||'':a.settings.PLAYGROUND_LLM_MODEL||a.settings.OPENROUTER_MODEL||'',key_configured:!!(provider==='openai'?a.settings.OPENAI_API_KEY:a.settings.OPENROUTER_API_KEY),evolution_configured:!!a.settings.EVOLUTION_API_KEY};};
export class AgencyDirectory {
 private tail:Promise<unknown>=Promise.resolve();
 constructor(private ctx:{storage:CalendarStorage},private env:Env,private transport:typeof fetch=(i,o)=>globalThis.fetch(i,o)){}
 fetch(req:Request){if(new URL(req.url).pathname==='/activate')return this.activate(req);const task=this.tail.then(()=>this.handle(req));this.tail=task.catch(()=>undefined);return task;}
 private async activate(req:Request){try{const b=await req.json() as any;if(!b||Object.keys(b).some(k=>!['id','revision'].includes(k))||!validAgencyID(b.id)||!Number.isSafeInteger(b.revision))throw new AppError('invalid_input',400);const a=(await this.agencies()).find(a=>a.id===b.id);if(!a||a.revision!==b.revision)throw new AppError('agency_conflict',409);
  const runtime=await agencyEnvironment(a.id,this.env),ns=(runtime as any).GOOGLE_CALENDAR_CONNECTIONS as CalendarNamespace;if(!ns)throw new AppError('calendar_not_configured',503);const stub=ns.get(ns.idFromName('google-calendar:'+a.organization));const response=await stub.fetch(new Request('https://calendar.internal/configuration'));if(!response.ok)throw new AppError('agency_incomplete',409);const c=(await response.json() as any).clinic;if(setupIssues(c).length)throw new AppError('agency_incomplete',409);clinicConfig(JSON.stringify(c),a.calendar_id);
  const google=await (await stub.fetch(new Request('https://calendar.internal/status'))).json() as any;if(!google.connected||!google.booking_enabled||!(runtime.LLM_PROVIDER==='openai'?runtime.OPENAI_API_KEY:runtime.OPENROUTER_API_KEY))throw new AppError('agency_incomplete',409);
  const mutation=new Request('https://directory.internal/activated',{method:'POST',body:JSON.stringify(b)});const task=this.tail.then(()=>this.handle(mutation));this.tail=task.catch(()=>undefined);return task;
 }catch(e){return json({error:e instanceof AppError?e.code:'directory_failed'},e instanceof AppError?e.status:500);}}
 private primary():Agency{return {id:'primary',name:'Clínica atual',organization:this.env.ORGANIZATION_ID!,agent:this.env.AGENT_ID!,calendar_id:this.env.GOOGLE_CALENDAR_ID||'',status:'active',created_at:'',revision:0,settings:{}};}
 private async agencies(){const stored=await this.ctx.storage.get<Agency[]>('agencies')??[];return [stored.find(a=>a.id==='primary')??this.primary(),...stored.filter(a=>a.id!=='primary')];}
 private repository(){return new SupabaseRepository({url:this.env.SUPABASE_URL!,key:(this.env.SUPABASE_SECRET_KEY??this.env.SUPABASE_SERVICE_ROLE_KEY)!,organization:this.env.ORGANIZATION_ID!,agent:this.env.AGENT_ID!},this.transport);}
 private overrides(a:Agency):Env{
  if(a.id==='primary')return {...a.settings,AMBERN_AGENCY_STATUS:'active'};
  const initial={name:a.name,assistant_name:'Ana',services:[],professionals:[],hours:{weekdays:[],open:480,close:1080},faq:[]};
  return {ORGANIZATION_ID:a.organization,AGENT_ID:a.agent,OPENROUTER_API_KEY:'',OPENAI_API_KEY:'',EVOLUTION_API_KEY:'',EVOLUTION_WEBHOOK_SECRET:'',EVOLUTION_API_URL:'',EVOLUTION_INSTANCE:'',PLAYGROUND_DEMO_PROFILE:'',PLAYGROUND_CLINIC_CONFIG:JSON.stringify(initial),LLM_PROVIDER:'openrouter',OPENROUTER_MODEL:'openrouter/free',PLAYGROUND_LLM_MODEL:'openrouter/free',GOOGLE_CALENDAR_ID:a.calendar_id,GOOGLE_CALENDAR_NAME:a.name,AMBERN_AGENCY_STATUS:a.status,...a.settings};
 }
 private async handle(req:Request){try{
  const path=new URL(req.url).pathname,agencies=await this.agencies();
  if(path==='/list')return json({agencies:agencies.map(a=>{const out=publicAgency(a);return a.id==='primary'?{...out,key_configured:!!((a.settings.LLM_PROVIDER||this.env.LLM_PROVIDER)==='openai'?(a.settings.OPENAI_API_KEY||this.env.OPENAI_API_KEY):(a.settings.OPENROUTER_API_KEY||this.env.OPENROUTER_API_KEY)),provider:a.settings.LLM_PROVIDER||this.env.LLM_PROVIDER||'openrouter',model:(a.settings.LLM_PROVIDER||this.env.LLM_PROVIDER)==='openai'?a.settings.OPENAI_MODEL||this.env.OPENAI_MODEL:a.settings.PLAYGROUND_LLM_MODEL||this.env.PLAYGROUND_LLM_MODEL||this.env.OPENROUTER_MODEL}:out;})});
  if(path==='/runtime'){const a=agencies.find(a=>a.id===new URL(req.url).searchParams.get('id'));if(!a)throw new AppError('agency_not_found',404);return json({overrides:this.overrides(a)});}
  const b=await req.json() as any;if(!b||typeof b!=='object'||Array.isArray(b))throw new AppError('invalid_input',400);
  if(path==='/create'){
   if(Object.keys(b).some(k=>!['name','request_id'].includes(k))||typeof b.name!=='string'||!b.name.trim()||b.name.length>120||!validAgencyID(b.request_id)||b.request_id==='primary')throw new AppError('invalid_input',400);
   const existing=agencies.find(a=>a.id===b.request_id);if(existing){if(existing.name!==b.name.trim())throw new AppError('request_conflict',409);return json({agency:publicAgency(existing)});}
   if(agencies.length>=100)throw new AppError('agency_capacity',409);
   const key='provision:'+b.request_id;let job=await this.ctx.storage.get<Agency>(key);if(job&&job.name!==b.name.trim())throw new AppError('request_conflict',409);job??={id:b.request_id,name:b.name.trim(),organization:randomUUID(),agent:randomUUID(),calendar_id:'',status:'draft',revision:1,settings:{},created_at:new Date().toISOString()};await this.ctx.storage.put(key,job);
   await this.repository().rpc('ambern_provision_agency',{p_org:job.organization,p_agent:job.agent,p_name:job.name,p_slug:'ambern-'+job.id});
   await this.ctx.storage.put('agencies',[...agencies,job]);await this.ctx.storage.delete(key);return json({agency:publicAgency(job)},201);
  }
  const a=agencies.find(a=>a.id===b.id);if(!a)throw new AppError('agency_not_found',404);if(b.revision!==a.revision)throw new AppError('agency_conflict',409);
  if(path==='/settings'){
   if(Object.keys(b).some(k=>!['id','revision','name','calendar_id','provider','model','api_key'].includes(k))||typeof b.name!=='string'||!b.name.trim()||b.name.length>120||typeof b.calendar_id!=='string'||b.calendar_id.length>300||!['openrouter','openai'].includes(b.provider)||typeof b.model!=='string'||!/^[-a-zA-Z0-9_./:]{1,160}$/.test(b.model)||b.api_key!==undefined&&(typeof b.api_key!=='string'||b.api_key.length>500||/\s/.test(b.api_key)))throw new AppError('invalid_input',400);
   if(a.calendar_id&&a.calendar_id!==b.calendar_id)throw new AppError('agency_calendar_locked',409);
   a.name=b.name.trim();a.calendar_id=b.calendar_id.trim();a.settings.LLM_PROVIDER=b.provider;if(b.provider==='openrouter'){if(a.id!=='primary'||b.model!==(a.settings.PLAYGROUND_LLM_MODEL||this.env.PLAYGROUND_LLM_MODEL||this.env.OPENROUTER_MODEL))a.settings.OPENROUTER_MODEL=b.model;a.settings.PLAYGROUND_LLM_MODEL=b.model;}else a.settings.OPENAI_MODEL=b.model;
   if(b.api_key){if(!(b.provider==='openrouter'?b.api_key.startsWith('sk-or-'):b.api_key.startsWith('sk-')))throw new AppError('invalid_input',400);a.settings[b.provider==='openrouter'?'OPENROUTER_API_KEY':'OPENAI_API_KEY']=b.api_key;}if(a.id==='primary')a.settings.GOOGLE_CALENDAR_ID=a.calendar_id;
  }else if(path==='/activated'){if(Object.keys(b).some(k=>!['id','revision'].includes(k)))throw new AppError('invalid_input',400);a.status='active';
  }else throw new AppError('not_found',404);
  a.revision++;await this.ctx.storage.put('agencies',agencies);return json({agency:publicAgency(a)});
 }catch(e){return json({error:e instanceof AppError?e.code:'directory_failed'},e instanceof AppError?e.status:500);}}
}
export async function agenciesRoute(req:Request,env:Env){try{
 const url=new URL(req.url),action=url.pathname.slice('/api/agencies/'.length);if(!env.AGENT_TEST_TOKEN||!playgroundSession(req,env.AGENT_TEST_TOKEN))return json({error:'unauthorized'},401);
 if(req.method!=='GET'&&req.headers.get('origin')!==url.origin)return json({error:'origin_not_allowed'},403);
 if(action==='photo'&&req.method==='GET'){
  const id=url.searchParams.get('id');if(!validAgencyID(id))throw new AppError('invalid_input',400);
  const runtime=await agencyEnvironment(id!,env),ns=(runtime as any).GOOGLE_CALENDAR_CONNECTIONS as CalendarNamespace;
  const c=await (await ns.get(ns.idFromName('google-calendar:'+runtime.ORGANIZATION_ID)).fetch(new Request('https://calendar.internal/configuration'))).json() as any;
  const photo=c.clinic?.photo;if(!validPhoto(photo))return new Response(null,{status:204,headers:{'Cache-Control':'private, no-store'}});
  const [format,content]=photo.split(',');return new Response(new Uint8Array(Buffer.from(content,'base64')),{headers:{'Content-Type':format.slice(5,-7),'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff','Cross-Origin-Resource-Policy':'same-origin'}});
 }
 if(action==='list'&&req.method==='GET'){const r=await directory(env).fetch(new Request('https://directory.internal/list'));const data=await r.json() as any;const primary=data.agencies?.find((a:any)=>a.id==='primary');if(primary?.name==='Clínica atual'){try{const runtime=await agencyEnvironment('primary',env),ns=(runtime as any).GOOGLE_CALENDAR_CONNECTIONS as CalendarNamespace;const c=await (await ns.get(ns.idFromName('google-calendar:'+runtime.ORGANIZATION_ID)).fetch(new Request('https://calendar.internal/configuration'))).json() as any;if(c.clinic?.name)primary.name=c.clinic.name;}catch{}}return json({...data,selected:selectedAgency(req,env.AGENT_TEST_TOKEN)});}
 if(req.method!=='POST'||!['create','settings','select','activate'].includes(action))throw new AppError('not_found',404);
 if(!req.headers.get('content-type')?.includes('application/json'))throw new AppError('unsupported_media_type',415);const text=await req.text();if(text.length>4096)throw new AppError('payload_too_large',413);let b:any;try{b=JSON.parse(text);}catch{throw new AppError('invalid_json',400);}
 if(action==='select'){if(!b||Object.keys(b).some(k=>k!=='id')||!validAgencyID(b.id))throw new AppError('invalid_input',400);await agencyEnvironment(b.id,env);return json({selected:b.id},200,{'Set-Cookie':selectionCookie(b.id,env.AGENT_TEST_TOKEN)});}
 return directory(env).fetch(new Request('https://directory.internal/'+action,{method:'POST',body:JSON.stringify(b)}));
 }catch(e){return json({error:e instanceof AppError?e.code:'directory_failed'},e instanceof AppError?e.status:500);}}

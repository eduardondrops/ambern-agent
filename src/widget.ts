import {createHmac} from 'node:crypto';
import {AppError} from './core.ts';
import {agencyEnvironment,directory} from './agency-runtime.ts';
import {enqueueWebMessage} from './inbox.ts';
import {playgroundSession} from './playground.ts';
import {SupabaseRepository} from './repository.ts';
import {validPhoto} from './clinic-config.ts';
import type {PlaygroundSnapshot} from './playground.ts';
import type {Env} from './worker.ts';
import type {CalendarNamespace} from './google-calendar.ts';
import {widgetAsset,widgetFrame,widgetDemo} from './widget-ui.ts';
import {issueVisitor,readVisitor,visitorContact,websiteOrigin,widgetUUID,type WidgetConfig} from './widget-config.ts';
const json=(value:unknown,status=200)=>Response.json(value,{status,headers:{'Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer'}});
async function body(req:Request){
 if(!req.headers.get('content-type')?.includes('application/json'))throw new AppError('unsupported_media_type',415);
 const reader=req.body?.getReader(),chunks:Uint8Array[]=[];let size=0;if(reader)for(;;){const {done,value}=await reader.read();if(done)break;size+=value.length;if(size>4096){await reader.cancel();throw new AppError('payload_too_large',413);}chunks.push(value);}
 try{const b=JSON.parse(Buffer.concat(chunks).toString());if(!b||typeof b!=='object'||Array.isArray(b))throw Error();return b as Record<string,unknown>;}catch{throw new AppError('invalid_json',400);}
}
async function checked(r:Response){const d=await r.json() as any;if(!r.ok)throw new AppError(d.error||'widget_failed',r.status);return d;}
async function resolve(id:string,env:Env){if(!widgetUUID.test(id))throw new AppError('widget_not_found',404);return await checked(await directory(env).fetch(new Request('https://directory.internal/widget-resolve?id='+id))) as {agency:string;widget:WidgetConfig};}
async function quota(req:Request,env:Env,widget:WidgetConfig,kind:'session'|'send'|'read'){
 const ip=createHmac('sha256',env.AGENT_TEST_TOKEN!).update('website-quota|'+Math.floor(Date.now()/86400000)+'|'+(req.headers.get('cf-connecting-ip')||'unknown')).digest('hex');
 await checked(await directory(env).fetch(new Request('https://directory.internal/widget-quota',{method:'POST',body:JSON.stringify({widget:widget.id,ip,kind})})));
}
function repository(env:Env){const repo=new SupabaseRepository({url:env.SUPABASE_URL!,key:(env.SUPABASE_SECRET_KEY??env.SUPABASE_SERVICE_ROLE_KEY)!,organization:env.ORGANIZATION_ID!,agent:env.AGENT_ID!});repo.playgroundSecretary=true;return repo;}
async function identity(env:Env){
 const ns=(env as unknown as {GOOGLE_CALENDAR_CONNECTIONS:CalendarNamespace}).GOOGLE_CALENDAR_CONNECTIONS;
 if(!ns)throw new AppError('widget_not_configured',503);
 const d=await checked(await ns.get(ns.idFromName('google-calendar:'+env.ORGANIZATION_ID)).fetch(new Request('https://calendar.internal/configuration'))),c=d.clinic;
 return {name:String(c.name),assistant:String(c.assistant_name||'Ana'),photo:validPhoto(c.photo)?c.photo:''};
}
// Public history contains the visitor's messages and human replies, never internal notes or diagnostics.
export function visitorSnapshot(s:PlaygroundSnapshot){return {state:s.state,runs:s.runs.map(r=>({id:r.id,input:r.input,reply:r.reply,status:r.status,error_code:r.error_code,created_at:r.created_at})),inbox:(s.inbox||[]).map(r=>({id:r.id,text:r.text,status:r.status,batch_id:r.batch_id,error_code:r.error_code,transcript:r.transcript,created_at:r.created_at,attachment:r.attachment?{kind:r.attachment.kind,name:r.attachment.name,mime:r.attachment.mime,size:r.attachment.size}:null})),actions:(s.actions||[]).filter(a=>['note','reminder'].includes(a.action)).map(a=>({id:a.id,action:a.action,content:a.content,created_at:a.created_at}))};}
export async function widgetAdminRoute(req:Request,env:Env):Promise<Response>{try{
 const url=new URL(req.url);if(!env.AGENT_TEST_TOKEN||!playgroundSession(req,env.AGENT_TEST_TOKEN))throw new AppError('unauthorized',401);
 if(req.method!=='GET'&&req.headers.get('origin')!==url.origin)throw new AppError('origin_not_allowed',403);
 const agency=env.AMBERN_AGENCY_ID||'primary';
 const data=req.method==='GET'?await checked(await directory(env).fetch(new Request('https://directory.internal/widget-config?agency='+agency))):req.method==='POST'?await checked(await directory(env).fetch(new Request('https://directory.internal/widget-config',{method:'POST',body:JSON.stringify({...await body(req),id:agency})}))):null;
 if(!data)throw new AppError('method_not_allowed',405);
 return json({...data,snippet:'<script src="'+url.origin+'/widget/embed.js" data-widget="'+data.widget.id+'" data-color="'+data.widget.color+'" data-position="'+data.widget.position+'" defer></script>',preview_url:url.origin+'/widget/demo?id='+data.widget.id});
 }catch(e){return json({error:e instanceof AppError?e.code:'widget_failed'},e instanceof AppError?e.status:503);}}
export async function widgetRoute(req:Request,base:Env):Promise<Response>{try{
 const url=new URL(req.url),asset=req.method==='GET'?widgetAsset(url.pathname):null;if(asset)return asset;
 if(url.pathname==='/widget/demo'&&req.method==='GET'){
  const {widget}=await resolve(url.searchParams.get('id')||'',base);if(!widget.enabled||!widget.origins.includes(url.origin))throw new AppError('widget_preview_domain_required',403);return widgetDemo(widget.id);
 }
 const frame=url.pathname.match(/^\/widget\/([a-f0-9-]{36})$/i),api=url.pathname.match(/^\/api\/widget\/([a-f0-9-]{36})\/(session|history|inbox|attachments\/([a-f0-9-]{36}))$/i);
 if(!frame&&!api)throw new AppError('not_found',404);
 const {agency,widget}=await resolve((frame?.[1]||api?.[1])!,base);
 if(!widget.enabled)throw new AppError('widget_disabled',403);
 if(frame&&req.method==='GET'){
  const parent=websiteOrigin(url.searchParams.get('site'));if(!widget.origins.includes(parent))throw new AppError('origin_not_allowed',403);return widgetFrame(widget);
 }
 if(!api)throw new AppError('method_not_allowed',405);
 const env=await agencyEnvironment(agency,base),key=base.AGENT_TEST_TOKEN||'';
 if(env.ENABLE_PLAYGROUND_SECRETARY!=='true'||env.ENABLE_CALENDAR_BOOKING!=='true')throw new AppError('widget_not_configured',503);
 // Requests stay inside the iframe; no cross-origin credential or administrative cookie is accepted.
 const origin=req.headers.get('origin');if(origin&&origin!==url.origin||req.method!=='GET'&&origin!==url.origin)throw new AppError('origin_not_allowed',403);
 if(api[2]==='session'&&req.method==='POST'){
  const b=await body(req);if(Object.keys(b).some(k=>!['parent_origin','resume'].includes(k)))throw new AppError('unknown_field',400);
  const parent=websiteOrigin(b.parent_origin);if(!widget.origins.includes(parent))throw new AppError('origin_not_allowed',403);
  const previous=readVisitor(b.resume,widget,key);if(previous&&previous.origin!==parent)throw new AppError('unauthorized',401);
  await quota(req,base,widget,previous?'read':'session');
  const issued=previous?{token:b.resume as string,session:previous}:issueVisitor(widget,parent,key);
  return json({token:issued.token,conversation_id:issued.session.conversation,expires_at:issued.session.exp,identity:await identity(env),color:widget.color,position:widget.position,resumed:!!previous});
 }
 const session=readVisitor(req.headers.get('authorization')?.replace(/^Bearer /,''),widget,key);if(!session)throw new AppError('unauthorized',401);
 const contact=visitorContact(session),repo=repository(env);
 if(api[2]==='inbox'&&req.method==='POST'){
  await quota(req,base,widget,'send');return await enqueueWebMessage(req,env,conversation=>{if(conversation!==session.conversation)throw new AppError('unauthorized',401);return contact;},{id:widget.id,revision:widget.revision});
 }
 if(api[2]==='history'&&req.method==='GET'){await quota(req,base,widget,'read');return json(visitorSnapshot(await repo.snapshot(contact)));}
 if(api[3]&&req.method==='GET'){
  await quota(req,base,widget,'read');const row=await repo.attachment(api[3]);
  if(!row?.attachment?.path||row.conversation_id!==await repo.conversationID(contact))throw new AppError('attachment_not_found',404);
  const a=row.attachment,r=await repo.storageRequest(a.path);
  return new Response(r.body,{headers:{'Content-Type':a.mime,'Content-Disposition':(a.kind==='audio'?'inline':'attachment')+'; filename="anexo"','Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Content-Security-Policy':"default-src 'none'; sandbox"}});
 }
 throw new AppError('method_not_allowed',405);
 }catch(e){return json({error:e instanceof AppError?e.code:'widget_failed'},e instanceof AppError?e.status:503);}}

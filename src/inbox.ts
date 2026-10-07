import {createHash,randomUUID} from 'node:crypto';
import {AppError,respond,type Input} from './core.ts';
import {playgroundSession} from './playground.ts';
import {attachmentInfo,analyzeMedia,attachmentHandoff,mediaLimit,type Attachment,type MediaResult} from './media.ts';
import {configuredServices,type Env} from './worker.ts';
import {durableAgencyEnvironment} from './agency-runtime.ts';
import type {CalendarNamespace,CalendarStorage} from './google-calendar.ts';
import {SupabaseRepository} from './repository.ts';
import {orderInboxMessages} from './inbox-order.ts';
import {webContact} from './widget-config.ts';
import {assertWebsiteActive,type WebsiteGuard} from './widget-access.ts';

type Row={id:string;text:string;attachment:Attachment|null;transcript?:string;classification?:MediaResult['classification'];error_code?:string;status:string};
type Pending={contact:string;first:number;last:number};
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const requestUUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[47][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const json=(value:unknown,status=200)=>Response.json(value,{status,headers:{'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});
export const inboxName=(env:Env,contact:string)=>JSON.stringify([env.ORGANIZATION_ID,env.AGENT_ID,contact]);
export function batchDeadline(first:number,last:number){return Math.min(last+5000,first+20000);}
export function groupedText(rows:{text:string;transcript?:string}[]){return rows.map(r=>[r.text,r.transcript].filter(Boolean).join('\n')).filter(Boolean).join('\n');}
function repository(env:Env){return new SupabaseRepository({url:env.SUPABASE_URL!,key:(env.SUPABASE_SECRET_KEY??env.SUPABASE_SERVICE_ROLE_KEY)!,organization:env.ORGANIZATION_ID!,agent:env.AGENT_ID!});}

export async function inboxRoute(req:Request,env:Env):Promise<Response>{
 try{
  const url=new URL(req.url),sid=env.AGENT_TEST_TOKEN&&playgroundSession(req,env.AGENT_TEST_TOKEN);
  if(!sid)return json({error:'unauthorized'},401);
  if(req.method!=='GET'&&req.headers.get('origin')!==url.origin)return json({error:'origin_not_allowed'},403);
  if(env.AMBERN_AGENCY_STATUS==='draft')return json({error:'agency_not_active'},409);
  const file=url.pathname.match(/^\/api\/(playground|panel)\/attachments\/([a-f0-9-]{36})$/i);
  if(file&&req.method==='GET'){
   const repo=repository(env),row=await repo.attachment(file[2]!);
   if(!row?.attachment?.path)return json({error:'attachment_not_found'},404);
   if(file[1]==='playground'){
    const conversation=url.searchParams.get('conversation_id');if(!conversation||!uuid.test(conversation))throw new AppError('invalid_conversation',400);
    if(await repo.conversationID('web-'+sid+'-'+conversation)!==row.conversation_id)return json({error:'attachment_not_found'},404);
   }
   const a=row.attachment as Attachment,r=await repo.storageRequest(a.path!);
   return new Response(r.body,{headers:{'Content-Type':a.mime,'Content-Disposition':(a.kind==='audio'?'inline':'attachment')+'; filename="anexo"','Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Content-Security-Policy':"default-src 'none'; sandbox"}});
  }
  if(url.pathname!=='/api/playground/inbox'||req.method!=='POST')return json({error:'not_found'},404);
  return await enqueueWebMessage(req,env,conversation=>'web-'+sid+'-'+conversation);
 }catch(e){return json({error:e instanceof AppError?e.code:'inbox_failed'},e instanceof AppError?e.status:503);}
}
// Authentication supplies this resolver; clients never supply a contact or tenant.
export async function enqueueWebMessage(req:Request,env:Env,contactFor:(conversation:string)=>string,website?:WebsiteGuard):Promise<Response>{
  if(!req.headers.get('content-type')?.toLowerCase().startsWith('multipart/form-data;'))throw new AppError('unsupported_media_type',415);
  const limit=mediaLimit+32768,reader=req.body?.getReader(),chunks:Uint8Array[]=[];let size=0;
  if(reader)for(;;){const {done,value}=await reader.read();if(done)break;size+=value.length;if(size>limit){await reader.cancel();throw new AppError('attachment_too_large',413);}chunks.push(value);}
  const parsed=new Request(req.url,{method:'POST',headers:req.headers,body:Buffer.concat(chunks)}),form=await parsed.formData();
  if([...form.keys()].some(k=>!['conversation_id','request_id','message','file'].includes(k)))throw new AppError('unknown_field',400);
  const conversation=form.get('conversation_id'),request=form.get('request_id');
  if(typeof conversation!=='string'||!uuid.test(conversation)||typeof request!=='string'||!requestUUID.test(request))throw new AppError('invalid_conversation',400);
  const contact=contactFor(conversation),ns=(env as unknown as {CONVERSATION_INBOX?:CalendarNamespace}).CONVERSATION_INBOX;
  if(!ns)throw new AppError('inbox_not_configured',503);
  form.delete('conversation_id');form.set('contact',contact);
  return ns.get(ns.idFromName(inboxName(env,contact))).fetch(new Request('https://inbox.internal/enqueue',{method:'POST',body:form,...(website?{headers:{'x-ambern-website':JSON.stringify(website)}}:{})}));
}

/** One durable timer per conversation. Receiving stays independent from generation. */
export class ConversationInbox {
 private enqueueTail:Promise<unknown>=Promise.resolve();
 private processing=false;
 private erased=false;
 private env:Env;
 constructor(private ctx:{storage:CalendarStorage},private baseEnv:Env){this.env=baseEnv;}
 async fetch(req:Request):Promise<Response>{
  try{
   this.env=await durableAgencyEnvironment(this.ctx.storage,this.baseEnv,req);
   if(new URL(req.url).pathname==='/purge'){
    this.erased=true;await this.ctx.storage.put('inbox-erased',true);
    for(const key of (await this.ctx.storage.list?.({prefix:'inbox:'})??new Map()).keys())await this.ctx.storage.delete(key);
    return json({erased:true});
   }
   const task=this.enqueueTail.then(()=>this.enqueue(req));this.enqueueTail=task.catch(()=>undefined);return await task;
  }catch(e){return json({error:e instanceof AppError?e.code:'inbox_failed'},e instanceof AppError?e.status:503);}
 }
 private async enqueue(req:Request){
  if(this.erased||await this.ctx.storage.get('inbox-erased'))throw new AppError('conversation_deleted',409);
  const form=await req.formData(),contact=form.get('contact'),id=form.get('request_id'),text=form.get('message')??'',file=form.get('file');
  if(typeof contact!=='string'||!webContact(contact)||typeof id!=='string'||!requestUUID.test(id)||typeof text!=='string'||text.length>4000||(!text.trim()&&!file))throw new AppError('invalid_input',400);
  const pinned=await this.ctx.storage.get<string>('inbox:contact');if(pinned&&pinned!==contact)throw new AppError('request_conflict',409);
  if(contact.startsWith('site-')){let guard:WebsiteGuard;try{guard=JSON.parse(req.headers.get('x-ambern-website')||'');}catch{throw new AppError('unauthorized',403);}if(typeof guard.id!=='string'||!Number.isInteger(guard.revision))throw new AppError('unauthorized',403);await assertWebsiteActive(this.env,guard);const old=await this.ctx.storage.get<WebsiteGuard>('inbox:website');if(old&&(old.id!==guard.id||old.revision!==guard.revision))throw new AppError('widget_session_revoked',403);await this.ctx.storage.put('inbox:website',guard);}
  await this.ctx.storage.put('inbox:contact',contact);
  const minute=Math.floor(Date.now()/60000),quota=await this.ctx.storage.get<{minute:number;count:number}>('inbox:quota');
  if(quota?.minute===minute&&quota.count>=40)throw new AppError('rate_limited',429);
  let attachment:Attachment|null=null,bytes:Uint8Array|undefined;
  if(file){if(typeof file==='string')throw new AppError('invalid_attachment',400);bytes=new Uint8Array(await file.arrayBuffer());attachment=attachmentInfo(bytes,file.name,file.type);attachment.path=this.env.ORGANIZATION_ID+'/'+this.env.AGENT_ID+'/'+createHash('sha256').update(contact).digest('hex')+'/'+id;}
  const fingerprint=createHash('sha256').update(JSON.stringify([text.trim(),attachment])).digest('hex'),repo=repository(this.env);
  const accepted=await repo.inboxAccept(contact,id,text.trim(),attachment,fingerprint);
  // Upsert is safe after the transaction verifies the original immutable fingerprint.
  let warning:string|undefined;
  if(attachment&&bytes)try{await repo.storageRequest(attachment.path!,{method:'POST',headers:{'Content-Type':attachment.mime,'x-upsert':'true'},body:bytes as BodyInit});}catch{warning='attachment_storage_failed';await repo.patchInbox(id,{error_code:'media_unreadable'});}
  if(attachment)await repo.patchInbox(id,{upload_complete:true});
  await this.ctx.storage.put('inbox:quota',{minute,count:quota?.minute===minute?quota.count+1:1});
  const old=await this.ctx.storage.get<Pending>('inbox:pending'),now=Date.now();
  if(!accepted.replay||!old){const pending={contact,first:old?.first??now,last:now};await this.ctx.storage.put('inbox:pending',pending);await this.ctx.storage.setAlarm(batchDeadline(pending.first,pending.last));}
  return json({accepted:true,request_id:id,replay:accepted.replay,grouping_seconds:5,...(warning?{warning}:{})},202);
 }
 async alarm(){
  if(this.processing)return;
  this.processing=true;
  try{
   this.env=await durableAgencyEnvironment(this.ctx.storage,this.baseEnv);
   if(this.erased||await this.ctx.storage.get('inbox-erased'))return;
   await this.enqueueTail;
   const pending=await this.ctx.storage.get<Pending>('inbox:pending');if(!pending)return;
   const active=await this.ctx.storage.get<{id:string;revision?:number}>('inbox:active');
   if(!active&&batchDeadline(pending.first,pending.last)>Date.now()){await this.ctx.storage.setAlarm(batchDeadline(pending.first,pending.last));return;}
   const batch=active??{id:randomUUID()};await this.ctx.storage.put('inbox:active',batch);
   const {repo,provider}=configuredServices(this.env,true),taken=await repo.inboxTake(pending.contact,batch.id) as {revision:number;ai_enabled:boolean;rows:Row[]};
   if(!taken.rows.length){await this.ctx.storage.delete('inbox:active');await this.ctx.storage.delete('inbox:pending');return;}
   batch.revision??=taken.revision;await this.ctx.storage.put('inbox:active',batch);repo.inboxRevision=batch.revision;
   let run:string|undefined,code:string|undefined,handoff:MediaResult|undefined;
   try{
    if(pending.contact.startsWith('site-')){const guard=await this.ctx.storage.get<WebsiteGuard>('inbox:website');if(!guard)throw new AppError('widget_session_revoked',403);repo.inboxWebsite=guard;const check=()=>assertWebsiteActive(this.env,guard),begin=repo.begin.bind(repo),finish=repo.finish.bind(repo);repo.begin=async input=>{await check();return begin(input);};repo.finish=async(...args)=>{await check();return finish(...args);};await check();}
    if(!taken.ai_enabled){for(const row of taken.rows)await repo.patchInbox(row.id,{status:'done'});await this.ctx.storage.delete('inbox:active');return;}
    for(const row of taken.rows){
     if(!row.attachment)continue;
     let media:MediaResult={transcript:row.transcript,classification:row.classification,error:row.error_code};
     if(!media.transcript&&!media.classification&&!media.error){
      try{const r=await repo.storageRequest(row.attachment.path!),bytes=new Uint8Array(await r.arrayBuffer());if(bytes.length!==row.attachment.size||createHash('sha256').update(bytes).digest('hex')!==row.attachment.sha256)throw Error();media=await analyzeMedia(row.attachment,bytes,this.env);}catch{media={classification:'unknown',error:'media_unreadable'};}
      await repo.patchInbox(row.id,{transcript:media.transcript??null,classification:media.classification??null,error_code:media.error??null});
     }
     row.transcript=media.transcript;row.classification=media.classification;row.error_code=media.error;
     if(row.attachment.kind!=='audio'||media.error)handoff=media;
    }
    if(this.erased||await this.ctx.storage.get('inbox-erased'))return;
    const text=groupedText(orderInboxMessages(taken.rows));if(text.length>4000)handoff={classification:'unknown',error:'batch_too_long'};
    const input:Input={request_id:batch.id,contact:pending.contact,message:handoff?'Anexo recebido para conferência humana.':text};
    if(handoff){const start=await repo.begin(input);run=start.run_id;if(start.status!=='completed')await repo.finish(run,attachmentHandoff(handoff),'handoff','attachment-policy-v1',{},start.memory);}
    else {const result=await respond(input,repo,provider);run=result.run_id;}
   }catch(e){code=e instanceof AppError?e.code:'inbox_failed';run=e instanceof AppError?e.run_id:run;
    if(run)await repo.fail(run,code).catch(()=>undefined);
    if(code==='inbox_superseded'){
     for(const row of taken.rows)await repo.patchInbox(row.id,{status:'queued',batch_id:null,batch_revision:null,run_id:null,error_code:row.error_code??null});
     await this.ctx.storage.delete('inbox:active');const now=Date.now();await this.ctx.storage.put('inbox:pending',{contact:pending.contact,first:now,last:now});await this.ctx.storage.setAlarm(now+5000);return;
    }
   }
   for(const row of taken.rows)await repo.patchInbox(row.id,{status:code?'failed':'done',run_id:run??null,...(code?{error_code:code}:{})});
   await this.ctx.storage.delete('inbox:active');
  }finally{
   this.processing=false;
   if(!this.erased&&!await this.ctx.storage.get('inbox-erased')){
    const contact=await this.ctx.storage.get<string>('inbox:contact');if(contact){const repo=repository(this.env),id=await repo.conversationID(contact);const queued=id?(await repo.inboxRows(id)).some(r=>r.status==='queued'||r.status==='processing'):false;if(queued){const p=await this.ctx.storage.get<Pending>('inbox:pending');await this.ctx.storage.setAlarm(Math.max(Date.now()+1000,p?batchDeadline(p.first,p.last):Date.now()+5000));}else await this.ctx.storage.delete('inbox:pending');}
   }
  }
 }
}

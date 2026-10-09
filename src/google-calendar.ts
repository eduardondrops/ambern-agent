import {inboxName} from './inbox.ts';
import {webContact} from './widget-config.ts';
import {assertWebsiteActive} from './widget-access.ts';
import {lorenzoDemoConfig,lorenzoProfileVersion} from './lorenzo-demo.ts';
import {storageEntries} from './storage-entries.ts';
import {ConversationPrivacy} from './privacy.ts';
import {knowledgeFacts} from './knowledge.ts';
import {OperationsService,type OperationalAppointment} from './operations.ts';
import {affirmative} from './dialogue.ts';
import type {Patient} from './secretary.ts';
import {notificationNamespace,notificationStub,type PushNotice} from './notifications.ts';
import {clinicConfig} from './clinic-config.ts';
import {ClinicSetup} from './onboarding.ts';
import {durableAgencyEnvironment} from './agency-runtime.ts';
import {ChatProvider} from './provider.ts';
import {playgroundProviderConfig} from './provider-routing.ts';
import {trackedProvider} from './provider-observability.ts';
import {ConversationalSecretary} from './conversation.ts';
import {SupabaseRepository} from './repository.ts';
import {randomBytes,timingSafeEqual} from 'node:crypto';
import {AppError,parseInput,type Message} from './core.ts';
import {readMemory} from './memory.ts';
import {BookingEngine,type Appointment} from './booking.ts';
import {createHash} from 'node:crypto';
import {playgroundSession} from './playground.ts';
export type CalendarEnv=Record<string,string|undefined>;
export interface CalendarStorage {get<T>(key:string):Promise<T|undefined>;put<T>(key:string,value:T):Promise<void>;delete(key:string):Promise<boolean>;setAlarm(time:number):Promise<void>;list?<T>(options:{prefix:string;limit?:number;startAfter?:string}):Promise<Map<string,T>>}
export interface CalendarNamespace {idFromName(name:string):unknown;get(id:unknown):{fetch(request:Request):Promise<Response>}}
const scopes=['https://www.googleapis.com/auth/calendar.freebusy','https://www.googleapis.com/auth/calendar.events'];
const oauthCookie='__Host-ambern_google_oauth';
const json=(data:unknown,status=200,headers:Record<string,string>={})=>Response.json(data,{status,headers:{'Cache-Control':'no-store','Referrer-Policy':'no-referrer','Content-Type':'application/json; charset=utf-8',...headers}});
const equal=(a:string,b:string)=>{const x=Buffer.from(a),y=Buffer.from(b);return x.length===y.length&&timingSafeEqual(x,y);};
const cookie=(value:string,age=600)=>oauthCookie+'='+value+'; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age='+age;
const required=['GOOGLE_CLIENT_ID','GOOGLE_CLIENT_SECRET','GOOGLE_REDIRECT_URI','GOOGLE_CALENDAR_ID','ORGANIZATION_ID'] as const;
type StoredToken={refresh:string;access:string;expires:number;calendar:string;client:string;organization:string;scopes?:string[]};
type Pending={state:string;expires:number};
export class GoogleCalendarConnection {
 private activeClinic:ReturnType<typeof clinicConfig>|undefined;
 private tail:Promise<unknown>=Promise.resolve();
 private readonly baseEnv:CalendarEnv;
 constructor(private ctx:{storage:CalendarStorage},private env:CalendarEnv,private transport:typeof fetch=(input,init)=>globalThis.fetch(input,init)){this.baseEnv=env;}
 private repository(){return new SupabaseRepository({url:this.env.SUPABASE_URL!,key:(this.env.SUPABASE_SECRET_KEY??this.env.SUPABASE_SERVICE_ROLE_KEY)!,organization:this.env.ORGANIZATION_ID!,agent:this.env.AGENT_ID!},this.transport);}
 private async clinic(){
  // Explicit deployment preset: apply once, preserving the connected calendar and all bookings.
  if(this.env.PLAYGROUND_DEMO_PROFILE===lorenzoProfileVersion&&await this.ctx.storage.get<string>('clinic-demo-profile')!==lorenzoProfileVersion){
   const preset=lorenzoDemoConfig(this.env.GOOGLE_CALENDAR_ID!);
   const previous=await this.ctx.storage.get<string>('clinic-demo-profile');
   const current=previous==='lorenzo-v1'?clinicConfig(await this.ctx.storage.get<string>('clinic-config'),this.env.GOOGLE_CALENDAR_ID!):undefined;
   const configured=clinicConfig(JSON.stringify(current?{...current,system_prompt:preset.system_prompt}:preset),this.env.GOOGLE_CALENDAR_ID!);
   await this.ctx.storage.put('clinic-config',JSON.stringify(configured));await this.ctx.storage.put('clinic-demo-profile',lorenzoProfileVersion);
  }
  return clinicConfig(await this.ctx.storage.get<string>('clinic-config')??this.env.PLAYGROUND_CLINIC_CONFIG,this.env.GOOGLE_CALENDAR_ID!,this.env.AMBERN_AGENCY_STATUS==='draft');
 }
 private operations(){return new OperationsService(this.ctx.storage,{
  verify:a=>this.getAppointment(a.id,a.owner,a.professional,a.calendar_id),
  mirror:e=>this.repository().rpc('operational_record',{p_org:this.env.ORGANIZATION_ID,p_agent:this.env.AGENT_ID,p_event:e}),
  deliver:async(a,text,id)=>{
   if(a.channel!=='playground')throw new AppError('reminder_channel_not_active',503);
   const hex=id.slice(0,32),request=hex.slice(0,8)+'-'+hex.slice(8,12)+'-4'+hex.slice(13,16)+'-a'+hex.slice(17,20)+'-'+hex.slice(20);
   return this.repository().rpc('operations_message',{p_org:this.env.ORGANIZATION_ID,p_agent:this.env.AGENT_ID,p_contact:a.contact,p_request:request,p_content:text});
  }
 },Date.now,this.activeClinic?.reception?.reminders_24h??true);}
 private async applyClinic(next:ReturnType<typeof clinicConfig>){
  await this.backfill();
  const pending=await this.ctx.storage.list?.<{target?:Appointment}>({prefix:'booking-operation:'});
  if([...pending??[]].some(([,p])=>p.target?.professional&&!next.professionals.some(n=>n.id===p.target!.professional&&n.calendar_id===this.activeClinic?.professionals.find(x=>x.id===n.id)?.calendar_id)))throw new AppError('configuration_has_pending_operations',409);
  const future=(await this.operations().snapshot()).appointments.filter(a=>a.status==='booked'&&Date.parse(a.end)>Date.now());
  if(future.some(a=>!next.professionals.some(p=>p.id===a.professional&&p.calendar_id===a.calendar_id)))throw new AppError('configuration_has_future_appointments',409);
  await this.ctx.storage.put('clinic-config',JSON.stringify(next));this.activeClinic=next;
 }
 private scope(){return JSON.stringify([this.env.ORGANIZATION_ID,this.env.AGENT_ID,this.env.GOOGLE_CALENDAR_ID]);}
 private async notify(kind:string,value:Appointment,calendar?:string){
  if(!notificationNamespace(this.env)||kind==='reason')return;
  const time=new Date(value.start).toLocaleString('pt-BR',{timeZone:'America/Sao_Paulo',dateStyle:'short',timeStyle:'short'}),eid=Buffer.from(value.id+' '+(calendar||this.calendarFor(value.professional))).toString('base64url');
  const title=kind==='create'?'Nova consulta confirmada':kind==='move'?'Consulta remarcada':'Consulta cancelada';
  const notice:PushNotice={id:value.operation,appointment_id:value.id,title:'Ambern · '+title,body:time+' (São Paulo). Toque para consultar.',url:kind==='cancel'?(this.env.AMBERN_AGENCY_ID?'/agencias?abrir='+this.env.AMBERN_AGENCY_ID+'&aba=agenda':'/painel#agenda'):'https://calendar.google.com/calendar/event?eid='+eid};
  const outbox=await this.ctx.storage.get<{next:number;notices:PushNotice[]}>('push-outbox')??{next:Date.now(),notices:[]};
  if(!outbox.notices.some(n=>n.id===notice.id))outbox.notices.push(notice);await this.ctx.storage.put('push-outbox',outbox);
 }
 private privacy(){return new ConversationPrivacy(this.ctx.storage,this.repository(),this.env.ORGANIZATION_ID!,this.env.AGENT_ID!,this.scope(),{
  snapshot:()=>this.operations().snapshot(),
  remove:async a=>{const actual=await this.getAppointment(a.id,a.owner,a.professional,a.calendar_id||undefined);if(actual)await this.eventRequest('/'+encodeURIComponent(a.id)+'?sendUpdates=none','DELETE',undefined,actual.etag,a.calendar_id||this.calendarFor(a.professional));},
  eraseOperations:(contact,ids,operations)=>this.operations().erase(contact,ids,operations),
  notifications:async(ids,operations)=>{
   const outbox=await this.ctx.storage.get<{next:number;notices:PushNotice[]}>('push-outbox');if(outbox){outbox.notices=outbox.notices.filter(n=>!ids.includes(n.appointment_id||'')&&!operations.includes(n.id));if(outbox.notices.length)await this.ctx.storage.put('push-outbox',outbox);else await this.ctx.storage.delete('push-outbox');}
   const ns=notificationNamespace(this.env);if(ns){const r=await notificationStub(this.env,ns).fetch(new Request('https://notifications.internal/purge',{method:'POST',body:JSON.stringify({appointment_ids:ids,operation_ids:operations})}));if(!r.ok)throw new AppError('deletion_incomplete',503);}
  },
  delivery:async contact=>{if(webContact(contact)){const ns=(this.env as any).CONVERSATION_INBOX;if(ns){const r=await ns.get(ns.idFromName(inboxName(this.env,contact))).fetch(new Request('https://inbox.internal/purge',{method:'POST'}));if(!r.ok)throw new AppError('deletion_incomplete',503);}await this.repository().purgeAttachments(contact);await this.repository().purgeProfilePhoto(contact);return;}const ns=(this.env as unknown as {WHATSAPP_CONVERSATIONS?:{getByName(name:string):{fetch(req:Request):Promise<Response>}}}).WHATSAPP_CONVERSATIONS;if(!ns)throw new AppError('deletion_incomplete',503);const r=await ns.getByName(JSON.stringify([this.env.ORGANIZATION_ID,this.env.EVOLUTION_INSTANCE,contact])).fetch(new Request('https://conversation/purge',{method:'POST'}));if(!r.ok)throw new AppError('deletion_incomplete',503);await this.repository().purgeProfilePhoto(contact);}
 });}
 private async appointmentAction(body:{id:string;action:'confirm'|'cancel';request_id:string;updated:number}){
  const operations=this.operations(),a=(await operations.snapshot()).appointments.find(a=>a.id===body.id);
  if(!a)throw new AppError('appointment_not_available',404);
  const key='operator-operation:'+body.request_id,old=await this.ctx.storage.get<{id:string;action:string;value:Appointment;done?:boolean}>(key);
  if(old&&(old.id!==body.id||old.action!==body.action))throw new AppError('request_conflict',409);
  if(old?.done)return {saved:true,replay:true};
  const today=new Date().toLocaleDateString('en-CA',{timeZone:'America/Sao_Paulo'});
  if(!old&&(a.status!=='booked'||a.updated!==body.updated||new Date(a.start).toLocaleDateString('en-CA',{timeZone:'America/Sao_Paulo'})!==today))throw new AppError('appointment_changed',409);
  if(await this.ctx.storage.get('booking-operation:'+a.owner))throw new AppError('booking_uncertain',409);
  const pending=await this.ctx.storage.list?.<{id:string;done?:boolean}>({prefix:'operator-operation:'});
  if([...pending??[]].some(([k,j])=>k!==key&&j.id===a.id&&!j.done))throw new AppError('booking_uncertain',409);
  const actual=await this.getAppointment(a.id,a.owner,a.professional,a.calendar_id||undefined);
  if(body.action==='confirm'){
   if(!actual||Date.parse(actual.start)!==Date.parse(a.start)||actual.service!==a.service)throw new AppError('appointment_changed',409);
   if(!old)await this.ctx.storage.put(key,{id:a.id,action:body.action,value:a});await operations.confirmByOperator(a.id,body.request_id);await this.ctx.storage.put(key,{id:a.id,action:body.action,value:a,done:true});await operations.tick();await this.schedule();return {saved:true};
  }
  if(!old&&(!actual||Date.parse(actual.start)!==Date.parse(a.start)||actual.service!==a.service))throw new AppError('appointment_changed',409);
  const value=old?.value??{...actual!,operation:body.request_id};
  if(!old)await this.ctx.storage.put(key,{id:a.id,action:body.action,value});
  if(actual){if(old&&actual.etag!==value.etag)throw new AppError('appointment_changed',409);await this.eventRequest('/'+encodeURIComponent(a.id)+'?sendUpdates=none','DELETE',undefined,actual.etag,a.calendar_id||this.calendarFor(a.professional));}
  const patients=await this.repository().select('playground_patients',{select:'id,name,phone,insurance',id:'eq.'+a.patient_id,limit:'1'});if(!patients[0])throw new AppError('database_failed',503);
  await operations.record('cancel',value,{owner:a.owner,patient:patients[0],contact:a.contact,calendar_id:a.calendar_id},a);
  await this.notify('cancel',value,a.calendar_id);
  const appointments=await this.ctx.storage.get<Appointment[]>('appointments:'+a.owner)??[];await this.ctx.storage.put('appointments:'+a.owner,appointments.filter(v=>v.id!==a.id));
  for(const k of (await this.ctx.storage.list?.({prefix:'booking:'+a.owner})??new Map()).keys())await this.ctx.storage.delete(k);
  await this.ctx.storage.put(key,{id:a.id,action:body.action,value,done:true});await operations.tick();await this.schedule();return {saved:true};
 }
 private async backfill(){
  if(!this.ctx.storage.list)return;
  const scope=JSON.stringify([this.env.ORGANIZATION_ID,this.env.AGENT_ID,this.env.GOOGLE_CALENDAR_ID]);
  const sessions=storageEntries<{patient?:Patient}>(this.ctx.storage,'secretary:');
  const current=(await this.operations().snapshot()).appointments;
  for await(const [key,s] of sessions){if(!/^secretary:[a-f0-9]{64}$/.test(key)||!s.patient)continue;
   const owner=createHash('sha256').update(scope+'|patient-'+s.patient.id).digest('hex');
   const appointments=await this.ctx.storage.get<Appointment[]>('appointments:'+owner)??[];
   for(const a of appointments){if(current.some(v=>v.id===a.id))continue;
    // Locate only server-generated web contacts belonging to a persisted secretary session.
    const contacts=await this.repository().select('contacts',{select:'external_id',external_id:'like.web-*',limit:'1000'});
    const ct=contacts.find(c=>createHash('sha256').update(scope+'|'+c.external_id).digest('hex')===key.slice(10));
    if(ct){await this.operations().record('create',a,{owner,patient:s.patient,contact:ct.external_id,calendar_id:this.calendarFor(a.professional)});current.push({...a} as OperationalAppointment);}
   }
  }
 }
 private async schedule(){
  const oauth=await this.ctx.storage.get<Pending>('pending');
  const outbox=await this.ctx.storage.get<{next:number;notices:PushNotice[]}>('push-outbox');
  const op=await this.operations().next();
  const times=[...(op?[op]:[]),...(oauth?[oauth.expires]:[]),...(outbox?.notices.length?[outbox.next]:[])];
  if(times.length)await this.ctx.storage.setAlarm(Math.max(Date.now()+1000,Math.min(...times)));
 }
 alarm(){
  const task=this.tail.then(async()=>{
   this.env=await durableAgencyEnvironment(this.ctx.storage,this.baseEnv);
   this.activeClinic=await this.clinic();
   const oauth=await this.ctx.storage.get<Pending>('pending');if(oauth&&oauth.expires<=Date.now())await this.ctx.storage.delete('pending');
   const outbox=await this.ctx.storage.get<{next:number;notices:PushNotice[]}>('push-outbox'),ns=notificationNamespace(this.env);
   if(outbox?.notices.length&&outbox.next<=Date.now()&&ns){
    const remaining:PushNotice[]=[];
    for(const notice of outbox.notices){
     try{const r=await notificationStub(this.env,ns).fetch(new Request('https://notifications.internal/enqueue',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(notice)}));if(!r.ok)remaining.push(notice);}catch{remaining.push(notice);}
    }
    if(remaining.length)await this.ctx.storage.put('push-outbox',{next:Date.now()+60000,notices:remaining});else await this.ctx.storage.delete('push-outbox');
   }
   await this.operations().tick();
   await this.schedule();
  });this.tail=task.catch(()=>undefined);return task;
 }
 fetch(req:Request):Promise<Response>{
  const task=this.tail.then(()=>this.handle(req));this.tail=task.catch(()=>undefined);return task;
 }
 private async token(parameters:Record<string,string>){
  let r:Response;
  try{r=await this.transport('https://oauth2.googleapis.com/token',{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded'},body:new URLSearchParams({...parameters,client_id:this.env.GOOGLE_CLIENT_ID!,client_secret:this.env.GOOGLE_CLIENT_SECRET!}),signal:AbortSignal.timeout(15000)});}catch{throw new AppError('calendar_unreachable',503);}
  const d=await r.json().catch(()=>({})) as Record<string,unknown>;
  if(!r.ok)throw new AppError(d.error==='invalid_grant'?'calendar_reconnect_required':'calendar_authorization_failed',503);
  if(typeof d.access_token!=='string'||!Number.isFinite(d.expires_in)||Number(d.expires_in)<=0)throw new AppError('calendar_invalid_response',502);
  return d;
 }
 private async stored(){
  const t=await this.ctx.storage.get<StoredToken>('tokens');
  if(!t||t.calendar!==this.env.GOOGLE_CALENDAR_ID||t.client!==this.env.GOOGLE_CLIENT_ID||t.organization!==this.env.ORGANIZATION_ID)throw new AppError('calendar_not_connected',409);
  return t;
 }
 private async access(){
  const t=await this.stored();if(t.expires>Date.now()+60000)return t.access;
  try{const d=await this.token({grant_type:'refresh_token',refresh_token:t.refresh});t.access=d.access_token as string;t.expires=Date.now()+Number(d.expires_in)*1000;if(typeof d.refresh_token==='string')t.refresh=d.refresh_token;await this.ctx.storage.put('tokens',t);return t.access;}
  catch(e){if(e instanceof AppError&&e.code==='calendar_reconnect_required')await this.ctx.storage.delete('tokens');throw e;}
 }
 private async busy(access:string,min:string,max:string,calendar=this.env.GOOGLE_CALENDAR_ID!){
  let r:Response;
  try{r=await this.transport('https://www.googleapis.com/calendar/v3/freeBusy',{method:'POST',headers:{Authorization:'Bearer '+access,'Content-Type':'application/json'},body:JSON.stringify({timeMin:min,timeMax:max,timeZone:'America/Sao_Paulo',items:[{id:calendar}]}),signal:AbortSignal.timeout(15000)});}catch{throw new AppError('calendar_unreachable',503);}
  if(!r.ok){
   const failure=await r.json().catch(()=>({})) as any;
   const reasons=[...(failure?.error?.errors??[]).map((e:any)=>e.reason),...(failure?.error?.details??[]).map((e:any)=>e.reason)];
   const code=reasons.some((reason:string)=>['accessNotConfigured','SERVICE_DISABLED'].includes(reason))?'calendar_api_disabled':r.status===401?'calendar_reconnect_required':r.status===403?'calendar_permission_denied':'calendar_query_failed';
   throw new AppError(code,503);
  }
  const d=await r.json() as any,entry=d?.calendars?.[calendar];
  if(!entry||entry.errors?.length||!Array.isArray(entry.busy))throw new AppError('calendar_access_denied',403);
  if(entry.busy.some((b:any)=>!Number.isFinite(Date.parse(b.start))||!Number.isFinite(Date.parse(b.end))||Date.parse(b.start)>=Date.parse(b.end)))throw new AppError('calendar_invalid_response',502);
  return entry.busy.map((b:any)=>({start:b.start,end:b.end}));
 }
 private async eventRequest(path:string,method='GET',body?:unknown,etag?:string,calendar=this.env.GOOGLE_CALENDAR_ID!):Promise<any>{
  // Authentication errors precede the write; they are not an uncertain mutation.
  const access=await this.access();let r:Response;
  try{r=await this.transport('https://www.googleapis.com/calendar/v3/calendars/'+encodeURIComponent(calendar)+'/events'+path,{method,headers:{Authorization:'Bearer '+access,'Content-Type':'application/json',...(etag?{'If-Match':etag}: {})},...(body?{body:JSON.stringify(body)}:{}),signal:AbortSignal.timeout(15000)});}catch{const code=method==='GET'?'calendar_unreachable':'booking_uncertain';await this.ctx.storage.put('last-calendar-error',{code,status:0,method,phase:'transport',at:new Date().toISOString()}).catch(()=>undefined);throw new AppError(code,503);}
  if(method==='GET'&&(r.status===404||r.status===410))return null;
  if(!r.ok){
   const failure=await r.json().catch(()=>({})) as any;
   const reasons=[...(failure?.error?.errors??[]).map((e:any)=>e.reason),...(failure?.error?.details??[]).map((e:any)=>e.reason)];
   const disabled=reasons.some(reason=>['accessNotConfigured','SERVICE_DISABLED'].includes(reason));
   const code=disabled?'calendar_api_disabled':r.status===401?'calendar_reconnect_required':r.status===403?'calendar_permission_denied':[409,412].includes(r.status)?'booking_conflict':r.status===400||r.status===422?'calendar_write_rejected':r.status===404||r.status===410?'calendar_event_not_found':method==='GET'?'calendar_query_failed':'booking_uncertain';
   // Enum/status only. Never store upstream messages, payloads, event IDs or tokens.
   await this.ctx.storage.put('last-calendar-error',{code,status:r.status,method,phase:'http_rejection',at:new Date().toISOString()}).catch(()=>undefined);
   throw new AppError(code,[409,412].includes(r.status)?409:r.status===403?403:503);
  }
  try{return r.status===204?null:await r.json();}catch{const code=method==='GET'?'calendar_invalid_response':'booking_uncertain';await this.ctx.storage.put('last-calendar-error',{code,status:r.status,method,phase:'unreadable_response',at:new Date().toISOString()}).catch(()=>undefined);throw new AppError(code,502);}
 }
 private decodeAppointment(event:any,owner:string):Appointment|null {
  if(!event||event.status==='cancelled')return null;
  const p=event.extendedProperties?.private;
  if(p?.ambernOwner!==owner||p?.ambernOrganization!==this.env.ORGANIZATION_ID||typeof event.etag!=='string'||typeof event.id!=='string'||typeof p?.ambernName!=='string'||typeof p?.ambernService!=='string'||typeof p?.ambernOperation!=='string'||!Number.isFinite(Date.parse(event.start?.dateTime))||!Number.isFinite(Date.parse(event.end?.dateTime)))throw new AppError('booking_external_change',409);
  // Refuse manual edits to the managed reason rather than silently overwrite them.
  const expected=p.ambernDuration===undefined?30:Number(p.ambernDuration);
  if(!Number.isInteger(expected)||expected<15||expected>180||expected%15||Date.parse(event.end.dateTime)-Date.parse(event.start.dateTime)!==expected*60000||event.summary!=='[DEMO Ambern] '+p.ambernService+' — '+p.ambernName)throw new AppError('booking_external_change',409);
  if(p.ambernProcedure!=null&&(typeof p.ambernProcedure!=='string'||!/^[-a-z0-9]{1,40}$/.test(p.ambernProcedure)||typeof p.ambernProcedureName!=='string'||p.ambernProcedureName.length>100||!['true','false'].includes(p.ambernInsurance)||p.ambernInsuranceName!=null&&(typeof p.ambernInsuranceName!=='string'||p.ambernInsuranceName.length>100)))throw new AppError('booking_external_change',409);
  return {id:event.id,name:p.ambernName,service:p.ambernService,start:event.start.dateTime,end:event.end.dateTime,etag:event.etag,operation:p.ambernOperation,...(typeof p.ambernProcedure==='string'?{procedure:p.ambernProcedure,procedure_name:p.ambernProcedureName,insurance:p.ambernInsurance==='true',...(p.ambernInsuranceName?{insurance_name:p.ambernInsuranceName}:{})}:{}),...(p.ambernProfessional?{professional:p.ambernProfessional}:{}),...(typeof p.ambernReport==='string'?{patient_report:p.ambernReport.slice(0,800)}:{})};
 }
 private calendarFor(professional?:string){if(!professional)return this.env.GOOGLE_CALENDAR_ID!;const p=this.activeClinic??clinicConfig(this.env.PLAYGROUND_CLINIC_CONFIG,this.env.GOOGLE_CALENDAR_ID!);const found=p.professionals.find(p=>p.id===professional);if(!found)throw new AppError('booking_professional_unavailable',409);return found.calendar_id;}
 private async getAppointment(id:string,owner:string,professional?:string,calendar?:string){const a=this.decodeAppointment(await this.eventRequest('/'+encodeURIComponent(id),'GET',undefined,undefined,calendar||this.calendarFor(professional)),owner);if(a&&a.professional!==professional)throw new AppError('booking_external_change',409);return a;}
 private async occupied(start:string,end:string,exclude?:string,professional?:string):Promise<{start:string;end:string}[]>{
  if(!exclude)return this.busy(await this.access(),start,end,this.calendarFor(professional));
  const data=await this.eventRequest('?'+new URLSearchParams({timeMin:start,timeMax:end,singleEvents:'true',maxResults:'2500',timeZone:'America/Sao_Paulo'}),'GET',undefined,undefined,this.calendarFor(professional));
  if(!Array.isArray(data?.items)||data.nextPageToken)throw new AppError('calendar_invalid_response',502);
  return data.items.filter((e:any)=>e.id!==exclude&&e.status!=='cancelled'&&e.transparency!=='transparent').map((e:any)=>{
   const a=e.start?.dateTime??(e.start?.date?e.start.date+'T00:00:00-03:00':''),b=e.end?.dateTime??(e.end?.date?e.end.date+'T00:00:00-03:00':'');
   if(!Number.isFinite(Date.parse(a))||!Number.isFinite(Date.parse(b)))throw new AppError('calendar_invalid_response',502);
   return {start:a,end:b};
  });
 }
 private async writeAppointment(value:Appointment,owner:string,create:boolean,etag?:string):Promise<Appointment>{
  const body={...(create?{id:value.id}:{}),...(this.activeClinic?.location?.maps_url||this.activeClinic?.address?{location:this.activeClinic.location?.maps_url||this.activeClinic.address}:{}),summary:'[DEMO Ambern] '+value.service+' — '+value.name,start:{dateTime:value.start,timeZone:'America/Sao_Paulo'},end:{dateTime:value.end,timeZone:'America/Sao_Paulo'},extendedProperties:{private:{ambernOwner:owner,ambernOrganization:this.env.ORGANIZATION_ID,ambernName:value.name,ambernService:value.service,ambernOperation:value.operation,ambernDuration:String(Math.round((Date.parse(value.end)-Date.parse(value.start))/60000)),ambernProcedure:value.procedure??null,ambernProcedureName:value.procedure_name??null,ambernInsurance:value.procedure?String(value.insurance===true):null,ambernInsuranceName:value.insurance_name??null,...(value.patient_report?{ambernReport:value.patient_report.slice(0,800)}:{}),...(value.professional?{ambernProfessional:value.professional}:{})}},description:'Consulta fictícia de teste do Ambern. Não representa atendimento clínico.'+(value.procedure_name?' Avaliação solicitada sobre: '+value.procedure_name+'. Profissional: '+(this.activeClinic?.professionals.find(p=>p.id===value.professional)?.name||value.professional)+'. Modalidade: '+(value.insurance?value.insurance_name||'convênio':'particular')+'. Cobertura não confirmada.':''),...(create?{transparency:'opaque',reminders:{useDefault:false}}:{})};
  if(create){const properties=body.extendedProperties.private as Record<string,unknown>;for(const key of Object.keys(properties))if(properties[key]===null||properties[key]===undefined)delete properties[key];}
  let event:any;try{event=await this.eventRequest(create?'?sendUpdates=none':'/'+encodeURIComponent(value.id)+'?sendUpdates=none',create?'POST':'PATCH',body,etag,this.calendarFor(value.professional));}catch(e){if(!(e instanceof AppError)||e.code!=='booking_uncertain')throw e;
   // Read the SAME id after a lost response. No second POST/PATCH and no duplicate booking.
   const recovered=await this.getAppointment(value.id,owner,value.professional).catch(()=>null);if(recovered?.operation===value.operation)return recovered;throw e;
  }
  const result=this.decodeAppointment(event,owner);if(!result)throw new AppError('booking_uncertain',503);return result;
 }
 private async handle(req:Request):Promise<Response>{
  const action=new URL(req.url).pathname;
  let callbackOrigin:string|undefined;
  try{
   this.env=await durableAgencyEnvironment(this.ctx.storage,this.baseEnv,req);
   this.activeClinic=await this.clinic();
   if(action==='/llm-status')return json({...await this.ctx.storage.get<{model:string;at:string}>('last-llm-model'),last_error:await this.ctx.storage.get('last-llm-error')??null,last_recovery:await this.ctx.storage.get('last-llm-recovery')??null,metrics:await this.ctx.storage.get('llm-metrics')??null});
   if(action==='/operations'){
    await this.backfill();await this.operations().tick();await this.schedule();return json({...await this.operations().snapshot(),pending_deletions:await this.privacy().pending()});
   }
   if(action==='/deletion-preview'){await this.backfill();const b=await req.json() as {id:string};return json(await this.privacy().preview(b.id));}
   if(action==='/delete-conversation'){const b=await req.json() as {id:string;confirmation:string};const result=await this.privacy().erase(b.id,b.confirmation);await this.schedule();return json(result);}
   if(action==='/appointment-action')return json(await this.appointmentAction(await req.json()));
   if(action==='/simulate-reminder'){const b=await req.json() as {id:string};await this.operations().simulate(b.id);await this.schedule();return json({simulated:true});}
   if(action.startsWith('/onboarding')){
    const setup=new ClinicSetup(this.ctx.storage,this.env.GOOGLE_CALENDAR_ID!,()=>this.clinic(),c=>this.applyClinic(c));
    if(action==='/onboarding'&&req.method==='GET')return json(await setup.snapshot());
    if(req.method!=='POST')throw new AppError('invalid_input',400);
    const body=await req.json();
    if(action==='/onboarding/draft')return json(await setup.save(body));
    if(action==='/onboarding/review')return json(await setup.review(body));
    if(action==='/onboarding/publish')return json(await setup.publish(body));
    if(action==='/onboarding/discard')return json(await setup.discard(body));
    throw new AppError('invalid_input',400);
   }
   if(action==='/configuration'){
    if(req.method==='GET')return json({clinic:this.activeClinic});
    const b=await req.json();const next=clinicConfig(JSON.stringify(b),this.env.GOOGLE_CALENDAR_ID!);
    await this.applyClinic(next);return json({saved:true});
   }
   const missing=required.filter(k=>!this.env[k]);
   if(action==='/status'){
    let connected=false;try{await this.stored();connected=true;}catch{}
    return json({configured:missing.length===0,connected:missing.length===0&&connected,calendar_name:this.env.GOOGLE_CALENDAR_NAME??'Agenda de testes',missing,last_error:await this.ctx.storage.get<string>('last_error')??null,last_write_error:await this.ctx.storage.get('last-calendar-error')??null,booking_enabled:connected&&(await this.ctx.storage.get<StoredToken>('tokens'))?.scopes?.includes(scopes[1]!)===true});
   }
   if(missing.length)return json({error:'calendar_not_configured',missing},503);
   const redirect=new URL(this.env.GOOGLE_REDIRECT_URI!);
   if(redirect.protocol!=='https:'||redirect.pathname!=='/api/calendar/callback')throw new AppError('calendar_configuration_invalid',503);
   callbackOrigin=redirect.origin;
   if(action==='/chat'){
    const body=await req.json() as any;
    if(body.agent!==this.env.AGENT_ID)throw new AppError('unauthorized',403);
    const input=parseInput(body.input);
    const scope=JSON.stringify([this.env.ORGANIZATION_ID,this.env.AGENT_ID,this.env.GOOGLE_CALENDAR_ID]);
    const clinic=body.playground===true?this.activeClinic:undefined;
    if(clinic&&!webContact(input.contact))throw new AppError('unauthorized',403);
    const whatsapp=/^\d{7,16}@s\.whatsapp\.net$/.test(input.contact);
    const inbox=clinic&&Number.isInteger(body.inbox_revision);
    const controlRepo=whatsapp||inbox?new SupabaseRepository({url:this.env.SUPABASE_URL!,key:(this.env.SUPABASE_SECRET_KEY??this.env.SUPABASE_SERVICE_ROLE_KEY)!,organization:this.env.ORGANIZATION_ID!,agent:this.env.AGENT_ID!},this.transport):undefined;
    const checkControl=async(commit=false)=>{if(input.contact.startsWith('site-')){if(!body.website||typeof body.website.id!=='string'||!Number.isInteger(body.website.revision))throw new AppError('unauthorized',403);await assertWebsiteActive(this.env,body.website);}if(whatsapp)await controlRepo?.assertWhatsAppActive(input.contact,body.control_version);if(inbox)await controlRepo?.assertInbox(input.contact,body.inbox_revision,commit);};
    const makeEngine=(ownerContact:string,patient?:Patient)=>{
     const owner=createHash('sha256').update(scope+'|'+ownerContact).digest('hex');
     return new BookingEngine(this.ctx.storage,{
      ready:async()=>{await checkControl();const t=await this.stored();if(!t.scopes?.includes(scopes[1]!))throw new AppError('calendar_write_scope_required',409);await this.access();},
      get:(id,p)=>this.getAppointment(id,owner,p),occupied:(start,end,exclude,p)=>this.occupied(start,end,exclude,p),
      remove:async(id,etag,p)=>{await checkControl(true);await this.eventRequest('/'+encodeURIComponent(id)+'?sendUpdates=none','DELETE',undefined,etag,this.calendarFor(p));},
      write:async(value,o,create,etag)=>{await checkControl(true);return this.writeAppointment(value,o,create,etag);},
      changed:async(kind,value,previous)=>{
       if(!clinic||!patient)return;
       await this.operations().record(kind,value,{owner,patient,contact:input.contact,calendar_id:this.calendarFor(value.professional)},previous);
       await this.notify(kind,value);
       await this.schedule();
      }
     },scope,Date.now,clinic?{clinic,ownerContact}:undefined);
    };
    if(clinic){
     const patients=new SupabaseRepository({url:this.env.SUPABASE_URL!,key:(this.env.SUPABASE_SECRET_KEY??this.env.SUPABASE_SERVICE_ROLE_KEY)!,organization:this.env.ORGANIZATION_ID!,agent:this.env.AGENT_ID!},this.transport);
     patients.patientContact=input.contact;
     if(input.contact.startsWith('site-'))patients.identityMode='visitor';
     const provider=new ChatProvider(playgroundProviderConfig(this.env),this.transport);
     const saved=await this.ctx.storage.get<{patient?:Patient}>('secretary:'+createHash('sha256').update(scope+'|'+input.contact).digest('hex'));
     const pendingOperator=await this.ctx.storage.list?.<{id:string;done?:boolean}>({prefix:'operator-operation:'});const owned=(await this.operations().snapshot()).appointments.filter(a=>a.patient_id===saved?.patient?.id);if([...pendingOperator??[]].some(([,j])=>!j.done&&owned.some(a=>a.id===j.id)))throw new AppError('booking_uncertain',409);
     const pendingBooking=saved?.patient?await makeEngine('patient-'+saved.patient.id,saved.patient).context(input.contact):undefined;
     if(!pendingBooking?.proposal&&!pendingBooking?.draft&&(affirmative(input.message)||/^(confirmo (?:minha )?presenca|vou sim|estarei ai|estarei presente|pode confirmar minha presenca)[.!]?$/i.test(input.message.normalize('NFD').replace(/[\u0300-\u036f]/g,'')))&&await this.operations().confirmPresence(input.contact)){await this.schedule();return json({reply:'Obrigada! Sua presença está confirmada. Até a consulta.'});}
     const facts=await knowledgeFacts(patients,this.env.ORGANIZATION_ID!,this.env.AGENT_ID!,input.message);
     const turnClinic={...clinic,faq:[...clinic.faq,...(clinic.address?[{question:'Qual o endereço da clínica? Como chegar?',answer:'Endereço da clínica: '+clinic.address}]:[]),...(clinic.phone?[{question:'Qual o telefone da clínica?',answer:'Telefone da clínica: '+clinic.phone}]:[]),...facts]};
     const tracked=trackedProvider(provider,this.ctx.storage);
     const secretary=new ConversationalSecretary(this.ctx.storage,patients,turnClinic,scope,tracked,patient=>makeEngine('patient-'+patient.id,patient),Date.now,()=>checkControl());
     await checkControl();
     const result=await secretary.handle(input,readMemory(body.memory),Number.isInteger(body.control_version)?body.control_version:0,Array.isArray(body.history)?body.history.filter((m:Message)=>m&&['user','assistant'].includes(m.role)&&typeof m.content==='string').slice(-12):[]);
     if(result.state==='handoff'&&notificationNamespace(this.env)){
      const outbox=await this.ctx.storage.get<{next:number;notices:PushNotice[]}>('push-outbox')??{next:Date.now(),notices:[]};
      const notice:PushNotice={id:input.request_id,title:'Ambern · atendimento humano',body:'Uma conversa precisa da equipe. Abra o painel para continuar o atendimento.',url:this.env.AMBERN_AGENCY_ID?'/agencias?abrir='+this.env.AMBERN_AGENCY_ID+'&aba=conversations':'/painel#conversations'};
      if(!outbox.notices.some(n=>n.id===notice.id))outbox.notices.push(notice);
      await this.ctx.storage.put('push-outbox',outbox);await this.schedule();
     }
     return json(result);
    }
    return json(await makeEngine(input.contact).handle(input,readMemory(body.memory)));
   }
   if(action==='/start'){
    const state=randomBytes(32).toString('base64url');
    await this.ctx.storage.put<Pending>('pending',{state,expires:Date.now()+600000});await this.schedule();
    const url=new URL('https://accounts.google.com/o/oauth2/v2/auth');
    url.search=new URLSearchParams({client_id:this.env.GOOGLE_CLIENT_ID!,redirect_uri:redirect.href,response_type:'code',scope:scopes.join(' '),access_type:'offline',prompt:'consent',state}).toString();
    return json({url:url.href},200,{'Set-Cookie':cookie(state)});
   }
   if(action==='/callback'){
    const url=new URL(req.url),state=url.searchParams.get('state')??'';
    const received=req.headers.get('cookie')?.split(';').map(s=>s.trim()).find(s=>s.startsWith(oauthCookie+'='))?.slice(oauthCookie.length+1)??'';
    const pending=await this.ctx.storage.get<Pending>('pending');
    if(!pending||pending.expires<Date.now()||!equal(state,pending.state)||!equal(received,state))throw new AppError('calendar_invalid_state',400);
    await this.ctx.storage.delete('pending');
    if(url.searchParams.has('error'))throw new AppError('calendar_consent_denied',400);
    const code=url.searchParams.get('code');if(!code||code.length>4096)throw new AppError('calendar_invalid_code',400);
    const d=await this.token({grant_type:'authorization_code',code,redirect_uri:redirect.href});
    if(typeof d.refresh_token!=='string'||!d.refresh_token)throw new AppError('calendar_offline_access_required',400);
    const granted=typeof d.scope==='string'?d.scope.split(' '):[];
    if(scopes.some(s=>!granted.includes(s)))throw new AppError('calendar_scope_missing',403);
    const now=Date.now();await this.busy(d.access_token as string,new Date(now).toISOString(),new Date(now+60000).toISOString());
    await this.ctx.storage.put<StoredToken>('tokens',{refresh:d.refresh_token,access:d.access_token as string,expires:now+Number(d.expires_in)*1000,calendar:this.env.GOOGLE_CALENDAR_ID!,client:this.env.GOOGLE_CLIENT_ID!,organization:this.env.ORGANIZATION_ID!,scopes:granted});
    await this.ctx.storage.delete('last_error');
    return new Response(null,{status:303,headers:{Location:redirect.origin+'/playground?calendar=connected','Set-Cookie':cookie('',0),'Cache-Control':'no-store','Referrer-Policy':'no-referrer'}});
   }
   if(action==='/busy'){
    const date=new URL(req.url).searchParams.get('date')??'';
    if(!/^\d{4}-\d{2}-\d{2}$/.test(date)||!Number.isFinite(Date.parse(date))||new Date(date+'T12:00:00Z').toISOString().slice(0,10)!==date)throw new AppError('invalid_date',400);
    // Demo has fixed America/Sao_Paulo timezone; explicit dates, no relative parsing here.
    const min=date+'T00:00:00-03:00',max=new Date(Date.parse(min)+86400000).toISOString();
    if(Date.parse(min)<Date.now()-86400000||Date.parse(min)>Date.now()+90*86400000)throw new AppError('date_out_of_range',400);
    return json({date,timezone:'America/Sao_Paulo',busy:await this.busy(await this.access(),min,max),booking_enabled:false});
   }
   return json({error:'not_found'},404);
  }catch(e){
   const code=e instanceof AppError?e.code:'calendar_failed';
   if(action==='/callback'&&code!=='calendar_invalid_state')await this.ctx.storage.put('last_error',code);
   if(action==='/callback'&&callbackOrigin)return new Response(null,{status:303,headers:{Location:callbackOrigin+'/playground?calendar_error='+encodeURIComponent(code),'Set-Cookie':cookie('',0),'Cache-Control':'no-store','Referrer-Policy':'no-referrer'}});
   return json({error:code},e instanceof AppError?e.status:500);
  }
 }
}
export async function calendarRoute(req:Request,env:CalendarEnv,ns?:CalendarNamespace):Promise<Response>{
 const url=new URL(req.url),path=url.pathname;
 const action=path==='/api/calendar/callback'?'callback':path==='/api/calendar/status'?'status':path==='/api/calendar/connect'?'start':path==='/api/calendar/busy'?'busy':null;
 if(!action)return json({error:'not_found'},404);
 if((action==='start'&&req.method!=='POST')||(action!=='start'&&req.method!=='GET'))return json({error:'method_not_allowed'},405);
 if(action!=='callback'){
  if(!env.AGENT_TEST_TOKEN||!playgroundSession(req,env.AGENT_TEST_TOKEN))return json({error:'unauthorized'},401);
  if(req.method==='POST'&&req.headers.get('origin')!==url.origin)return json({error:'origin_not_allowed'},403);
 }
 if(!ns||!env.ORGANIZATION_ID)return json({error:'calendar_not_configured'},503);
 // Preserve the callback redirect and Set-Cookie for the browser, not the DO subrequest.
 return ns.get(ns.idFromName('google-calendar:'+env.ORGANIZATION_ID)).fetch(new Request('https://calendar.internal/'+action+url.search,{method:req.method,headers:req.headers,redirect:'manual'}));
}


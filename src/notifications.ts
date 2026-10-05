import {durableAgencyEnvironment} from './agency-runtime.ts';
import {createHash,randomUUID} from 'node:crypto';
import {AppError} from './core.ts';
import {playgroundSession} from './playground.ts';
import type {CalendarNamespace,CalendarStorage} from './google-calendar.ts';
import {pushKeys,pushRequest,validSubscription,type PushKeys,type PushSubscriptionData} from './web-push.ts';
export type PushNotice={id:string;title:string;body:string;url:string;appointment_id?:string};
type Delivery={device:string;attempts:number;next:number;state:'pending'|'accepted'|'failed';status?:number};
type Job={notice:PushNotice;created:number;deliveries:Delivery[]};
type Data={keys:PushKeys;devices:Record<string,PushSubscriptionData>;jobs:Job[]};
type Env=Record<string,string|undefined>;
const json=(value:unknown,status=200)=>Response.json(value,{status,headers:{'Cache-Control':'no-store'}});
export function notificationNamespace(env:Env):CalendarNamespace|undefined{return (env as unknown as {CLINIC_NOTIFICATIONS?:CalendarNamespace}).CLINIC_NOTIFICATIONS;}
export function notificationStub(env:Env,ns:CalendarNamespace){return ns.get(ns.idFromName('clinic-notifications:'+env.ORGANIZATION_ID));}
export class ClinicNotifications {
 private tail:Promise<unknown>=Promise.resolve();
 private readonly baseEnv:Env;
 constructor(private ctx:{storage:CalendarStorage},private env:Env,private transport:typeof fetch=(input,init)=>fetch(input,init),private now=Date.now){this.baseEnv=env;}
 private serial<T>(fn:()=>Promise<T>):Promise<T>{const task=this.tail.then(fn);this.tail=task.catch(()=>undefined);return task;}
 fetch(req:Request){return this.serial(()=>this.handle(req));}
 alarm(){return this.serial(async()=>{this.env=await durableAgencyEnvironment(this.ctx.storage,this.baseEnv);return this.drain();});}
 private async data():Promise<Data>{const saved=await this.ctx.storage.get<Data>('push');if(saved)return saved;const d={keys:await pushKeys(),devices:{},jobs:[]};await this.ctx.storage.put('push',d);return d;}
 private async save(d:Data){
  // Keep dedup markers for seven days; all delivery attempts expire within one day.
  d.jobs=d.jobs.filter(j=>j.created>this.now()-7*86400000);
  await this.ctx.storage.put('push',d);
  const next=d.jobs.flatMap(j=>j.deliveries.filter(x=>x.state==='pending').map(x=>x.next));
  if(next.length)await this.ctx.storage.setAlarm(Math.max(this.now()+1000,Math.min(...next)));
 }
 private async enqueue(d:Data,notice:PushNotice,device?:string){
  if(d.jobs.some(j=>j.notice.id===notice.id))return;
  const devices=device?[device]:Object.keys(d.devices);if(!devices.length)return;
  d.jobs=d.jobs.filter(j=>j.created>this.now()-7*86400000);
  if(d.jobs.length>=500)throw new AppError('push_queue_full',503);
  d.jobs.push({notice,created:this.now(),deliveries:devices.map(device=>({device,attempts:0,next:this.now(),state:'pending'}))});await this.save(d);
 }
 private async handle(req:Request){
  try{
   this.env=await durableAgencyEnvironment(this.ctx.storage,this.baseEnv,req);
   const path=new URL(req.url).pathname,d=await this.data();
   if(path==='/status')return json({public_key:d.keys.publicKey,devices:Object.keys(d.devices).length,device_ids:Object.keys(d.devices),pending:d.jobs.flatMap(j=>j.deliveries).filter(x=>x.state==='pending').length,failed:d.jobs.flatMap(j=>j.deliveries).filter(x=>x.state==='failed').length,accepted:d.jobs.flatMap(j=>j.deliveries).filter(x=>x.state==='accepted').length});
   const body=await req.json() as any;
   if(path==='/purge'){
    const ids=body.operation_ids as string[],appointments=body.appointment_ids as string[];
    if(!Array.isArray(ids)||!Array.isArray(appointments))throw new AppError('invalid_input',400);
    d.jobs=d.jobs.filter(j=>!ids.includes(j.notice.id)&&!appointments.includes(j.notice.appointment_id||'')&&!appointments.some(id=>{try{return Buffer.from(new URL(j.notice.url).searchParams.get('eid')||'','base64url').toString().startsWith(id+' ');}catch{return false;}}));await this.save(d);return json({erased:true});
   }
   if(path==='/subscribe'){
    const s=await validSubscription(body.subscription),id=createHash('sha256').update(s.endpoint).digest('hex');
    if(!d.devices[id]&&Object.keys(d.devices).length>=10)throw new AppError('push_device_limit',409);
    d.devices[id]=s;await this.save(d);return json({id,subscribed:true});
   }
   if(path==='/unsubscribe'||path==='/test'){
    if(typeof body.id!=='string'||!/^[a-f0-9]{64}$/.test(body.id))throw new AppError('push_invalid_device',400);
    if(path==='/unsubscribe'){delete d.devices[body.id];for(const j of d.jobs)j.deliveries=j.deliveries.filter(x=>x.device!==body.id);await this.save(d);return json({subscribed:false});}
    if(!d.devices[body.id])throw new AppError('push_device_missing',404);
    if(d.jobs.some(j=>j.notice.id.startsWith('test-')&&j.created>this.now()-60000))throw new AppError('rate_limited',429);
    await this.enqueue(d,{id:'test-'+randomUUID(),title:'Ambern · Notificações ativadas',body:'Este celular pode receber os avisos de novas consultas.',url:'/playground'},body.id);return json({queued:true},202);
   }
   if(path==='/enqueue'){
    const notice=body as PushNotice;
    if(!/^[a-zA-Z0-9-]{1,100}$/.test(notice.id)||notice.title.length>100||notice.body.length>300||!(notice.url.startsWith('https://calendar.google.com/calendar/')||(/^\/painel(?:#[a-z]+)?$/.test(notice.url)||notice.url==='/agencias?abrir='+this.env.AMBERN_AGENCY_ID+'&aba=agenda'||notice.url==='/agencias?abrir='+this.env.AMBERN_AGENCY_ID+'&aba=conversations')))throw new AppError('push_invalid_notice',400);
    await this.enqueue(d,notice);return json({queued:true});
   }
   return json({error:'not_found'},404);
  }catch(e){return json({error:e instanceof AppError?e.code:'push_failed'},e instanceof AppError?e.status:500);}
 }
 private async drain(){
  const d=await this.data(),now=this.now();let count=0;
  // Persist after each attempt. Delivery is at-least-once; SW tag/receipt suppress duplicates.
  for(const j of d.jobs)for(const delivery of j.deliveries){
   if(delivery.state!=='pending'||delivery.next>now||count>=10)continue;count++;
   const sub=d.devices[delivery.device];
   if(!sub||j.created<now-86400000){delivery.state='failed';continue;}
   delivery.attempts++;
   try{
    const subject=new URL(this.env.GOOGLE_REDIRECT_URI!).origin;
    const res=await this.transport(sub.endpoint,await pushRequest(sub,d.keys,j.notice,subject,now));delivery.status=res.status;
    if(res.ok)delivery.state='accepted';
    else if(res.status===404||res.status===410){delete d.devices[delivery.device];delivery.state='failed';}
    else if(res.status!==429&&res.status<500)delivery.state='failed';
   }catch{/* No endpoints, payloads or credentials in logs. Retry bounded transport failures. */}
   if(delivery.state==='pending'){
    if(delivery.attempts>=6)delivery.state='failed';
    else delivery.next=now+Math.min(3600000,60000*2**(delivery.attempts-1));
   }
   await this.save(d);
  }
  await this.save(d);
 }
}
export async function notificationsRoute(req:Request,env:Env,ns=notificationNamespace(env)){
 const url=new URL(req.url),action=url.pathname.slice('/api/notifications/'.length);
 if(!['status','subscribe','unsubscribe','test'].includes(action))return json({error:'not_found'},404);
 if(req.method!==(action==='status'?'GET':'POST'))return json({error:'method_not_allowed'},405);
 if(!env.AGENT_TEST_TOKEN||!playgroundSession(req,env.AGENT_TEST_TOKEN))return json({error:'unauthorized'},401);
 if(req.method==='POST'&&req.headers.get('origin')!==url.origin)return json({error:'origin_not_allowed'},403);
 if(!ns||!env.ORGANIZATION_ID)return json({error:'push_not_configured'},503);
 let body:string|undefined;
 if(req.method==='POST'){
  if(!req.headers.get('content-type')?.includes('application/json'))return json({error:'unsupported_media_type'},415);
  const reader=req.body?.getReader();let size=0;const chunks:Uint8Array[]=[];
  if(reader)while(true){const {done,value}=await reader.read();if(done)break;size+=value.length;if(size>8192){await reader.cancel();return json({error:'payload_too_large'},413);}chunks.push(value);}
  body=Buffer.concat(chunks).toString();
 }
 return notificationStub(env,ns).fetch(new Request('https://notifications.internal/'+action,{method:req.method,headers:{'Content-Type':'application/json'},body}));
}

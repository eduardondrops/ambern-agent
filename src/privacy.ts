import {storageEntries} from './storage-entries.ts';
import {createHash} from 'node:crypto';
import {AppError} from './core.ts';
import type {CalendarStorage} from './google-calendar.ts';
import type {SupabaseRepository} from './repository.ts';
import type {Appointment} from './booking.ts';
import type {OperationalAppointment} from './operations.ts';
import type {Patient} from './secretary.ts';
type Snapshot={contact:string;requests:string[];runs:number;controls:number;stamp:string;deleting:boolean};
type Manifest={sql:Snapshot;appointments:OperationalAppointment[];patients:string[];shared:number;operations:string[]};
type Journal=Manifest & {confirmation:string};
export class ConversationPrivacy {
 constructor(private storage:CalendarStorage,private repo:SupabaseRepository,private org:string,private agent:string,private scope:string,private port:{snapshot():Promise<{appointments:OperationalAppointment[]}>;remove(a:OperationalAppointment):Promise<void>;eraseOperations(contact:string,ids:string[],operations:string[]):Promise<void>;notifications(appointments:string[],operations:string[]):Promise<void>;delivery(contact:string):Promise<void>}){}
 private hash(value:string){return createHash('sha256').update(value).digest('hex');}
 private async manifest(id:string):Promise<Manifest>{
  const sql=await this.repo.rpc('operations_purge_preview',{p_org:this.org,p_agent:this.agent,p_conversation:id}) as Snapshot;
  const sessions=new Map<string,{patient?:Patient;candidate?:Patient}>();for await(const [k,s] of storageEntries<{patient?:Patient;candidate?:Patient}>(this.storage,'secretary:'))if(/^secretary:[a-f0-9]{64}$/.test(k))sessions.set(k,s);const key='secretary:'+this.hash(this.scope+'|'+sql.contact),session=sessions.get(key);
  const appointments=(await this.port.snapshot()).appointments.filter(a=>a.contact===sql.contact);
  const mirrored=await this.repo.select('operational_appointments',{select:'payload',agent_id:'eq.'+this.agent,conversation_id:'eq.'+id,limit:'1000'});
  for(const row of mirrored){if(row.payload.contact!==sql.contact)throw new AppError('deletion_scope_conflict',409);if(!appointments.some(a=>a.id===row.payload.id))appointments.push(row.payload);}
  const legacyOwner=this.hash(this.scope+'|'+sql.contact),legacy=await this.storage.get<{appointment?:Appointment}>('booking:'+legacyOwner);
  if(legacy?.appointment&&!appointments.some(a=>a.id===legacy.appointment!.id))appointments.push({...legacy.appointment,owner:legacyOwner,patient_id:'',contact:sql.contact,calendar_id:'',channel:'whatsapp',status:'booked',presence:'awaiting',reminder_at:0,reminder_status:'skipped',updated:0});
  const bindings=await this.repo.select('conversation_patients',{select:'patient_id',conversation_id:'eq.'+id,limit:'1000'});
  const patientIDs=[...new Set([...bindings.map(b=>b.patient_id),session?.patient?.id,session?.candidate?.id,...appointments.map(a=>a.patient_id)].filter((p):p is string=>!!p))];
  for(const owner of [legacyOwner,...patientIDs.map(p=>this.hash(this.scope+'|patient-'+p))])if(await this.storage.get('booking-operation:'+owner))throw new AppError('booking_uncertain',409);
  const pending=await this.storage.list!<{id:string;done?:boolean}>({prefix:'operator-operation:'});if([...pending].some(([,j])=>!j.done&&appointments.some(a=>a.id===j.id)))throw new AppError('booking_uncertain',409);
  const sharedBindings=patientIDs.length?await this.repo.select('conversation_patients',{select:'patient_id',conversation_id:'neq.'+id,patient_id:'in.('+patientIDs.join(',')+')',limit:'10000'}):[];
  const patients=patientIDs.filter(p=>!sharedBindings.some(b=>b.patient_id===p)&&![...sessions].some(([k,s])=>/^secretary:[a-f0-9]{64}$/.test(k)&&k!==key&&(s.patient?.id===p||s.candidate?.id===p)));
  const events=appointments.length?await this.repo.select('operational_events',{select:'id',appointment_id:'in.('+appointments.map(a=>a.id).join(',')+')',limit:'5000'}):[];
  return {sql,appointments,patients,shared:patientIDs.length-patients.length,operations:[...new Set([...events.map(e=>e.id),...appointments.map(a=>a.operation)])]};
 }
 private digest(m:Manifest){return this.hash(JSON.stringify([m.sql.stamp,m.appointments.map(a=>[a.id,a.updated]),m.patients,m.shared]));}
 async pending(){const result:{id:string}[]=[];for await(const [k] of storageEntries(this.storage,'purge:'))result.push({id:k.slice(6)});return result;}
 async preview(id:string){
  if(!this.storage.list)throw new AppError('deletion_not_available',503);
  const journal=await this.storage.get<Journal>('purge:'+id),m=journal??await this.manifest(id);
  return {confirmation:journal?.confirmation??this.digest(m),runs:m.sql.runs,controls:m.sql.controls,appointments:m.appointments.map(a=>({id:a.id,name:a.name,service:a.service,start:a.start,status:a.status})),patients_removed:m.patients.length,shared_patients_retained:m.shared,resuming:!!journal};
 }
 async erase(id:string,confirmation:string){
  if(!this.storage.list)throw new AppError('deletion_not_available',503);
  const key='purge:'+id;let j=await this.storage.get<Journal>(key);
  if(!j){const m=await this.manifest(id);if(this.digest(m)!==confirmation)throw new AppError('deletion_preview_changed',409);
   await this.repo.rpc('operations_purge_prepare',{p_org:this.org,p_agent:this.agent,p_conversation:id,p_stamp:m.sql.stamp});
   j={...m,confirmation};await this.storage.put(key,j);
  }else if(j.confirmation!==confirmation)throw new AppError('deletion_preview_changed',409);
  // A durable journal permits resumption after a partial external/network failure.
  for(const a of j.appointments)await this.port.remove(a);
  const ids=j.appointments.map(a=>a.id),contact=j.sql.contact,contactHash=this.hash(this.scope+'|'+contact);
  await this.port.notifications(ids,j.operations);await this.port.delivery(contact);
  const all=storageEntries<unknown>(this.storage,'');
  const owners=new Set([this.hash(this.scope+'|'+contact),...j.patients.map(p=>this.hash(this.scope+'|patient-'+p)),...j.appointments.map(a=>a.owner)]);
  for await(const [k,v] of all){
   if(k===key)continue;
   if(k.startsWith('operator-operation:')&&ids.some(id=>JSON.stringify(v).includes('"'+id+'"'))){await this.storage.delete(k);continue;}
   if(k.startsWith('booking-operation:')&&owners.has(k.slice(18))){await this.storage.delete(k);continue;}
   if(k==='secretary:'+contactHash||k.startsWith('secretary:'+contactHash+':')){await this.storage.delete(k);continue;}
   if(k.startsWith('booking:')&&(k.endsWith(':'+contact)||[...j.patients.map(p=>this.hash(this.scope+'|patient-'+p)),this.hash(this.scope+'|'+contact)].some(o=>k==='booking:'+o||k.startsWith('booking:'+o+':')))){await this.storage.delete(k);continue;}
   if(k.startsWith('booking-reply:')&&[...owners].some(o=>k.startsWith('booking-reply:'+o+':'))&&(j.patients.some(p=>k.startsWith('booking-reply:'+this.hash(this.scope+'|patient-'+p)+':'))||j.sql.requests.includes(k.split(':').at(-1)!))){await this.storage.delete(k);continue;}
   if(k.startsWith('appointments:')&&owners.has(k.slice(13))){const remaining=(v as Appointment[]).filter(a=>!ids.includes(a.id));if(!remaining.length)await this.storage.delete(k);else await this.storage.put(k,remaining);}
   // Discard stale proposals in other sessions that reference an erased appointment.
   if(k.startsWith('booking:')&&!k.endsWith(':'+contact)&&ids.some(id=>JSON.stringify(v).includes('"'+id+'"')))await this.storage.delete(k);
  }
  await this.port.eraseOperations(contact,ids,j.operations);
  await this.repo.rpc('operations_purge_finish',{p_org:this.org,p_agent:this.agent,p_conversation:id,p_appointments:ids,p_patients:j.patients});
  await this.storage.delete(key);
  return {erased:true,operation_ids:j.operations};
 }
}

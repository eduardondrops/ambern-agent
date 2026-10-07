import {createHash,randomUUID} from 'node:crypto';
import {AppError} from './core.ts';
import type {Appointment} from './booking.ts';
import type {CalendarStorage} from './google-calendar.ts';
import type {Patient} from './secretary.ts';
export type ChangeKind='create'|'move'|'reason'|'cancel';
export type OperationalAppointment=Appointment & {owner:string;patient_id:string;contact:string;calendar_id:string;channel:'playground'|'whatsapp'|'website';status:'booked'|'cancelled'|'external_change';presence:'awaiting'|'confirmed';reminder_at:number;reminder_status:'scheduled'|'simulated'|'sent'|'skipped'|'cancelled'|'failed'|'uncertain';updated:number;last_error?:string;message_id?:string};
export type OperationalEvent={id:string;kind:ChangeKind;appointment:OperationalAppointment;previous_start?:string;at:number};
type Data={appointments:OperationalAppointment[];outbox:OperationalEvent[];seen:string[];next:number};
export interface OperationsPort {
 verify(a:OperationalAppointment):Promise<Appointment|null>;
 mirror(e:OperationalEvent):Promise<void>;
 deliver(a:OperationalAppointment,text:string,id:string):Promise<string>;
}
export function reminderText(a:Pick<OperationalAppointment,'name'|'start'>){
 const time=new Date(a.start).toLocaleString('pt-BR',{timeZone:'America/Sao_Paulo',dateStyle:'short',timeStyle:'short'});
 return 'Olá, '+a.name+'! Sua consulta está agendada para '+time+' (São Paulo). Você confirma sua presença? Se precisar, posso ajudar a remarcar ou cancelar.';
}
export class OperationsService {
 constructor(private storage:CalendarStorage,private port:OperationsPort,private now=Date.now,private remindersEnabled=true){}
 private async data():Promise<Data>{return await this.storage.get<Data>('operations')??{appointments:[],outbox:[],seen:[],next:0};}
 private async save(d:Data){await this.storage.put('operations',d);}
 async record(kind:ChangeKind,a:Appointment,meta:{owner:string;patient:Patient;contact:string;calendar_id:string},previous?:Appointment){
  const d=await this.data();if(d.seen.includes(a.operation))return;
  if(d.appointments.length>=1000&&!d.appointments.some(x=>x.id===a.id))throw new AppError('operations_capacity',503);
  const old=d.appointments.find(x=>x.id===a.id),now=this.now(),sameTime=old&&Date.parse(old.start)===Date.parse(a.start);
  const item:OperationalAppointment={...a,owner:meta.owner,patient_id:meta.patient.id,contact:meta.contact,calendar_id:meta.calendar_id,channel:meta.contact.startsWith('site-')?'website':meta.contact.startsWith('web-')?'playground':'whatsapp',status:kind==='cancel'?'cancelled':'booked',presence:kind==='reason'&&old?old.presence:'awaiting',reminder_at:Date.parse(a.start)-86400000,reminder_status:kind==='cancel'?'cancelled':!this.remindersEnabled||meta.contact.startsWith('site-')?'skipped':kind==='reason'&&sameTime?old.reminder_status:Date.parse(a.start)-86400000>now?'scheduled':'skipped',updated:now};
  d.appointments=[...d.appointments.filter(x=>x.id!==a.id),item];d.seen=[...d.seen,a.operation].slice(-5000);
  d.outbox.push({id:a.operation,kind,appointment:structuredClone(item),previous_start:previous?.start,at:now});d.next=now;
  await this.save(d);
 }
 async snapshot(){const d=await this.data();return {appointments:d.appointments.sort((a,b)=>Date.parse(a.start)-Date.parse(b.start)),mirror_pending:d.outbox.length};}
 async next(){const d=await this.data();const times=[...(d.outbox.length?[d.next]:[]),...d.appointments.filter(a=>a.status==='booked'&&a.reminder_status==='scheduled').map(a=>a.reminder_at)];return times.length?Math.max(this.now()+1000,Math.min(...times)):null;}
 async confirmPresence(contact:string,id?:string){
  const d=await this.data(),matches=d.appointments.filter(a=>a.contact===contact&&a.status==='booked'&&Date.parse(a.start)>this.now()&&['simulated','sent'].includes(a.reminder_status)&&(!id||a.id===id));
  if(matches.length!==1)return false;
  const a=matches[0]!;a.presence='confirmed';a.updated=this.now();d.outbox.push({id:randomUUID(),kind:'reason',appointment:structuredClone(a),at:this.now()});d.next=this.now();await this.save(d);return true;
 }
 async confirmByOperator(id:string,request:string){
  const d=await this.data(),a=d.appointments.find(a=>a.id===id);if(!a||a.status!=='booked')throw new AppError('appointment_not_available',409);
  if(d.seen.includes(request))return;
  a.presence='confirmed';a.updated=this.now();d.seen.push(request);d.outbox.push({id:request,kind:'reason',appointment:structuredClone(a),at:a.updated});d.next=this.now();await this.save(d);
 }
 async erase(contact:string,ids:string[],seen:string[]=[]){
  const d=await this.data(),operations=d.outbox.filter(e=>e.appointment.contact===contact||ids.includes(e.appointment.id)).map(e=>e.id);
  d.appointments=d.appointments.filter(a=>a.contact!==contact&&!ids.includes(a.id));d.outbox=d.outbox.filter(e=>e.appointment.contact!==contact&&!ids.includes(e.appointment.id));d.seen=d.seen.filter(id=>!operations.includes(id)&&!seen.includes(id));await this.save(d);
 }
 async simulate(id:string){const d=await this.data(),a=d.appointments.find(x=>x.id===id);if(!a||a.channel!=='playground'||a.status!=='booked'||Date.parse(a.start)<=this.now())throw new AppError('reminder_not_available',409);a.reminder_status='scheduled';a.reminder_at=this.now();await this.save(d);await this.tick();}
 async tick(){
  const d=await this.data(),now=this.now();let work=0;
  // Mark before delivery: an ambiguous timeout must never produce a blind second message.
  for(const a of d.appointments){
   if(a.status!=='booked'||a.reminder_status!=='scheduled'||a.reminder_at>now||work++>=10)continue;
   try{
    if(!this.remindersEnabled){a.reminder_status='skipped';a.updated=now;await this.save(d);continue;}
    const actual=await this.port.verify(a);
    if(!actual){a.status='cancelled';a.reminder_status='cancelled';}
    else if(Date.parse(actual.start)!==Date.parse(a.start)||Date.parse(actual.end)!==Date.parse(a.end)||actual.service!==a.service){a.status='external_change';a.reminder_status='cancelled';a.last_error='calendar_changed_outside';}
    else if(Date.parse(a.start)<=now){a.reminder_status='skipped';}
    else{
     a.reminder_status='uncertain';await this.save(d);
     const text=reminderText(a);
     a.message_id=await this.port.deliver(a,text,createHash('sha256').update(a.id+'|'+a.operation+'|reminder').digest('hex'));
     a.reminder_status=a.channel==='playground'?'simulated':'sent';
    }
   }catch(e){a.last_error=e instanceof AppError?e.code:'reminder_failed';if(a.reminder_status!=='uncertain'||e instanceof AppError&&['reminder_human_active','conversation_busy'].includes(e.code))a.reminder_status='failed';}
   a.updated=now;d.outbox.push({id:randomUUID(),kind:'reason',appointment:structuredClone(a),at:now});d.next=now;await this.save(d);
  }
  if(d.outbox.length&&d.next<=now){
   const pending:OperationalEvent[]=[];for(const e of d.outbox){try{await this.port.mirror(e);}catch{pending.push(e);}}
   d.outbox=pending;d.next=now+60000;
  }
  await this.save(d);
 }
}


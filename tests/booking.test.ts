import {test} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {BookingEngine,appointmentTime,allowedTime,type Appointment,type BookingCalendar} from '../src/booking.ts';
import {AppError,respond} from '../src/core.ts';
import type {CalendarStorage} from '../src/google-calendar.ts';
class Store implements CalendarStorage {
 data=new Map<string,unknown>();async get<T>(key:string){return structuredClone(this.data.get(key)) as T|undefined;}
 async put<T>(key:string,value:T){this.data.set(key,structuredClone(value));}async delete(key:string){return this.data.delete(key);}async setAlarm(){}
}
function fixture(){
 const storage=new Store(),events=new Map<string,Appointment>();let writes=0,blocked=false,uncertain=false;
 const now=Date.parse('2026-10-01T15:00:00-03:00');
 const calendar:BookingCalendar={async ready(){},async get(id){return structuredClone(events.get(id)??null);},async occupied(start,end,exclude){return blocked?[{start,end}]:[...events.values()].filter(e=>e.id!==exclude&&Date.parse(e.start)<Date.parse(end)&&Date.parse(e.end)>Date.parse(start));},async write(value,_owner,create,etag){const old=events.get(value.id);if((create&&old)||(!create&&old?.etag!==etag))throw new AppError('booking_conflict',409);writes++;const event={...value,etag:'etag-'+writes};events.set(value.id,event);if(uncertain)throw new AppError('booking_uncertain',503);return event;}};
 const engine=new BookingEngine(storage,calendar,'org-A|agent|calendar',()=>now);
 const send=(message:string,contact='lead',request_id=randomUUID())=>engine.handle({message,contact,request_id},{name:'Eduardo'});
 return {storage,calendar,engine,events,send,now,writes:()=>writes,setBlocked(){blocked=true;},setUncertain(){uncertain=true;}};
}
test('create then change reason then reschedule preserves a single event and independent fields',async()=>{
 const f=fixture();assert.match((await f.send('Quero marcar uma consulta de dermatologia para amanhã às 15h'))!.reply,/confirmo/);assert.equal(f.writes(),0);
 assert.match((await f.send('confirmo'))!.reply,/confirmada/);const first=[...f.events.values()][0]!;assert.equal(first.service,'Dermatologia');
 assert.match((await f.send('Quero mudar o objetivo de dermatologia para retorno de cirurgia'))!.reply,/Alterar apenas o motivo/);assert.equal(f.writes(),1);
 await f.send('confirmo');const second=[...f.events.values()][0]!;assert.equal(second.id,first.id);assert.equal(second.service,'Retorno de cirurgia');assert.equal(second.start,first.start);
 assert.match((await f.send('Quero remarcar a consulta para 05/10/2026 às 16h'))!.reply,/confirmo/);await f.send('confirmo');
 const third=[...f.events.values()][0]!;assert.equal(third.id,first.id);assert.equal(third.service,'Retorno de cirurgia');assert.equal(third.start,'2026-10-05T16:00:00-03:00');assert.equal(f.events.size,1);assert.equal(f.writes(),3);
});
test('repeated confirmation, request replay and recreation do not duplicate',async()=>{
 const f=fixture();await f.send('Agendar consulta dermatológica para amanhã às 15h');const id=randomUUID();const a=await f.send('confirmo','lead',id);const b=await f.send('confirmo','lead',id);assert.deepEqual(a,b);assert.equal(f.writes(),1);
 const reboot=new BookingEngine(f.storage,f.calendar,'org-A|agent|calendar',()=>f.now);const reply=await reboot.handle({request_id:randomUUID(),contact:'lead',message:'confirmo'},{});assert.match(reply!.reply,/Não há uma proposta/);assert.equal(f.events.size,1);
});
test('rejects occupied slot on confirmation and never changes existing event',async()=>{
 const f=fixture();await f.send('Agendar consulta de dermatologia para amanhã às 15h');f.setBlocked();assert.match((await f.send('confirmo'))!.reply,/ficou ocupado/);assert.equal(f.writes(),0);
});
test('external edit invalidates proposal through ETag',async()=>{
 const f=fixture();await f.send('Agendar consulta dermatologia para amanhã às 15h');await f.send('confirmo');await f.send('Alterar o motivo para retorno de cirurgia');const a=[...f.events.values()][0]!;a.etag='external';assert.match((await f.send('confirmo'))!.reply,/fora desta conversa/);assert.equal(f.writes(),1);
});
test('write timeout reconciles persisted operation after recreation without writing again',async()=>{
 const f=fixture();await f.send('Agendar consulta dermatologia para amanhã às 15h');f.setUncertain();await assert.rejects(f.send('confirmo'),/booking_uncertain/);
 const reboot=new BookingEngine(f.storage,f.calendar,'org-A|agent|calendar',()=>f.now);const reply=await reboot.handle({request_id:randomUUID(),contact:'lead',message:'minha consulta'},{});assert.match(reply!.reply,/confirmada/);assert.equal(f.writes(),1);assert.equal(f.events.size,1);
});
test('tenant/contact isolation and ambiguous multi-action requests cannot modify appointment',async()=>{
 const f=fixture();await f.send('Agendar consulta dermatologia para amanhã às 15h');await f.send('confirmo');
 assert.match((await f.send('remarcar para 05/10/2026 às 15h','other'))!.reply,/Não há consulta/);
 const other=new BookingEngine(f.storage,f.calendar,'org-B|agent|calendar',()=>f.now);assert.equal(await other.handle({request_id:randomUUID(),contact:'lead',message:'minha consulta'},{}),null);
 await f.send('alterar o motivo para retorno de cirurgia e remarcar para amanhã às 16h');assert.equal(f.writes(),1);assert.equal([...f.events.values()][0]!.service,'Dermatologia');
});
test('date parser and slot rules respect Sao Paulo, boundaries and invalid dates',()=>{
 const now=Date.parse('2026-10-02T01:00:00Z');assert.equal(appointmentTime('amanhã às 15h',now)?.day,'2026-10-02');assert.equal(appointmentTime('2026-02-30 às 15h',now),null);
 assert.equal(allowedTime('2026-10-03T15:00:00-03:00',now),false);assert.equal(allowedTime('2026-10-02T17:30:00-03:00',now),true);assert.equal(allowedTime('2026-10-02T18:00:00-03:00',now),false);
});
test('core enforces handoff before booking tool and writes tool response to history',async()=>{
 let calls=0,reply='';const repo={async begin(){return {status:'pending',run_id:randomUUID(),ai_enabled:true};},async booking(){calls++;return {reply:'Proposta: confirme'};},async finish(_run:string,text:string){reply=text;},async fail(){}};
 const provider={async complete(){throw Error('must not call model');}};
 await respond({request_id:randomUUID(),contact:'lead',message:'quero atendente'},repo,provider);assert.equal(calls,0);
 await respond({request_id:randomUUID(),contact:'lead',message:'agendar consulta'},repo,provider);assert.equal(calls,1);assert.equal(reply,'Proposta: confirme');
});
test('discard and expired confirmations never write; date-only input offers free options',async()=>{
 const f=fixture();await f.send('Agendar consulta dermatologia para amanhã às 15h');assert.match((await f.send('não'))!.reply,/descartada/);await f.send('confirmo');assert.equal(f.writes(),0);
 const options=await f.send('Agendar consulta dermatologia para amanhã');assert.match(options!.reply,/Horários disponíveis/);assert.equal(f.writes(),0);
 await f.send('amanhã às 15h');const expired=new BookingEngine(f.storage,f.calendar,'org-A|agent|calendar',()=>f.now+11*60000);
 assert.match((await expired.handle({request_id:randomUUID(),contact:'lead',message:'confirmo'},{}))!.reply,/expirou/);assert.equal(f.writes(),0);
});
test('unresolved write uncertainty never repeats an external mutation',async()=>{
 const f=fixture();await f.send('Agendar consulta dermatologia para amanhã às 15h');f.setUncertain();await assert.rejects(f.send('confirmo'));f.events.clear();
 const unresolved=await f.send('confirmo');assert.match(unresolved!.reply,/resultado incerto/);assert.equal(unresolved!.state,'handoff');assert.equal(f.writes(),1);
});

test('notification hook runs only after confirmed creation and is replay safe',async()=>{
 const f=fixture();const notices:string[]=[];f.calendar.confirmed=async a=>{assert.ok(f.events.has(a.id));notices.push(a.operation);};
 await f.send('Agendar consulta dermatológica para amanhã às 15h');assert.equal(notices.length,0);
 const id=randomUUID();await f.send('confirmo','lead',id);await f.send('confirmo','lead',id);assert.equal(notices.length,1);
 await f.send('alterar o motivo para retorno de cirurgia');await f.send('confirmo');assert.equal(notices.length,1);
 const g=fixture();g.calendar.confirmed=async()=>{throw Error('must not notify unavailable slot');};
 await g.send('Agendar consulta dermatológica para amanhã às 15h');g.setBlocked();await g.send('confirmo');assert.equal(g.writes(),0);
});

test('an expired uncertain create absent from the unchanged primary calendar gets a fresh proposal, never another write',async()=>{
 const {clinicConfig}=await import('../src/clinic-config.ts');
 const st=new Store(),clinic=clinicConfig(undefined,'calendar');let now=Date.parse('2026-10-01T10:00:00-03:00'),writes=0;
 const calendar:BookingCalendar={async ready(){},async get(){return null;},async occupied(){return [];},async write(){writes++;throw new AppError('booking_uncertain',503);}};
 const engine=new BookingEngine(st,calendar,JSON.stringify(['org','agent','calendar']),()=>now,{clinic,ownerContact:'patient-qa'}),contact='web-'+randomUUID()+'-'+randomUUID();
 const input=(message:string)=>({request_id:randomUUID(),contact,message});
 const proposal=await engine.handle(input('agendar'),{name:'QA'},{action:'create',service:'Dermatologia',day:'2026-10-02',time:'15:00',professional:clinic.professionals[0]!.id});assert.match(proposal!.reply,/Posso confirmar/);
 await assert.rejects(engine.handle(input('sim'),{name:'QA'},{action:'confirm'}),/booking_uncertain/);assert.equal(writes,1);
 now+=12*60000;const reconciled=await engine.handle(input('minha consulta'),{name:'QA'},{action:'list'});assert.match(reconciled!.reply,/conferência não encontrou/);assert.match(reconciled!.reply,/nova confirmação/);assert.equal(writes,1);assert.ok(![...st.data.keys()].some(k=>k.startsWith('booking-operation:')));
});
test('revoking a website session before calendar dispatch clears the proposal and never creates an uncertain replay',async()=>{
 const f=fixture(),write=f.calendar.write;
 await f.send('Agendar consulta de dermatologia para amanhã às 15h');
 f.calendar.write=async()=>{throw new AppError('widget_session_revoked',403);};
 await assert.rejects(()=>f.send('confirmo'),(e:unknown)=>e instanceof AppError&&e.code==='widget_session_revoked');
 assert.equal(f.events.size,0);assert.equal(f.writes(),0);
 f.calendar.write=write;
 assert.match((await f.send('confirmo'))!.reply,/Não há uma proposta/);
 await f.send('Agendar consulta de dermatologia para amanhã às 15h');await f.send('confirmo');assert.equal(f.events.size,1);assert.equal(f.writes(),1);
});

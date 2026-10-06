import {test} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {Secretary,normalizePhone,phoneEvidence,type Patient} from '../src/secretary.ts';
import {clinicConfig} from '../src/clinic-config.ts';
import {BookingEngine,type Appointment,type BookingCalendar} from '../src/booking.ts';
import type {Provider} from '../src/core.ts';
import {AppError,respond} from '../src/core.ts';
import type {CalendarStorage} from '../src/google-calendar.ts';
class Store implements CalendarStorage {
 data=new Map<string,unknown>();async get<T>(key:string){return structuredClone(this.data.get(key)) as T|undefined;}
 async put<T>(key:string,value:T){this.data.set(key,structuredClone(value));}async delete(key:string){return this.data.delete(key);}async setAlarm(){}
}
function fixture(multi=false,provider?:Provider){
 const store=new Store(),patients=new Map<string,Patient>(),events=new Map<string,Appointment>(),clinic=clinicConfig(undefined,'calendar-A');
 if(multi)clinic.professionals.push({id:'segundo',name:'Dra Teste',calendar_id:'calendar-B'});
 let writes=0,deletes=0,uncertainDelete=false,version=0;
 const calendar:BookingCalendar={async ready(){},async get(id,p){const a=events.get(id);if(a&&a.professional!==p)throw Error('wrong professional');return structuredClone(a??null);},async occupied(start,end,exclude,p){return [...events.values()].filter(a=>a.professional===p&&a.id!==exclude&&Date.parse(a.start)<Date.parse(end)&&Date.parse(a.end)>Date.parse(start));},async write(a,_owner,create,etag){if(!create&&events.get(a.id)?.etag!==etag)throw new AppError('booking_conflict');const current={...a,etag:String(++writes)};events.set(a.id,current);return current;},async remove(id,etag){assert.equal(events.get(id)?.etag,etag);deletes++;events.delete(id);if(uncertainDelete)throw new AppError('booking_uncertain',503);}};
 const repo={async patient(phone:string,name?:string,insurance?:boolean){if(!patients.has(phone)&&name)patients.set(phone,{id:randomUUID(),phone,name,insurance:insurance!});return patients.get(phone)??null;}};
 const secretary=new Secretary(store,repo,clinic,'tenant-A',provider?{provider,now:()=>Date.parse('2026-10-02T14:18:00-03:00'),context:(patient,contact)=>new BookingEngine(store,calendar,'tenant-A',()=>Date.parse('2026-10-02T14:18:00-03:00'),{clinic,ownerContact:patient.id}).context(contact)}:undefined);
 const send=(message:string,contact='conversation-A',request_id=randomUUID())=>secretary.handle({message,contact,request_id},{},version,async(patient,input,memory,reset)=>{const engine=new BookingEngine(store,calendar,'tenant-A',()=>Date.parse('2026-10-02T10:00:00-03:00'),{clinic,ownerContact:patient.id});if(reset)await engine.reset(contact);return engine.handle(input,memory);});
 const register=async(contact='conversation-A')=>{await send('Agendar consulta de Dermatologia para 05/10/2026 às 15h',contact);await send('11999990001',contact);await send('Meu nome é Paciente Teste',contact);return send('não',contact);};
 return {send,register,patients,events,store,calendar,clinic,writes:()=>writes,deletes:()=>deletes,timeoutDelete(){uncertainDelete=true;},resume(){version++;}};
}
test('secretary collects minimum fields, preserves original request, reuses patient across sessions',async()=>{
 const f=fixture();assert.match((await f.register()).reply,/confirm/);assert.equal(f.patients.size,1);assert.equal(f.writes(),0);
 const id=randomUUID();const first=await f.send('confirmo','conversation-A',id);assert.match(first.reply,/confirmada/);assert.deepEqual(await f.send('confirmo','conversation-A',id),first);assert.equal(f.writes(),1);
 assert.match((await f.send('minhas consultas','conversation-B')).reply,/telefone/);
 assert.match((await f.send('+55 (11) 99999-0001','conversation-B')).reply,/Encontrei/);
 assert.match((await f.send('sim','conversation-B')).reply,/Dermatologia/);assert.equal(f.patients.size,1);assert.equal(f.events.size,1);
});
test('multiple appointments require explicit selection; reason, date and cancel are separate actions',async()=>{
 const f=fixture();await f.register();await f.send('confirmo');const original=[...f.events.values()][0]!;
 await f.send('Agendar consulta de Retorno de cirurgia para 06/10/2026 às 16h');await f.send('confirmo');assert.equal(f.events.size,2);
 assert.match((await f.send('alterar o motivo para retorno de cirurgia')).reply,/Qual consulta/);await f.send('1');await f.send('confirmo');
 assert.equal(f.events.get(original.id)!.service,'Retorno de cirurgia');assert.equal(f.events.get(original.id)!.start,original.start);
 assert.match((await f.send('remarcar para 07/10/2026 às 14h')).reply,/Qual consulta/);await f.send('2');await f.send('confirmo');
 assert.equal(f.events.get(original.id)!.start,'2026-10-07T14:00:00-03:00');assert.equal(f.events.get(original.id)!.service,'Retorno de cirurgia');
 assert.match((await f.send('cancelar consulta')).reply,/Qual consulta/);await f.send('2');assert.equal(f.deletes(),0);await f.send('não');assert.equal(f.events.size,2);
 await f.send('cancelar consulta');await f.send('2');await f.send('confirmo');assert.equal(f.events.has(original.id),false);assert.equal(f.events.size,1);await f.send('confirmo');assert.equal(f.deletes(),1);
});
test('cancellation timeout reconciles missing event without another delete',async()=>{
 const f=fixture();await f.register();await f.send('confirmo');await f.send('cancelar consulta');f.timeoutDelete();await assert.rejects(f.send('confirmo'),/booking_uncertain/);
 assert.match((await f.send('minhas consultas')).reply,/Cancelamento confirmado/);assert.equal(f.deletes(),1);assert.equal(f.events.size,0);
});
test('handoff revision invalidates old proposal even after greeting; other conversation cannot confirm it',async()=>{
 const f=fixture();await f.register();f.resume();await f.send('oi');assert.match((await f.send('confirmo')).reply,/Não há uma proposta/);assert.equal(f.writes(),0);
 await f.send('Agendar consulta de Dermatologia para 05/10/2026 às 15h');await f.send('minhas consultas','B');await f.send('11999990001','B');await f.send('sim','B');
 assert.match((await f.send('confirmo','B')).reply,/Não há uma proposta/);assert.equal(f.writes(),0);
});
test('multiple professionals have independent availability and explicit choice',async()=>{
 const f=fixture(true);assert.match((await f.register()).reply,/Qual profissional/);await f.send('principal');await f.send('confirmo');
 await f.send('Agendar consulta de Dermatologia para 05/10/2026 às 15h');await f.send('segundo');await f.send('confirmo');assert.equal(f.events.size,2);assert.equal(new Set([...f.events.values()].map(a=>a.professional)).size,2);
});
test('date-only follow-up accepts bare time; custom hours reject closed days',async()=>{
 const f=fixture();await f.register();await f.send('não');await f.send('agendar consulta de dermatologia para 06/10/2026');assert.match((await f.send('15h')).reply,/confirm/);
 f.clinic.hours.weekdays=[1];assert.match((await f.send('confirmo')).reply,/regras/);assert.equal(f.writes(),0);
});
test('phone validation and trusted configuration fail closed',()=>{
 assert.equal(normalizePhone('(11) 99999-0001'),'5511999990001');assert.equal(normalizePhone('5511999990001'),'5511999990001');assert.equal(normalizePhone('11999990001 e cancelar consulta'),null);
 assert.throws(()=>clinicConfig('{"name":"unsafe"}','calendar'),/clinic_configuration_invalid/);
});
test('clinical questions pause before secretary tools and model',async()=>{
 let calls=0,state='';const repo={playgroundSecretary:true,async begin(){return {status:'pending',run_id:randomUUID(),ai_enabled:true};},async booking(){calls++;return {reply:'wrong'};},async finish(_r:string,_text:string,s:string){state=s;},async fail(){}};
 await respond({message:'Posso tomar um medicamento?',contact:'web-test',request_id:randomUUID()},repo,{async complete(){throw Error('LLM called');}});assert.equal(calls,0);assert.equal(state,'handoff');
});

test('removed services cannot be selected through legacy aliases',async()=>{
 const f=fixture();f.clinic.services=['Dermatologia'];await f.register();await f.send('confirmo');
 assert.match((await f.send('alterar o motivo para retorno de cirurgia')).reply,/Escolha um único motivo: Dermatologia/);await f.send('confirmo');assert.equal(f.writes(),1);assert.equal([...f.events.values()][0]!.service,'Dermatologia');
});

test('reported conversation stays on track and free language changes only the intended fields',async()=>{
 let calls=0;const provider:Provider={async complete(messages){calls++;const input=messages.at(-1)!.content;const data=input.includes('transfere')?{intent:'move',date:'quarta',time:'16h'}:{intent:'cancel'};return {text:JSON.stringify(data),model:'mock',usage:{}};}};
 const f=fixture(false,provider);let ready=0;f.calendar.ready=async()=>{ready++;};
 await f.send('Quero marcar uma consulta.');await f.send('53999990001');await f.send('Eduardo');
 assert.match((await f.send('Não')).reply,/Qual atendimento/);assert.equal(ready,0);
 assert.match((await f.send('Geral')).reply,/data e horário/);
 assert.match((await f.send('agendar')).reply,/data e horário/);
 assert.match((await f.send('depois de amanhã as 15h30')).reply,/domingo/);assert.equal(f.writes(),0);assert.equal(ready,0);
 await f.send('segunda às 15h30');await f.send('sim, pode marcar');const a=[...f.events.values()][0]!;assert.match(a.start,/2026-10-05T15:30/);assert.equal(a.service,'Clínica geral');
 assert.match((await f.send('transfere pra quarta às 16h, por favor')).reply,/confirm/);assert.equal(f.writes(),1);await f.send('pode confirmar');
 assert.equal(f.events.get(a.id)!.service,'Clínica geral');assert.match(f.events.get(a.id)!.start,/2026-10-07T16:00/);
 await f.send('não vou mais, tira minha consulta da agenda');assert.equal(f.deletes(),0);await f.send('pode cancelar');assert.equal(f.deletes(),1);assert.equal(calls,2);
});

test('ambiguous change cannot later confirm an old proposal',async()=>{
 const f=fixture(false,{async complete(){return {text:'{"intent":"confirm"}',model:'bad-classifier',usage:{}};}});
 await f.register();assert.match((await f.send('pode ser, mas quero outro dia')).reply,/novo resumo/);
 await f.send('sim');assert.equal(f.writes(),0);
});



test('volunteered symptoms and administrative childcare questions reach secretary; clinical advice and emergency do not',async()=>{
 let calls=0;const repo={playgroundSecretary:true,async begin(){return {status:'pending',run_id:randomUUID(),ai_enabled:true};},async booking(){calls++;return {reply:'administrativo'};},async finish(){},async fail(){}};
 const provider:Provider={async complete(){throw Error('unexpected model');}};
 for(const message of ['Estou com dor de dente','Meu filho está com dor de dente, você atende pediatria?'])assert.equal((await respond({message,contact:'web-test',request_id:randomUUID()},repo,provider)).reply,'administrativo');
 assert.equal(calls,2);
 for(const message of ['Estou com dor, que remédio devo tomar?','Estou com dor e não consigo respirar'])assert.equal((await respond({message,contact:'web-test',request_id:randomUUID()},repo,provider)).state,'handoff');assert.equal(calls,2);
});

test('phone parser accepts narrated DDD and number labels while rejecting incomplete or compound input',()=>{
 for(const text of ['ddd 51 numero 99999-0001','DDD: 51, número: 99999-0001','meu whatsapp é ddd 51 numero 99999-0001','meu telefone é (51) 99999-0001','+55 (51) 99999-0001']){
  assert.equal(normalizePhone(text),'5551999990001',text);
 }
 for(const text of ['ddd 51 numero 99999','99999-0001','51 numero 99999-0001 e cancelar','2026-10-09','dia 09.10 às 15h30'])assert.equal(normalizePhone(text),null,text);
 assert.deepEqual(phoneEvidence('meu whatsapp é ddd 51 numero 99999-0001 e vou pagar particular'),{phone:'5551999990001',explicit:true});
 for(const text of ['CPF 51999990001','não é 51999990001','fone antigo 51999990001','telefone 51999990001 ou telefone 51999990002'])assert.equal(phoneEvidence(text),null,text);
});

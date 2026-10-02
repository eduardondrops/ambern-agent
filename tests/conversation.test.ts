import {test} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {ConversationalSecretary,planTurn,speak,type TurnContext} from '../src/conversation.ts';
import {BookingEngine,type Appointment,type BookingCalendar} from '../src/booking.ts';
import {clinicConfig} from '../src/clinic-config.ts';
import {AppError,type Message,type Provider} from '../src/core.ts';
import type {Patient} from '../src/secretary.ts';
const now=()=>Date.parse('2026-10-02T14:00:00-03:00');
function fixture(){
 const data=new Map<string,unknown>(),patients=new Map<string,Patient>(),events=new Map<string,Appointment>(),plans=new Map<string,unknown>(),prompts:Message[][]=[];
 const storage={async get<T>(k:string){return structuredClone(data.get(k)) as T|undefined;},async put<T>(k:string,v:T){data.set(k,structuredClone(v));},async delete(k:string){return data.delete(k);},async setAlarm(){}};
 let writes=0,deletes=0,reads=0,version=0,unavailable=false;
 const calendar:BookingCalendar={async ready(){if(unavailable)throw new AppError('calendar_write_scope_required',409);},async get(id){return structuredClone(events.get(id)??null);},async occupied(a,b,exclude){reads++;return [...events.values()].filter(e=>e.id!==exclude&&Date.parse(e.start)<Date.parse(b)&&Date.parse(e.end)>Date.parse(a));},async write(a){const e={...a,etag:'v'+(++writes)};events.set(e.id,e);return e;},async remove(id){deletes++;events.delete(id);}};
 const provider:Provider={async complete(messages){prompts.push(messages);const user=messages.filter(m=>m.role==='user').at(-1)!.content;const last=messages.at(-1)!;return {text:JSON.stringify(last.role==='system'?{reply:JSON.parse(last.content).base}:plans.get(user)??{intent:'clarify'}),model:'mock',usage:{}};}};
 const clinic=clinicConfig(undefined,'test-calendar');
 const make=(patient:Patient)=>new BookingEngine(storage,calendar,'tenant',now,{clinic,ownerContact:patient.id});
 const secretary=new ConversationalSecretary(storage,{async patient(phone,name,insurance){if(!patients.has(phone)&&name)patients.set(phone,{id:randomUUID(),phone,name,insurance:insurance!});return patients.get(phone)??null;}},clinic,'tenant',provider,make,now);
 const send=(message:string,plan?:unknown,contact='session',request_id=randomUUID())=>{if(plan){const p=plan as Record<string,unknown>;for(const k of ['service','insurance','professional','period'])if(p[k]!==undefined)p[k+'_text']=message;plans.set(message,p);}return secretary.handle({message,contact,request_id},{},version);};
 const register=()=>send('Sou a Lia, 11999990001, particular. Quero geral na segunda às 15h.',{intent:'book',name:'Lia',phone:'11999990001',insurance:false,service:'Clínica geral',date:'segunda',time:'15h'});
 return {send,register,events,patients,prompts,writes:()=>writes,deletes:()=>deletes,reads:()=>reads,unavailable(v:boolean){unavailable=v;},resume(){version++;}};
}
test('natural multi-field intake creates a proposal in one turn, history keeps original wording, mutations need explicit consent',async()=>{
 const f=fixture();assert.match((await f.register()).reply,/Posso confirmar/);assert.equal(f.patients.size,1);assert.equal(f.writes(),0);
 const id=randomUUID();const result=await f.send('sim, pode marcar por favor',undefined,'session',id);assert.match(result.reply,/confirmada/);assert.equal(f.writes(),1);assert.deepEqual(await f.send('sim, pode marcar por favor',undefined,'session',id),result);
 await f.send('e vcs abrem cedo?',{intent:'info',topic:'hours'});
 assert.ok(f.prompts.some(p=>p.some(m=>m.role==='user'&&m.content.startsWith('Sou a Lia'))));assert.equal(f.writes(),1);
});
test('out of order intake and an unrelated question preserve service and corrected date without recollecting fields',async()=>{
 const f=fixture();assert.match((await f.send('qria marcar geral segunda às 15h, sou Ana',{intent:'book',name:'Ana',service:'Clínica geral',date:'segunda',time:'15h'})).reply,/telefone/);
 assert.match((await f.send('antes, qual o expediente?',{intent:'info',topic:'hours'})).reply,/08:00/);
 await f.send('pensando melhor terça às 16h, e vai ser particular',{intent:'answer',date:'terça',time:'16h',insurance:false});
 const r=await f.send('11999990002');assert.match(r.reply,/06\/10\/2026.*16:00/);assert.doesNotMatch(r.reply,/nome|convênio/);await f.send('confirmo');
 const event=[...f.events.values()][0]!;assert.equal(event.name,'Ana');assert.equal(event.service,'Clínica geral');assert.equal(event.start,'2026-10-06T16:00:00-03:00');
});
test('reason and reschedule are independent actions and colloquial cancellation requires a proposal',async()=>{
 const f=fixture();await f.register();await f.send('confirmo');const original=structuredClone([...f.events.values()][0]!);
 await f.send('na vdd era retorno da cirurgia',{intent:'reason',service:'Retorno de cirurgia'});assert.equal(f.writes(),1);await f.send('pode confirmar');
 assert.equal(f.events.get(original.id)!.start,original.start);assert.equal(f.events.get(original.id)!.service,'Retorno de cirurgia');
 await f.send('terça fico livre às quatro da tarde, podemos mudar?',{intent:'move',date:'terça',time:'quatro da tarde'});await f.send('pode confirmar');assert.equal(f.events.size,1);assert.equal(f.events.get(original.id)!.start,'2026-10-06T16:00:00-03:00');assert.equal(f.events.get(original.id)!.service,'Retorno de cirurgia');
 await f.send('não vou mais, tira minha consulta',{intent:'cancel'});assert.equal(f.deletes(),0);await f.send('pode cancelar, obrigado');assert.equal(f.deletes(),1);
});
test('changing several draft fields together preserves identity and produces a fresh proposal',async()=>{
 const f=fixture();await f.register();await f.send('melhor retorno na terça às 16h',{intent:'answer',service:'Retorno de cirurgia',date:'terça',time:'16h'});await f.send('confirmo');
 const a=[...f.events.values()][0]!;assert.equal(a.service,'Retorno de cirurgia');assert.equal(a.start,'2026-10-06T16:00:00-03:00');assert.equal(a.name,'Lia');
});
test('day and afternoon preference offer actual free slots; second option references server data',async()=>{
 const f=fixture();await f.send('Lia, 11999990001, particular, geral segunda à tarde',{intent:'book',name:'Lia',phone:'11999990001',insurance:false,service:'Clínica geral',date:'segunda',period:'afternoon'});
 assert.equal(f.reads(),1);const reply=await f.send('o segundo fica bom',{intent:'answer',slot:2});assert.match(reply.reply,/12:30/);assert.equal(f.writes(),0);await f.send('confirmo');assert.match([...f.events.values()][0]!.start,/T12:30/);
});
test('ambiguous or conditional confirmation invalidates old proposal, including corrections inside an informational question',async()=>{
 const f=fixture();await f.register();await f.send('pode ser mas outro dia',{intent:'confirm'});await f.send('sim');assert.equal(f.writes(),0);
 await f.send('segunda às 15h',{intent:'answer',date:'segunda',time:'15h'});
 await f.send('terça então; antes, quais médicos?',{intent:'info',topic:'professionals',date:'terça'});assert.equal(f.writes(),0);
 const proposal=await f.send('sim');assert.match(proposal.reply,/06\/10/);assert.equal(f.writes(),0);await f.send('sim');assert.equal(f.writes(),1);
});
test('calendar permission failure preserves intake and retry does not create a second patient',async()=>{
 const f=fixture();f.unavailable(true);await assert.rejects(f.register(),/calendar_write_scope_required/);assert.equal(f.patients.size,1);f.unavailable(false);
 assert.match((await f.send('podemos continuar?',{intent:'answer'})).reply,/Posso confirmar/);assert.equal(f.patients.size,1);assert.equal(f.writes(),0);
});
test('handoff resume invalidates proposal and another session cannot consent to it',async()=>{
 const f=fixture();await f.register();f.resume();await f.send('oi',{intent:'greeting'});await f.send('sim');assert.equal(f.writes(),0);
 await f.send('quero marcar de novo segunda às 15h',{intent:'book',service:'Clínica geral',date:'segunda',time:'15h'});
 await f.send('minhas consultas',{intent:'list'},'B');await f.send('11999990001',undefined,'B');await f.send('sim',undefined,'B');await f.send('sim',undefined,'B');assert.equal(f.writes(),0);
});
test('malformed model data, invented values and unknown fields cannot execute tools',async()=>{
 const c:TurnContext={history:[],intake:{},request:{},clinic:clinicConfig(undefined,'calendar')};
 for(const raw of [{intent:'book',service:'Neurologia',service_text:'pensar'},{intent:'answer',calendar_id:'other'},{intent:'confirm'},{intent:'answer',slot:2}]){
  const result=await planTurn('preciso pensar melhor',c,{async complete(){return {text:JSON.stringify(raw),model:'mock',usage:{}};}},now());assert.equal(result.intent,'clarify');
 }
});
test('generated conversational wording cannot invent successful booking or price; fallback does not fail the turn',async()=>{
 for(const raw of ['{"reply":"Consulta confirmada para você!"}','{"reply":"O valor é 500 reais."}','not json'])assert.equal(await speak('Qual é seu telefone com DDD?','phone','oi',[],{async complete(){return {text:raw,model:'mock',usage:{}};}}),'Qual é seu telefone com DDD?');
});

test('noisy historical fields do not discard an informational question; consent and insurance are not inferred',async()=>{
 const c:TurnContext={history:[],intake:{name:'Caio'},request:{service:'Avaliação bucomaxilofacial'},clinic:clinicConfig(undefined,'calendar')};
 const p:Provider={async complete(){return {text:JSON.stringify({intent:'info',topic:'hours',faq:2,name:'Caio',insurance:false,service:'Avaliação bucomaxilofacial',date:'2026-10-05',period:'afternoon',period_text:'tarde'}),model:'mock',usage:{}};}};
 const result=await planTurn('vcs funcionam que horas mesmo?',c,p,now());assert.deepEqual(result,{intent:'info',topic:'hours'});
});
test('normalized model dates are accepted only when local arithmetic proves the current phrase',async()=>{
 const c:TurnContext={history:[],intake:{},request:{},clinic:clinicConfig(undefined,'calendar')};
 const provider:Provider={async complete(){return {text:JSON.stringify({intent:'answer',date:'2026-10-06',time:'15:30'}),model:'mock',usage:{}};}};
 assert.deepEqual(await planTurn('pensando melhor terça às três e meia da tarde',c,provider,now()),{intent:'answer',day:'2026-10-06',time:'15:30'});
 assert.deepEqual(await planTurn('quero pensar melhor',c,provider,now()),{intent:'answer'});
});

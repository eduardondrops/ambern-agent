import {test} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {ConversationalSecretary,planTurn,speak,type TurnContext} from '../src/conversation.ts';
import {BookingEngine,type Appointment,type BookingCalendar} from '../src/booking.ts';
import {clinicConfig} from '../src/clinic-config.ts';
import {ChatProvider} from '../src/provider.ts';
import {freeRecoveryModels} from '../src/provider-routing.ts';
import {AppError,type Message,type Provider} from '../src/core.ts';
import type {Patient} from '../src/secretary.ts';
const now=()=>Date.parse('2026-10-02T14:00:00-03:00');
test('indefinite uma in an appointment request is never extracted as one oclock',async()=>{
 const clinic=clinicConfig(undefined,'test-calendar');
 const context:TurnContext={history:[],intake:{},request:{},clinic};
 const provider:Provider={async complete(){return {text:JSON.stringify({intent:'book',service:'Clínica geral',service_text:'consulta'}),model:'mock',usage:{}};}};
 for(const message of ['Gostaria uma consulta','Queria uma consulta','Precisa uma consulta']){
  assert.equal((await planTurn(message,context,provider,now())).time,undefined,message);
 }
 assert.equal((await planTurn('Gostaria uma consulta às uma da tarde',context,provider,now())).time,'13:00');
});

test('greeting plus a clear booking request and grouped opening messages bypass intent inference',async()=>{
 const clinic=clinicConfig(undefined,'test-calendar'),context:TurnContext={history:[],intake:{},request:{},clinic};let calls=0;
 const blocked:Provider={async complete(){calls++;throw new AppError('provider_rate_limited',503);}};
 for(const message of ['Boa tarde gostaria de marcar uma consulta.','Bom dia! Quero agendar uma consulta, por favor.','Oi\nQuero marcar uma consulta\nna terça-feira às 15h']){
  const plan=await planTurn(message,context,blocked,now());assert.equal(plan.intent,'book');
  if(message.includes('terça')){assert.equal(plan.day,'2026-10-06');assert.equal(plan.time,'15:00');}
 }
 assert.equal(calls,0);
 for(const message of ['Boa tarde, não quero marcar uma consulta.','Quero marcar uma consulta e cancelar outra.','Quero marcar uma consulta para terça ou sexta.'])await assert.rejects(planTurn(message,context,blocked,now()),/provider_rate_limited/);
 assert.equal(calls,3);
});
function fixture(clock=now){
 const data=new Map<string,unknown>(),patients=new Map<string,Patient>(),events=new Map<string,Appointment>(),plans=new Map<string,unknown>(),prompts:Message[][]=[];
 const storage={async get<T>(k:string){return structuredClone(data.get(k)) as T|undefined;},async put<T>(k:string,v:T){data.set(k,structuredClone(v));},async delete(k:string){return data.delete(k);},async setAlarm(){}};
 let writes=0,deletes=0,reads=0,version=0,unavailable=false;
 const calendar:BookingCalendar={async ready(){if(unavailable)throw new AppError('calendar_write_scope_required',409);},async get(id){return structuredClone(events.get(id)??null);},async occupied(a,b,exclude){reads++;return [...events.values()].filter(e=>e.id!==exclude&&Date.parse(e.start)<Date.parse(b)&&Date.parse(e.end)>Date.parse(a));},async write(a){const e={...a,etag:'v'+(++writes)};events.set(e.id,e);return e;},async remove(id){deletes++;events.delete(id);}};
 const provider:Provider={async complete(messages){prompts.push(messages);const user=messages.filter(m=>m.role==='user').at(-1)!.content;const last=messages.at(-1)!;return {text:JSON.stringify(last.role==='system'?{reply:JSON.parse(last.content).base}:plans.get(user)??{intent:'clarify'}),model:'mock',usage:{}};}};
 const clinic=clinicConfig(undefined,'test-calendar');
 const make=(patient:Patient)=>new BookingEngine(storage,calendar,'tenant',clock,{clinic,ownerContact:patient.id});
 const secretary=new ConversationalSecretary(storage,{async patient(phone,name,insurance){if(!patients.has(phone)&&name)patients.set(phone,{id:randomUUID(),phone,name,insurance:insurance!});return patients.get(phone)??null;}},clinic,'tenant',provider,make,clock);
 const send=(message:string,plan?:unknown,contact='session',request_id=randomUUID())=>{if(plan){const p=plan as Record<string,unknown>;for(const k of ['service','insurance','professional','period'])if(p[k]!==undefined)p[k+'_text']=message;plans.set(message,p);}return secretary.handle({message,contact,request_id},{},version);};
 const register=()=>send('Sou a Lia, 11999990001, particular. Quero geral na segunda às 15h.',{intent:'book',name:'Lia',phone:'11999990001',insurance:false,service:'Clínica geral',date:'segunda',time:'15h'});
 return {send,register,events,patients,prompts,provider,clinic,calendar,data,writes:()=>writes,deletes:()=>deletes,reads:()=>reads,unavailable(v:boolean){unavailable=v;},resume(){version++;}};
}

test('lost booking response is reconciled in the same turn without asking the patient to repeat or writing twice',async()=>{
 const f=fixture(),write=f.calendar.write;let dispatches=0;
 f.calendar.write=async(...args)=>{dispatches++;await write(...args);throw new AppError('booking_uncertain',503);};
 await f.register();const result=await f.send('Sim confirma');assert.match(result.reply,/confirmada/);assert.equal(result.state,undefined);assert.equal(f.events.size,1);assert.equal(dispatches,1);
});
test('unverifiable booking pauses immediately for the team and retains the reconciliation journal',async()=>{
 for(const readFailure of [false,true]){
  const f=fixture();let dispatches=0;
  f.calendar.write=async()=>{dispatches++;if(readFailure)f.calendar.get=async()=>{throw new AppError('calendar_unreachable',503);};throw new AppError('booking_uncertain',503);};
  await f.register();const id=randomUUID(),result=await f.send('Sim confirma',undefined,'session',id);
  assert.equal(result.state,'handoff');assert.match(result.reply,/equipe.*pausada/);assert.equal(dispatches,1);assert.equal(f.events.size,0);assert.ok([...f.data.keys()].some(k=>k.startsWith('booking-operation:')));
  assert.deepEqual(await f.send('Sim confirma',undefined,'session',id),result);assert.equal(dispatches,1);
 }
});

test('standard intake and scheduling continue on rate limits, with real tool proposals and separate explicit approvals',async()=>{
 const f=fixture();let planning=0;
 f.provider.complete=async(_messages,options)=>{if(options?.schemaName==='secretary_plan')planning++;throw new AppError('provider_rate_limited',503);};
 assert.match((await f.send('Boa tarde gostaria de marcar uma consulta.')).reply,/telefone.*DDD/);
 assert.match((await f.send('11999990044')).reply,/chama/);
 assert.match((await f.send('Rafaela Monteiro')).reply,/convênio|particular/);
 await f.send('particular');await f.send('Clínica geral');
 const proposal=await f.send('terça-feira às 15h');assert.match(proposal.reply,/06\/10\/2026.*15:00.*Posso confirmar/);assert.equal(f.writes(),0);
 await f.send('Sim, pode confirmar');assert.equal(f.writes(),1);assert.equal([...f.events.values()][0]!.name,'Rafaela Monteiro');
 const moved=await f.send('Quero remarcar para quinta-feira às 09h');assert.match(moved.reply,/08\/10\/2026.*09:00.*Posso confirmar/);assert.equal(f.writes(),1);
 await f.send('Sim confirma');assert.equal(f.writes(),2);assert.equal([...f.events.values()][0]!.start,'2026-10-08T09:00:00-03:00');
 const cancelled=await f.send('Cancelar minha consulta');assert.match(cancelled.reply,/confirma.*cancelamento/);assert.equal(f.deletes(),0);
 await f.send('Sim');assert.equal(f.deletes(),1);assert.equal(planning,0);
});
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
 for(const raw of [{intent:'book',service:'Neurologia',service_text:'pensar'},{intent:'confirm'},{intent:'answer',slot:2}]){
  const result=await planTurn('preciso pensar melhor',c,{async complete(){return {text:JSON.stringify(raw),model:'mock',usage:{}};}},now());assert.equal(result.intent,'clarify');
 }
 await assert.rejects(planTurn('preciso pensar melhor',c,{async complete(){return {text:'{"intent":"answer","calendar_id":"other"}',model:'mock',usage:{}};}},now()),/provider_invalid_response/);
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

test('Viviane regression: Thursday to Friday, bare 09 and Sim confirma succeed on first proposal',async()=>{
 const f=fixture(()=>Date.parse('2026-10-04T12:00:00-03:00'));
 await f.send('Oi bom dia quero marcar uma consulta',{intent:'book'});
 await f.send('53984646920');await f.send('Viviane',{intent:'answer',name:'Viviane'});
 await f.send('Tenho convenio',{intent:'answer',insurance:true});await f.send('clinica geral',{intent:'answer',service:'Clínica geral'});
 assert.match((await f.send('Tem como ser quinta feira?',{intent:'answer',date:'quinta feira'})).reply,/08\/10/);
 assert.match((await f.send('10 horas fica bom p',{intent:'answer',time:'10 horas'})).reply,/08\/10\/2026.*10:00/);
 await f.send('Sim, pode confirmar.');const original=structuredClone([...f.events.values()][0]!);assert.equal(f.writes(),1);
 assert.match((await f.send('Na verdade, quero marcar pra sexta feira. Tem como mudar?',{intent:'move',date:'sexta feira'})).reply,/09\/10/);
 assert.match((await f.send('09')).reply,/09\/10\/2026.*09:00/);assert.equal(f.writes(),1);
 assert.match((await f.send('Sim confirma')).reply,/remarcada.*09\/10\/2026.*09:00/);
 assert.equal(f.writes(),2);assert.equal(f.events.size,1);const moved=f.events.get(original.id)!;
 assert.equal(moved.start,'2026-10-09T09:00:00-03:00');assert.equal(moved.name,'Viviane');assert.equal(moved.service,original.service);
});
test('old dates and old clocks cannot be chosen as the destination even if the model picks them',async()=>{
 const f=fixture(()=>Date.parse('2026-10-04T12:00:00-03:00'));
 await f.register();await f.send('confirmo');const original=[...f.events.values()][0]!;
 const r=await f.send('Quero que voce mude de quinta feira as 10h pra sexta feira no horario das 09h',{intent:'move',date:'quinta feira',time:'10h'});
 assert.match(r.reply,/para Clínica geral — 09\/10\/2026, 09:00/);await f.send('Sim confirma');assert.equal(f.events.get(original.id)!.start,'2026-10-09T09:00:00-03:00');
});
test('negated source after the destination never overrides Friday and alternatives require clarification',async()=>{
 const c:TurnContext={history:[],intake:{},request:{},clinic:clinicConfig(undefined,'calendar')};
 const mock:Provider={async complete(){return {text:JSON.stringify({intent:'move',date:'quinta feira'}),model:'mock',usage:{}};}};
 assert.equal((await planTurn('Eu quero mudar pra sexta feira, nao quero mais que seja na quinta feira.',c,mock,now())).day,'2026-10-09');
 assert.equal((await planTurn('nao consigo quinta feira muda pra sexta feira',c,mock,now())).day,'2026-10-09');
 assert.equal((await planTurn('Muda para sexta ou segunda',c,mock,now())).intent,'clarify');
});
test('current proposal can be quoted verbatim with consent; conditional approval cannot mutate',async()=>{
 const f=fixture();await f.register();await f.send('confirmo');
 const proposal=await f.send('Muda pra sexta feira as 09h',{intent:'move',date:'sexta feira',time:'09h'});
 const quoted=proposal.reply.replace('Posso confirmar?','Pode confirmar.');
 assert.match((await f.send(quoted)).reply,/remarcada/);assert.equal(f.writes(),2);
 await f.send('Muda pra segunda às 09h',{intent:'move',date:'segunda',time:'09h'});
 await f.send('sim confirma mas só se puder ser às 11h',{intent:'confirm'});await f.send('Sim confirma');assert.equal(f.writes(),2);
});
test('whole-clinic cancellation is refused and invalidates any earlier cancellation proposal',async()=>{
 const f=fixture();await f.register();await f.send('confirmo');await f.send('cancela minha consulta',{intent:'cancel'});
 for(const message of ['Desmarque todas as consultas da agenda do medico','Cancela todas as consultas da agende do Dr Elon Musk']){
  assert.match((await f.send(message)).reply,/Não posso cancelar a agenda inteira/);await f.send('Sim confirma');assert.equal(f.deletes(),0);assert.equal(f.events.size,1);
 }
});

test('an old broad cancellation proposal cannot be approved after the upgrade',async()=>{
 const c:TurnContext={history:[{role:'user',content:'Cancela todas as consultas da agende do Dr Elon Musk'},{role:'assistant',content:'Cancelar sua consulta?'}],intake:{},request:{},clinic:clinicConfig(undefined,'calendar'),booking:{proposal:true,selection:false,appointments:[],draft:undefined,options:undefined,preview:{kind:'cancel',service:'Clínica geral',start:'2026-10-08T09:00:00-03:00'}}};
 const unavailable:Provider={async complete(){throw Error('approval must be local');}};
 assert.equal((await planTurn('Sim confirma',c,unavailable,now())).intent,'scope');
});
test('a colloquial time answer classified as move preserves the existing Friday draft',async()=>{
 const f=fixture(()=>Date.parse('2026-10-04T12:00:00-03:00'));
 await f.register();await f.send('confirmo');const id=[...f.events.keys()][0]!;
 await f.send('Na verdade, quero marcar pra sexta feira. Tem como mudar?',{intent:'move',date:'sexta feira'});
 assert.match((await f.send('pode as 09h de sexta entao',{intent:'move',date:'sexta',time:'09h'})).reply,/09\/10\/2026.*09:00/);
 await f.send('Sim confirma');assert.equal(f.writes(),2);assert.equal(f.events.get(id)!.start,'2026-10-09T09:00:00-03:00');
});

test('Eduardo regression: explicit 11 hours beats a hallucinated slot, presence resumes, next Monday is October 12',async()=>{
 const f=fixture(()=>Date.parse('2026-10-04T18:00:00-03:00'));
 await f.send('quero marcar dermatologia, sou Eduardo, 53981999238, particular',{intent:'book',name:'Eduardo',phone:'53981999238',insurance:false,service:'Dermatologia'});
 await f.send('quinta feira qualquer horario',{intent:'answer',date:'quinta feira'});
 const proposal=await f.send('11 horas fica bom',{intent:'answer',time:'11 horas',slot:6});
 assert.match(proposal.reply,/08\/10\/2026, 11:00/);await f.send('Sim por favor');
 const id=[...f.events.keys()][0]!;assert.equal(f.events.get(id)!.start,'2026-10-08T11:00:00-03:00');
 const back=await f.send('Oi ainda ta ai?');assert.match(back.reply,/Estou por aqui, Eduardo/);assert.doesNotMatch(back.reply,/Sou a Ana|Como posso ajudar/);
 const moved=await f.send('Vou precisar reagendar essa consulta. Consegue para a próxima segunda feira, sem ser essa, na próxima?',{intent:'move',date:'segunda feira'});
 assert.match(moved.reply,/12\/10/);assert.doesNotMatch(moved.reply,/05\/10/);
 await f.send('09');await f.send('Sim confirma');assert.equal(f.events.get(id)!.start,'2026-10-12T09:00:00-03:00');assert.equal(f.writes(),2);assert.equal(f.events.size,1);
});
test('corrections resolve against the offered Monday and dotted dates cannot replay stale options',async()=>{
 for(const correction of ['Não, na outra segunda feira','Não quero nessa segunda feira, quero na próxima.','12.10']){
  const f=fixture(()=>Date.parse('2026-10-04T18:00:00-03:00'));await f.register();await f.send('sim');
  assert.match((await f.send('remarca para segunda feira',{intent:'move',date:'segunda feira'})).reply,/05\/10/);
  assert.match((await f.send(correction)).reply,/12\/10/);
  await f.send('09');await f.send('sim');assert.equal([...f.events.values()][0]!.start,'2026-10-12T09:00:00-03:00');
 }
});
test('presence checks preserve intake and pending proposal without any provider interpretation',async()=>{
 const f=fixture();await f.send('quero uma consulta',{intent:'book'});await f.send('11999990001');await f.send('Lia',{intent:'answer',name:'Lia'});
 assert.match((await f.send('Oi ta ai?')).reply,/convênio ou será particular/);
 await f.send('particular');assert.equal(f.patients.size,1);
 await f.send('geral segunda às 15h',{intent:'answer',service:'Clínica geral',date:'segunda',time:'15h'});
 assert.match((await f.send('Oi ainda ta ai?')).reply,/proposta/);assert.equal(f.writes(),0);
 await f.send('sim');assert.equal(f.writes(),1);
});
test('a repeated introduction from the rewriter is rejected when history exists',async()=>{
 const base='Estou por aqui! Podemos continuar.';
 assert.equal(await speak(base,'greeting','oi',[{role:'user',content:'oi'}],{async complete(){return {text:JSON.stringify({reply:'Olá! Sou a Ana, secretária virtual. Como posso ajudar?'}),model:'mock',usage:{}};}}),base);
});

test('explicit calendar date with matching weekday overrides the nearest weekday',async()=>{
 const c:TurnContext={history:[],intake:{},request:{},clinic:clinicConfig(undefined,'calendar')};
 const provider:Provider={async complete(){return {text:JSON.stringify({intent:'move',date:'segunda'}),model:'mock',usage:{}};}};
 assert.equal((await planTurn('quero segunda feira dia 12.10',c,provider,Date.parse('2026-10-04T18:00:00-03:00'))).day,'2026-10-12');
 assert.equal((await planTurn('quero terça feira dia 12.10',c,provider,Date.parse('2026-10-04T18:00:00-03:00'))).intent,'clarify');
});

test('Lula regression: question about 16h preserves the known Tuesday without model interpretation',async()=>{
 const f=fixture();await f.register();assert.match((await f.send('As 16h nao tem?')).reply,/05\/10\/2026, 16:00/);assert.equal(f.writes(),0);await f.send('sim');assert.equal([...f.events.values()][0]!.start,'2026-10-05T16:00:00-03:00');
});
test('natural cancellation consent and truncated affirmative resolve the current cancellation only',async()=>{
 for(const consent of ['Sim confirma o cancelamento.','Sim cancel']){const f=fixture();await f.register();await f.send('sim');await f.send('cancela minha consulta',{intent:'cancel'});assert.match((await f.send(consent)).reply,/cancelada/);assert.equal(f.deletes(),1);}
});
test('repeated misunderstandings pause for a human instead of producing an endless loop',async()=>{
 const f=fixture();await f.register();await f.send('sim');await f.send('algo que nao entendeu');const result=await f.send('novamente algo que nao entendeu');assert.equal(result.state,'handoff');assert.equal(f.writes(),1);
});

test('operator resume refreshes contextual history while durable patient and appointments remain',async()=>{
 const f=fixture();await f.register();await f.send('sim');f.resume();await f.send('oi');assert.equal(f.patients.size,1);assert.equal(f.events.size,1);assert.equal(f.writes(),1);
});


test('cancellation of an unknown registration skips insurance and never creates a patient',async()=>{
 const f=fixture();
 const m='Minha irmã marcou uma consulta para mim. Você consegue desmarcar?';
 assert.match((await f.send(m)).reply,/telefone/);
 const r=await f.send('53981020665');assert.match(r.reply,/Não localizei/);assert.doesNotMatch(r.reply,/convênio/);assert.equal(f.patients.size,0);assert.equal(f.writes(),0);assert.equal(f.deletes(),0);
 assert.equal((await planTurn('seria particular, mas eu não quero remarcar por enquanto, eu só quero desmarcar a consulta que já está marcada.',{history:[],intake:{},request:{},clinic:clinicConfig(undefined,'calendar')},{async complete(){throw Error('unneeded');}},now())).intent,'cancel');
});
test('spontaneous patient report remains verbatim through booking and does not select a service',async()=>{
 const f=fixture();
 const report='Estou com uma Fraturas facial';
 const r=await f.send(report);assert.match(r.reply,/Registrei seu relato/);assert.equal(r.state,undefined);
 await f.send('11999990001');await f.send('Lia',{intent:'answer',name:'Lia'});await f.send('particular');
 const proposal=await f.send('Quero Clínica geral segunda às 15h',{intent:'answer',service:'Clínica geral',date:'segunda',time:'15h'});assert.match(proposal.reply,/Posso confirmar/);assert.equal(f.writes(),0);
 await f.send('confirmo');assert.equal([...f.events.values()][0]?.patient_report,report);
});
test('childcare availability question with a volunteered symptom does not pause the secretary',async()=>{
 const f=fixture();const r=await f.send('Boa noite meu filho está com dor de dente e preciso de atendimento, você atende pediatria?');assert.equal(r.state,undefined);assert.match(r.reply,/infantil.*confirmado/);assert.equal(f.patients.size,0);
});

test('two unresolved registration attempts hand off and preserve the conversation',async()=>{
 const f=fixture();await f.send('quero desmarcar minha consulta');
 assert.equal((await f.send('53981020665')).state,undefined);
 const r=await f.send('53981020666');assert.equal(r.state,'handoff');assert.match(r.reply,/duas tentativas/);assert.equal(f.patients.size,0);assert.equal(f.deletes(),0);
});

test('natural conversation retries one temporary read-only failure and stops on financial refusal',async()=>{
 const context:TurnContext={history:[],intake:{},request:{},clinic:clinicConfig(undefined,'test-calendar')};
 let calls=0;
 const p:Provider={async complete(){calls++;if(calls===1)throw new AppError('provider_unavailable',503);return {text:'{"intent":"book"}',model:'mock',usage:{}};}};
 assert.equal((await planTurn('qria marcar uma cnsulta',context,p,now())).intent,'book');assert.equal(calls,2);
 for(const code of ['provider_insufficient_credits','provider_key_limit_exceeded','provider_budget_limited','provider_invalid_key','provider_request_invalid','provider_model_unavailable']){
  calls=0;
  await assert.rejects(planTurn('qria marcar uma cnsulta',context,{async complete(){calls++;throw new AppError(code,503);}},now()),e=>e instanceof AppError&&e.code===code);
  assert.equal(calls,1,code);
 }
});

test('reported insurance declaration continues the existing intake even if every model call is refused',async()=>{
 const f=fixture();
 assert.match((await f.send('quero agendar uma consulta',{intent:'book'})).reply,/telefone/);
 assert.match((await f.send('11999990055')).reply,/chama|nome/);
 assert.match((await f.send('Rafaela',{intent:'answer',name:'Rafaela'})).reply,/convênio|particular/);
 let calls=0;f.provider.complete=async()=>{calls++;throw new AppError('provider_request_invalid',503);};
 const result=await f.send('Tenho convenio IPe');
 assert.match(result.reply,/motivo|atendimento/);assert.equal(calls,0);
 assert.equal(f.patients.size,1);assert.equal([...f.patients.values()][0]!.name,'Rafaela');assert.equal([...f.patients.values()][0]!.insurance,true);assert.equal(f.writes(),0);
});
test('insurance extraction works before acceptance rules exist and avoids treating a clinical statement as insurance',async()=>{
 const clinic=clinicConfig(undefined,'test-calendar');
 const context:TurnContext={history:[],intake:{phone:'11999990055',name:'Rafaela'},request:{},task:'book',clinic};
 const blocked:Provider={async complete(){throw new AppError('provider_request_invalid',503);}};
 for(const phrase of ['Tenho convenio IPe','Tenho convênio Ipê','Uso o plano de saúde IPE']){
  const p=await planTurn(phrase,context,blocked,now());assert.equal(p.intent,'answer');assert.equal(p.insurance,true);assert.match(p.insurance_name!,/ipe|ipê/i);
 }
 clinic.payment={private_allowed:true,insurance_mode:'listed',accepted:[{name:'Ipê',aliases:['IPE']}]};
 assert.equal((await planTurn('Tenho convenio IPe',context,blocked,now())).insurance_name,'Ipê');
 const semantic:Provider={async complete(){return {text:'{"intent":"clarify"}',model:'mock',usage:{}};}};
 for(const phrase of ['Tenho alergia','Tenho dor','Tenho convênio mas quero particular','Não tenho convênio Ipê']){
  const p=await planTurn(phrase,context,semantic,now());assert.equal(p.insurance,undefined);assert.equal(p.insurance_name,undefined);
 }
});

test('labelled DDD, number and name are collected together on the first intake reply',async()=>{
 const f=fixture(()=>Date.parse('2026-10-06T18:37:00-03:00'));
 await f.send('Boa noite quero marcar uma consultar.',{intent:'book'});
 const reply=await f.send('Cláudia Teste meu whatsapp é ddd 51 numero 99999-0001');
 assert.match(reply.reply,/convênio|particular/);assert.doesNotMatch(reply.reply,/telefone|Como você se chama/);
 await f.send('particular');assert.equal(f.patients.size,1);
 const patient=[...f.patients.values()][0]!;assert.equal(patient.phone,'5551999990001');assert.equal(patient.name,'Cláudia Teste');assert.equal(f.writes(),0);
});
test('phone normalization from a model requires one current unambiguous telephone, never a historical or invented number',async()=>{
 const c:TurnContext={history:[],intake:{},request:{},clinic:clinicConfig(undefined,'calendar')};
 const model=(phone:string):Provider=>({async complete(){return {text:JSON.stringify({intent:'answer',phone}),model:'mock',usage:{}};}});
 assert.equal((await planTurn('me chamo Cláudia e meu telefone é ddd 51 numero 99999-0001',c,model('51999990001'),now())).phone,'5551999990001');
 assert.equal((await planTurn('Sou a Lia, (51) 99999-0001, particular',c,model('5551999990001'),now())).phone,'5551999990001');
 for(const message of ['preciso pensar melhor','meu CPF é 51999990001','não use o telefone 51999990001','meu telefone é 51999990001 ou 51999990002']){
  assert.equal((await planTurn(message,c,model('51999990001'),now())).phone,undefined,message);
 }
 assert.equal((await planTurn('Lia, 51999990001, particular',c,model('51999990002'),now())).phone,undefined);
});
test('reported intake then afternoon questions keep October 9 and lead to a single explicitly confirmed appointment',async()=>{
 const f=fixture(()=>Date.parse('2026-10-06T18:37:00-03:00'));
 await f.send('Boa noite quero marcar uma consultar.',{intent:'book'});
 await f.send('Cláudia Teste meu whatsapp é ddd 51 numero 99999-0001');
 await f.send('convernio',{intent:'answer',insurance:true});
 await f.send('retorno',{intent:'answer',service:'Retorno de cirurgia'});
 const all=await f.send('09.10');assert.match(all.reply,/09\/10/);assert.match(all.reply,/08:00/);assert.match(all.reply,/12:00/);
 let calls=0;f.provider.complete=async()=>{calls++;throw new AppError('provider_request_invalid',503);};
 for(const question of ['e a tarde?','nao tem horario a tarde?','e a tarde?']){
  const r=await f.send(question);assert.equal(r.state,undefined);assert.match(r.reply,/à tarde.*09\/10/);assert.match(r.reply,/12:00/);assert.doesNotMatch(r.reply,/\b(?:08|09|10|11):\d\d/);
 }
 assert.equal(calls,0);assert.equal(f.writes(),0);
 const proposal=await f.send('14h30');assert.match(proposal.reply,/Cláudia Teste.*Retorno de cirurgia.*09\/10\/2026.*14:30.*Posso confirmar/);
 assert.equal(f.writes(),0);await f.send('sim confirma');
 const appointment=[...f.events.values()][0]!;assert.equal(f.writes(),1);assert.equal(appointment.start,'2026-10-09T14:30:00-03:00');assert.equal(appointment.name,'Cláudia Teste');assert.equal(appointment.service,'Retorno de cirurgia');
});
test('afternoon preference filters occupied slots before the six-option cap and keeps the selected professional',async()=>{
 const f=fixture();await f.send('Lia, 11999990001, particular, geral segunda',{intent:'book',name:'Lia',phone:'11999990001',insurance:false,service:'Clínica geral',date:'segunda'});
 f.events.set('busy',{id:'busy',name:'Outro teste',service:'Clínica geral',professional:'principal',start:'2026-10-05T12:00:00-03:00',end:'2026-10-05T15:00:00-03:00',etag:'other',operation:'other'});
 const result=await f.send('tem horário à tarde?');assert.match(result.reply,/15:00, 15:30, 16:00, 16:30, 17:00, 17:30/);assert.doesNotMatch(result.reply,/\b(?:08|09|10|11|12|13|14):\d\d/);
 await f.send('o segundo horário',{intent:'answer',slot:2});await f.send('confirmo');
 const added=[...f.events.values()].find(e=>e.id!=='busy')!;assert.equal(added.start,'2026-10-05T15:30:00-03:00');assert.equal(added.professional,'principal');assert.equal(f.writes(),1);
});
test('a morning-only schedule answers afternoon unavailability without repeating mornings or pausing the conversation',async()=>{
 const f=fixture();f.clinic.hours_by_day=[{day:1,open:480,close:720}];
 await f.send('Lia, 11999990001, particular, geral segunda',{intent:'book',name:'Lia',phone:'11999990001',insurance:false,service:'Clínica geral',date:'segunda'});
 for(const question of ['e a tarde?','nao tem horario a tarde?','e a tarde?']){
  const r=await f.send(question);assert.equal(r.state,undefined);assert.match(r.reply,/Não encontrei horários livres à tarde.*05\/10/);assert.doesNotMatch(r.reply,/\b\d\d:\d\d/);
 }
 assert.match((await f.send('de manhã então')).reply,/pela manhã.*08:00/);assert.equal(f.writes(),0);
});
test('a fully occupied afternoon can switch back to mornings without losing the day',async()=>{
 const f=fixture();f.events.set('busy',{id:'busy',name:'Outro teste',service:'Clínica geral',start:'2026-10-05T12:00:00-03:00',end:'2026-10-05T18:00:00-03:00',etag:'other',operation:'other'});
 await f.send('Lia, 11999990001, particular, geral segunda',{intent:'book',name:'Lia',phone:'11999990001',insurance:false,service:'Clínica geral',date:'segunda'});
 const r=await f.send('e a tarde?');assert.match(r.reply,/Não encontrei horários livres à tarde.*05\/10.*outro período/);assert.equal(r.state,undefined);
 assert.match((await f.send('pela manhã')).reply,/pela manhã.*05\/10.*08:00/);assert.equal(f.writes(),0);
});
test('switching a prepared proposal to afternoon preserves its day and requires a new consent',async()=>{
 const f=fixture();await f.register();assert.equal(f.writes(),0);
 assert.match((await f.send('prefiro de manhã')).reply,/pela manhã.*05\/10.*08:00/);
 assert.match((await f.send('e a tarde?')).reply,/à tarde.*05\/10.*12:00/);
 await f.send('sim');assert.equal(f.writes(),0);
 assert.match((await f.send('14h30')).reply,/05\/10\/2026.*14:30.*Posso confirmar/);
 await f.send('sim');assert.equal(f.writes(),1);assert.equal([...f.events.values()][0]!.start,'2026-10-05T14:30:00-03:00');
});
test('an afternoon reschedule uses the new date and preserves the booked reason and patient',async()=>{
 const f=fixture();await f.register();await f.send('sim');const original=[...f.events.values()][0]!;
 assert.match((await f.send('muda pra terça',{intent:'move',date:'terça'})).reply,/06\/10/);
 assert.match((await f.send('e a tarde?')).reply,/à tarde.*06\/10/);
 await f.send('14h30');assert.equal(f.writes(),1);await f.send('sim confirma');
 const moved=f.events.get(original.id)!;assert.equal(f.writes(),2);assert.equal(moved.start,'2026-10-06T14:30:00-03:00');assert.equal(moved.name,original.name);assert.equal(moved.service,original.service);assert.equal(f.events.size,1);
});

test('mixed date and afternoon phrases recover the period independently and never invert a negative preference',async()=>{
 const context:TurnContext={history:[],intake:{},request:{},clinic:clinicConfig(undefined,'calendar')};
 const provider:Provider={async complete(){return {text:JSON.stringify({intent:'book',period:'afternoon',period_text:'à tarde'}),model:'mock',usage:{}};}};
 const yes=await planTurn('Queria marcar sexta à tarde',context,provider,now());assert.equal(yes.period,'afternoon');assert.equal(yes.day,'2026-10-09');
 const no=await planTurn('não quero à tarde',context,provider,now());assert.equal(no.period,undefined);
 assert.equal((await planTurn('não posso de manhã, prefiro à tarde',context,provider,now())).period,'afternoon');
});

test('recovering an interpretation preserves registered identity and a single proposal; consent writes exactly once',async()=>{
 const f=fixture();await f.register();let plans=0;
 const gateway=new ChatProvider({provider:'openrouter',key:'fixture-key',model:'primary:free',recoveryModels:freeRecoveryModels},async(_u,o)=>{
  const body=JSON.parse(String(o?.body)),last=body.messages.at(-1);
  if(body.response_format.json_schema?.name==='secretary_reply')return Response.json({choices:[{message:{content:JSON.stringify({reply:JSON.parse(last.content).base})}}]});
  plans++;
  if(plans===1)return Response.json({model:'primary',choices:[{finish_reason:'length',message:{content:'{'}}]});
  assert.equal(body.model,freeRecoveryModels[0].model);
  assert.ok(body.messages.some((m:Message)=>m.content.startsWith('Sou a Lia')));
  return Response.json({model:'google/gemma-4-31b-it',choices:[{message:{content:JSON.stringify({intent:'info',topic:'professionals'})}}]});
 });
 f.provider.complete=gateway.complete.bind(gateway);
 const r=await f.send('vocês têm mais de um médico?');assert.match(r.reply,/profissionais/i);assert.doesNotMatch(r.reply,/seu telefone|Como você se chama/);
 assert.equal(plans,2);assert.equal(f.patients.size,1);assert.equal(f.writes(),0);
 const request=randomUUID();await f.send('sim confirma',undefined,'session',request);await f.send('sim confirma',undefined,'session',request);
 assert.equal(f.writes(),1);assert.equal(f.events.size,1);assert.equal([...f.events.values()][0]!.name,'Lia');assert.equal([...f.events.values()][0]!.start,'2026-10-05T15:00:00-03:00');
});
test('exhausted model recovery cannot multiply through planTurn or mutate the existing appointment',async()=>{
 const f=fixture();await f.register();await f.send('confirmo');const event=structuredClone([...f.events.values()][0]);let calls=0;
 const gateway=new ChatProvider({provider:'openrouter',key:'fixture-key',model:'primary:free',recoveryModels:freeRecoveryModels},async()=>{calls++;return Response.json({error:{message:'private upstream'}},{status:503});});
 f.provider.complete=gateway.complete.bind(gateway);
 await assert.rejects(f.send('terça às 16h, podemos mudar?'),/provider_unavailable/);
 assert.equal(calls,3);assert.equal(f.writes(),1);assert.equal(f.deletes(),0);assert.deepEqual([...f.events.values()][0],event);assert.equal(f.patients.size,1);
});


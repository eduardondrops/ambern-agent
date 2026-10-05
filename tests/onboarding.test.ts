import {test} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID,createHmac} from 'node:crypto';
import {ClinicSetup,setupIssues,setupSummary} from '../src/onboarding.ts';
import {clinicConfig,clinicHours,type ClinicConfig} from '../src/clinic-config.ts';
import {BookingEngine,type Appointment,type BookingCalendar} from '../src/booking.ts';
import {ConversationalSecretary,type TurnPlan} from '../src/conversation.ts';
import {OperationsService} from '../src/operations.ts';
import {GoogleCalendarConnection} from '../src/google-calendar.ts';
import {panelRoute} from '../src/panel.ts';
import type {Env} from '../src/worker.ts';
import type {Patient} from '../src/secretary.ts';
import type {Message,Provider} from '../src/core.ts';
function storage(){const data=new Map<string,unknown>();return {data,async get<T>(key:string){return structuredClone(data.get(key)) as T|undefined;},async put<T>(key:string,value:T){data.set(key,structuredClone(value));},async delete(key:string){return data.delete(key);},async setAlarm(){},async list<T>({prefix}:{prefix:string}){return new Map([...data].filter(([k])=>k.startsWith(prefix))) as Map<string,T>;}};}
const configured=():ClinicConfig=>({...clinicConfig(undefined,'existing-calendar'),assistant_name:'Ana',tone:'warm',service_details:[{name:'Clínica geral',duration_minutes:60,price:'R$ 250,00'}],payment:{private_allowed:true,insurance_mode:'listed',accepted:[{name:'Unimed',aliases:['Unimed Pelotas']},{name:'IPÊ',aliases:['IPE Saúde']}]},appointment_rules:{buffer_minutes:15,min_notice_minutes:30,horizon_days:90,cancel_notice_hours:24,move_notice_hours:24},reception:{ask_payment:true,reminders_24h:true,handoff_triggers:['reembolso']}});
test('incomplete drafts persist separately; review explains missing fields; publishing requires same reviewed revision',async()=>{
 const st=storage();let active=configured(),applied=0;st.data.set('tokens',{keep:true});st.data.set('appointments:patient',[{id:'keep'}]);const setup=new ClinicSetup(st,'existing-calendar',async()=>active,async c=>{active=c;applied++;});
 const original=await setup.snapshot();const incomplete={...active,name:'',services:[],service_details:[],professionals:[],hours_by_day:[],hours:{weekdays:[],open:480,close:1080}};
 const saved=await setup.save({clinic:incomplete,base_revision:original.revision,draft_revision:0});assert.equal(applied,0);assert.equal(active.name,original.clinic.name);
 const review=await setup.review({base_revision:original.revision,draft_revision:saved.draft.revision});assert.ok(review.issues.some(i=>i.field==='name'));assert.ok(review.issues.some(i=>i.field==='hours'));
 await assert.rejects(setup.publish({base_revision:original.revision,draft_revision:saved.draft.revision}),/onboarding_incomplete/);
 const complete=await setup.save({clinic:{...original.clinic,name:'Nova clínica'},base_revision:original.revision,draft_revision:saved.draft.revision});
 await assert.rejects(setup.publish({base_revision:original.revision,draft_revision:saved.draft.revision}),/onboarding_conflict/);
 const published=await setup.publish({base_revision:original.revision,draft_revision:complete.draft.revision});assert.equal(applied,1);assert.equal(published.clinic.name,'Nova clínica');assert.equal(published.clinic.professionals[0]!.calendar_id,'existing-calendar');assert.equal((await setup.snapshot()).draft,null);assert.deepEqual(st.data.get('tokens'),{keep:true});assert.deepEqual(st.data.get('appointments:patient'),[{id:'keep'}]);
});
test('draft conflicts detect edits by another tab and active edits by the legacy configuration route',async()=>{
 const st=storage();let active=configured();const setup=new ClinicSetup(st,'existing-calendar',async()=>active,async c=>{active=c;});const first=await setup.snapshot();await setup.save({clinic:active,base_revision:first.revision,draft_revision:0});await assert.rejects(setup.save({clinic:active,base_revision:first.revision,draft_revision:0}),/onboarding_conflict/);
 active={...active,name:'Changed externally'};await assert.rejects(setup.publish({base_revision:first.revision,draft_revision:1}),/onboarding_conflict/);assert.equal(active.name,'Changed externally');
 const second=await setup.snapshot();await setup.discard({base_revision:second.revision,draft_revision:1});assert.equal((await setup.snapshot()).draft,null);
 const other=new ClinicSetup(storage(),'other-calendar',async()=>clinicConfig(undefined,'other-calendar'),async()=>{});assert.equal((await other.snapshot()).draft,null);
});
test('configuration validates structured durations, provider availability, aliases and payment; generated summary preserves advanced instructions',()=>{
 const c=configured();assert.equal(setupIssues(c).length,0);c.system_prompt='Seja breve.';assert.match(setupSummary(c).system_prompt,/Seja breve/);assert.equal(setupSummary(c).services.find(s=>s.name==='Clínica geral')!.duration_minutes,60);
 c.professionals[0]!.hours_by_day=[{day:1,open:540,close:720}];assert.deepEqual(clinicHours(c,1,c.professionals[0]!.id),{open:540,close:720});assert.equal(clinicHours(c,2,c.professionals[0]!.id),undefined);
 const invalid=(change:object)=>assert.throws(()=>clinicConfig(JSON.stringify({...c,...change}),'calendar'),/clinic_configuration_invalid/);
 invalid({service_details:[{name:'Clínica geral',duration_minutes:17}]});invalid({payment:{private_allowed:false,insurance_mode:'none',accepted:[]}});invalid({payment:{private_allowed:true,insurance_mode:'listed',accepted:[{name:'Unimed',aliases:['unimed']}]}});
});
function conversation(clinic=configured(),now=()=>Date.parse('2026-10-02T14:00:00-03:00')){
 const st=storage(),patients=new Map<string,Patient>(),events=new Map<string,Appointment>(),plans=new Map<string,TurnPlan>(),prompts:Message[][]=[];let writes=0;
 const calendar:BookingCalendar={async ready(){},async get(id){return events.get(id)??null;},async occupied(start,end,exclude){return [...events.values()].filter(a=>a.id!==exclude&&Date.parse(a.start)<Date.parse(end)&&Date.parse(a.end)>Date.parse(start));},async write(a){const value={...a,etag:'v'+(++writes)};events.set(a.id,value);return value;},async remove(id){events.delete(id);}};
 const provider:Provider={async complete(messages){prompts.push(messages);const last=messages.at(-1)!,user=messages.filter(m=>m.role==='user').at(-1)!.content;const p=plans.get(user);return {text:JSON.stringify(last.role==='system'?{reply:JSON.parse(last.content).base}:p?{...Object.fromEntries(Object.entries(p).filter(([k])=>k!=='day')),...(p.day?{date:p.day}:{}),...Object.fromEntries(['service','insurance','professional','period'].filter(k=>k in p).map(k=>[k+'_text',user]))}:{intent:'clarify'}),model:'mock',usage:{}};}};
 const engine=(p:Patient)=>new BookingEngine(st,calendar,'tenant',now,{clinic,ownerContact:p.id});const secretary=new ConversationalSecretary(st,{async patient(phone,name,insurance){if(!patients.has(phone)&&name)patients.set(phone,{id:randomUUID(),name,phone,insurance:insurance!});return patients.get(phone)??null;}},clinic,'tenant',provider,engine,now);
 const send=(message:string,plan?:TurnPlan,request_id=randomUUID())=>{if(plan)plans.set(message,plan);return secretary.handle({message,contact:'session',request_id},{},0);};
 return {send,events,patients,st,calendar,prompts,writes:()=>writes};
}
const bookingMessage='Sou Lia, 11999990001, tenho Bradesco. Quero Clínica geral na segunda às 15h.';
test('unaccepted insurance offers alternatives, preserves intake, accepts an alias, and creates one 60-minute event only after consent',async()=>{
 const f=conversation();const first=await f.send(bookingMessage,{intent:'book',name:'Lia',phone:'11999990001',insurance:true,insurance_name:'Bradesco',service:'Clínica geral',day:'2026-10-05',time:'15h'} as TurnPlan);
 assert.match(first.reply,/Bradesco.*não está.*particular/);assert.equal(f.patients.size,0);assert.equal(f.writes(),0);
 const proposal=await f.send('Unimed Pelotas');assert.match(proposal.reply,/15:00.*60 minutos/);assert.equal(f.patients.size,1);const request=randomUUID();await f.send('Sim confirma',undefined,request);await f.send('Sim confirma',undefined,request);assert.equal(f.writes(),1);const event=[...f.events.values()][0]!;assert.equal((Date.parse(event.end)-Date.parse(event.start))/60000,60);
 assert.match((await f.send('Quero cancelar minha consulta')).reply,/confirma o cancelamento/);assert.equal(f.events.size,1);
});
test('no-insurance clinic accepts explicit particular consent and custom handoff topics pause without calendar writes',async()=>{
 const c=configured();c.payment={private_allowed:true,insurance_mode:'none',accepted:[]};const f=conversation(c);assert.match((await f.send(bookingMessage,{intent:'book',name:'Lia',phone:'11999990001',insurance:true,service:'Clínica geral',day:'2026-10-05',time:'15h'} as TurnPlan)).reply,/continuar como particular/);assert.match((await f.send('Sim')).reply,/Posso confirmar/);assert.equal(f.writes(),0);
 assert.equal((await f.send('Preciso de reembolso')).state,'handoff');assert.equal(f.writes(),0);
});
test('duration and buffer use live busy intervals; rescheduling preserves an existing duration after a configuration change',async()=>{
 const c=configured(),f=conversation(c);f.events.set('busy',{id:'busy',name:'Other',service:'Clínica geral',start:'2026-10-05T16:00:00-03:00',end:'2026-10-05T17:00:00-03:00',etag:'tag',operation:'op'});
 await f.send('Sou Lia, 11999990001, particular, Clínica geral na segunda às 15h.',{intent:'book',name:'Lia',phone:'11999990001',insurance:false,service:'Clínica geral',day:'2026-10-05',time:'15h'} as TurnPlan);
 assert.equal(f.writes(),0);assert.match((await f.send('14h')).reply,/14:00.*60 minutos/);await f.send('Sim');const appointment=[...f.events.values()].find(a=>a.id!=='busy')!;
 c.service_details![0]!.duration_minutes=30;await f.send('terça às 14h',{intent:'move',day:'2026-10-06',time:'14h'} as TurnPlan);await f.send('Sim confirma');assert.equal((Date.parse(f.events.get(appointment.id)!.end)-Date.parse(f.events.get(appointment.id)!.start))/60000,60);assert.match(f.events.get(appointment.id)!.start,/2026-10-06/);
});
test('operator cancellation deadlines hand off before any mutation and the replay retains handoff',async()=>{
 let current=Date.parse('2026-10-02T14:00:00-03:00');const f=conversation(configured(),()=>current);await f.send('Sou Lia, 11999990001, particular, Clínica geral segunda às 15h.',{intent:'book',name:'Lia',phone:'11999990001',insurance:false,service:'Clínica geral',day:'2026-10-05',time:'15h'} as TurnPlan);await f.send('Sim');current=Date.parse('2026-10-05T10:00:00-03:00');const id=randomUUID(),a=await f.send('Quero cancelar minha consulta',undefined,id);assert.equal(a.state,'handoff');assert.equal((await f.send('Quero cancelar minha consulta',undefined,id)).state,'handoff');assert.equal(f.events.size,1);
});
test('disabled reminders suppress scheduled delivery without cancelling the appointment',async()=>{
 const st=storage(),now=Date.parse('2026-10-01T10:00:00Z');let deliveries=0;const a:Appointment={id:'event',name:'Lia',service:'Consulta',start:'2026-10-03T10:00:00Z',end:'2026-10-03T10:30:00Z',etag:'tag',operation:randomUUID()};const port={async verify(){return a;},async mirror(){},async deliver(){deliveries++;return 'id';}};const op=new OperationsService(st,port,()=>now);await op.record('create',a,{owner:'owner',patient:{id:'patient',name:'Lia',phone:'11999990001',insurance:false},contact:'web-session',calendar_id:'calendar'});await new OperationsService(st,port,()=>now+86400001,false).tick();assert.equal(deliveries,0);const snap=await op.snapshot();assert.equal(snap.appointments[0]!.status,'booked');assert.equal(snap.appointments[0]!.reminder_status,'skipped');
});
test('Calendar DO draft and publish preserve OAuth and reject changing calendars with future appointments',async()=>{
 const st=storage(),c=configured();await st.put('clinic-config',JSON.stringify(c));const tokens={access:'private',refresh:'private'};await st.put('tokens',tokens);const future={id:'event',professional:c.professionals[0]!.id,calendar_id:'existing-calendar',status:'booked',end:'2030-01-01T15:30:00Z',start:'2030-01-01T15:00:00Z'};await st.put('operations',{appointments:[future],outbox:[],seen:[],next:0});
 const doServer=new GoogleCalendarConnection({storage:st},{GOOGLE_CALENDAR_ID:'existing-calendar'});const call=(path:string,body?:unknown)=>doServer.fetch(new Request('https://calendar.internal/'+path,{method:body?'POST':'GET',...(body?{body:JSON.stringify(body)}:{})}));
 const initial=await (await call('onboarding')).json() as any;const changed={...c,professionals:[{...c.professionals[0]!,calendar_id:'changed'}]};const saved=await (await call('onboarding/draft',{clinic:changed,base_revision:initial.revision,draft_revision:0})).json() as any;
 assert.equal((await call('onboarding/publish',{base_revision:initial.revision,draft_revision:saved.draft.revision})).status,409);assert.deepEqual(await st.get('tokens'),tokens);assert.equal((await st.get<any>('operations')).appointments[0].id,'event');assert.equal(JSON.parse((await st.get<string>('clinic-config'))!).professionals[0].calendar_id,'existing-calendar');
});
test('onboarding endpoints retain admin authentication, trusted tenant and Origin checks',async()=>{
 const token='a'.repeat(64);let calls=0;const ns={idFromName(name:string){assert.equal(name,'google-calendar:trusted-org');return name;},get(){return {async fetch(){calls++;return Response.json({ok:true});}};}};const env={AGENT_TEST_TOKEN:token,ORGANIZATION_ID:'trusted-org',AGENT_ID:'agent',GOOGLE_CALENDAR_CONNECTIONS:ns} as unknown as Env;
 assert.equal((await panelRoute(new Request('https://clinic.test/api/panel/onboarding'),env)).status,401);
 const payload=Buffer.from(JSON.stringify({id:randomUUID(),exp:Math.floor(Date.now()/1000)+3600})).toString('base64url');const cookie='__Host-ambern_playground='+payload+'.'+createHmac('sha256',token).update('ambern-playground-v1:'+payload).digest('base64url');
 assert.equal((await panelRoute(new Request('https://clinic.test/api/panel/onboarding/draft',{method:'POST',headers:{Cookie:cookie,Origin:'https://evil.test','Content-Type':'application/json'},body:'{}'}),env)).status,403);assert.equal(calls,0);
 assert.equal((await panelRoute(new Request('https://clinic.test/api/panel/onboarding',{headers:{Cookie:cookie}}),env)).status,200);assert.equal(calls,1);
});

test('new duration invalidates an old creation proposal and requires fresh consent instead of silently booking the outdated interval',async()=>{
 const c=configured(),f=conversation(c);const proposal=await f.send('Sou Lia, 11999990001, particular, Clínica geral segunda às 15h.',{intent:'book',name:'Lia',phone:'11999990001',insurance:false,service:'Clínica geral',day:'2026-10-05',time:'15h'} as TurnPlan);assert.match(proposal.reply,/60 minutos/);c.service_details![0]!.duration_minutes=30;const fresh=await f.send('Sim');assert.match(fresh.reply,/duração.*atualizada.*30 minutos/);assert.equal(f.writes(),0);await f.send('Sim confirma');assert.equal(f.writes(),1);const a=[...f.events.values()][0]!;assert.equal((Date.parse(a.end)-Date.parse(a.start))/60000,30);
});
test('two unaccepted payment alternatives hand off while retaining intake and without creating a patient or appointment',async()=>{
 const f=conversation();await f.send(bookingMessage,{intent:'book',name:'Lia',phone:'11999990001',insurance:true,insurance_name:'Bradesco',service:'Clínica geral',day:'2026-10-05',time:'15h'} as TurnPlan);const r=await f.send('Amil');assert.equal(r.state,'handoff');assert.equal(f.writes(),0);assert.equal(f.patients.size,0);
});

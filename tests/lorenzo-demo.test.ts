import {test} from 'node:test';
import assert from 'node:assert/strict';
import {lorenzoDemoConfig,anaLorenzoPrompt,lorenzoProfileVersion} from '../src/lorenzo-demo.ts';
import {clinicConfig} from '../src/clinic-config.ts';
import {GoogleCalendarConnection,type CalendarStorage} from '../src/google-calendar.ts';
import {speak,administrativeReplyAllowed} from '../src/conversation.ts';
class Storage implements CalendarStorage {
 data=new Map<string,unknown>();
 async get<T>(key:string){return structuredClone(this.data.get(key)) as T|undefined;}
 async put<T>(key:string,value:T){this.data.set(key,structuredClone(value));}
 async delete(key:string){return this.data.delete(key);}
 async setAlarm(){}
}
test('Lorenzo preset applies once, keeps the connected calendar and events, and respects later operator edits',async()=>{
 const storage=new Storage(),env={GOOGLE_CALENDAR_ID:'existing-google-calendar',PLAYGROUND_DEMO_PROFILE:lorenzoProfileVersion};
 const tokens={access:'private-token'},appointments=[{id:'existing-event'}];await storage.put('tokens',tokens);await storage.put('appointments:owner',appointments);
 await storage.put('clinic-config',JSON.stringify(clinicConfig(undefined,env.GOOGLE_CALENDAR_ID)));
 const connection=new GoogleCalendarConnection({storage},env,async()=>{throw Error('No external requests permitted');});
 const config=await (await connection.fetch(new Request('https://internal/configuration'))).json();assert.equal(config.clinic.assistant_name,'Ana');assert.equal(config.clinic.professionals[0].id,'principal');assert.equal(config.clinic.professionals[0].calendar_id,env.GOOGLE_CALENDAR_ID);assert.match(config.clinic.name,/Lorenzo/);
 assert.deepEqual(await storage.get('tokens'),tokens);assert.deepEqual(await storage.get('appointments:owner'),appointments);
 const edit={...config.clinic,name:'Nome editado no painel'};await storage.put('clinic-config',JSON.stringify(edit));
 assert.equal((await (await connection.fetch(new Request('https://internal/configuration'))).json()).clinic.name,edit.name);
 const other=new GoogleCalendarConnection({storage:new Storage()}, {GOOGLE_CALENDAR_ID:'other'});assert.match((await (await other.fetch(new Request('https://internal/configuration'))).json()).clinic.name,/Aurora/);
});
test('Lorenzo configuration is valid and Ana receives the actual system prompt in the model request',async()=>{
 const clinic=clinicConfig(JSON.stringify(lorenzoDemoConfig('same-calendar')),'same-calendar');assert.deepEqual(clinic.services,['Avaliação bucomaxilofacial','Retorno de cirurgia']);assert.equal(clinic.hours.open,480);assert.equal(clinic.hours.close,1080);assert.ok(anaLorenzoPrompt.length<=4000);
 let seen=false;const base='Olá! Sou a Ana, secretária virtual do Dr. Lorenzo. Como posso ajudar?';
 const reply=await speak(base,'greeting','oi',[],{async complete(messages){seen=messages.some(m=>m.role==='system'&&m.content.includes(anaLorenzoPrompt));return {text:JSON.stringify({reply:base}),model:'test',usage:{}};}},clinic);assert.equal(seen,true);assert.equal(reply,base);
 assert.ok(clinic.faq.some(f=>f.answer.includes('convênios aceitos')&&f.answer.includes('não estão confirmados')));assert.ok(clinic.faq.some(f=>f.question.includes('Santa Maria')&&f.answer.includes('não foram confirmados')));
});

test('Ana rejects invasive questions and treatment recommendations, falling back to the controlled administrative question',async()=>{
 const base='Qual dia e horário você prefere para a avaliação?';
 const bad=['Você está grávida?','Que medicamentos você toma?','Envie fotos e exames.','Qual é seu CPF?','Há quanto tempo sente dor?','Eu sugiro fazer uma cirurgia.','Tome um analgésico antes de vir.','Qual é a intensidade da sua dor?'];
 for(const reply of bad){assert.equal(administrativeReplyAllowed(reply),false,reply);assert.equal(await speak(base,'clarify','quero agendar',[],{async complete(){return {text:JSON.stringify({reply}),model:'unsafe-test',usage:{}};}},lorenzoDemoConfig('calendar')),base);}
 for(const reply of ['Como você se chama?','Qual é seu telefone com DDD?','Você tem convênio ou será particular?','Você prefere avaliação ou retorno?','Para qual dia e horário deseja agendar?'])assert.equal(administrativeReplyAllowed(reply),true,reply);
});

test('Lorenzo v2 migration changes only prompt and preserves custom clinic settings',async()=>{
 const storage=new Storage(),env={GOOGLE_CALENDAR_ID:'same-calendar',PLAYGROUND_DEMO_PROFILE:lorenzoProfileVersion};
 const old={...lorenzoDemoConfig(env.GOOGLE_CALENDAR_ID),name:'Custom name',phone:'Custom phone',system_prompt:'old instructions'};
 await storage.put('clinic-config',JSON.stringify(old));await storage.put('clinic-demo-profile','lorenzo-v1');
 const connection=new GoogleCalendarConnection({storage},env);const config=(await (await connection.fetch(new Request('https://internal/configuration'))).json()).clinic;
 assert.equal(config.name,old.name);assert.equal(config.phone,old.phone);assert.equal(config.system_prompt,anaLorenzoPrompt);assert.equal(config.professionals[0].calendar_id,env.GOOGLE_CALENDAR_ID);
});

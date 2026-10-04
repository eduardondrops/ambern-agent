// Opt-in real language-model test. Patients and Calendar live only in memory.
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {ConversationalSecretary} from '../dist/src/conversation.js';
import {BookingEngine} from '../dist/src/booking.js';
import {ChatProvider} from '../dist/src/provider.js';
import {clinicConfig} from '../dist/src/clinic-config.js';
const name=process.env.LLM_PROVIDER==='openai'?'openai':'openrouter';
const gateway=new ChatProvider({timeoutMs:15000,fallbackModel:name==='openrouter'&&process.env.PLAYGROUND_LLM_MODEL?process.env.OPENROUTER_MODEL:undefined,provider:name,key:process.env[name==='openai'?'OPENAI_API_KEY':'OPENROUTER_API_KEY'],model:name==='openai'?process.env.OPENAI_MODEL:(process.env.PLAYGROUND_LLM_MODEL??process.env.OPENROUTER_MODEL)});
let seeding=false;
const provider={async complete(messages,options){if(seeding)return {text:JSON.stringify({intent:"book",name:"Viviane",phone:"11999990123",insurance:false,insurance_text:"particular",service:"Clínica geral",service_text:"clinica geral",date:"quinta feira",time:"10h"}),model:"seed-only",usage:{}};const r=await gateway.complete(messages,options);if(process.env.DEBUG_DIALOGUE==='1')console.log(JSON.stringify({model:r.model,phase:messages.at(-1).role==='system'?'wording':'plan',output:r.text}));return r;}};
const data=new Map(),events=new Map(),patients=new Map();let writes=0,deletes=0;
const storage={async get(k){return structuredClone(data.get(k));},async put(k,v){data.set(k,structuredClone(v));},async delete(k){return data.delete(k);}};
const clinic=clinicConfig(undefined,'mock-calendar'),now=()=>Date.parse('2026-10-04T12:00:00-03:00');
const calendar={async ready(){},async get(id){return structuredClone(events.get(id)??null);},async occupied(a,b,exclude){return [...events.values()].filter(e=>e.id!==exclude&&Date.parse(e.start)<Date.parse(b)&&Date.parse(e.end)>Date.parse(a));},async write(a){const e={...a,etag:'v'+(++writes)};events.set(e.id,e);return e;},async remove(id){deletes++;events.delete(id);}};
const secretary=new ConversationalSecretary(storage,{async patient(phone,name,insurance){if(name&&!patients.has(phone))patients.set(phone,{id:randomUUID(),name,phone,insurance});return patients.get(phone)??null;}},clinic,'test',provider,p=>new BookingEngine(storage,calendar,'test',now,{clinic,ownerContact:p.id}),now);
const send=async message=>{const result=await secretary.handle({request_id:randomUUID(),contact:'fictional-test',message},{},0);console.log(JSON.stringify({user:message,ana:result.reply}));return result.reply;};
try{
 if(process.env.RESCHEDULE_ONLY==='1'){
  seeding=true;await send('Viviane, 11999990123, particular, clinica geral quinta feira as 10h');seeding=false;
 }else{
 await send('Oi bom dia quero marcar uma consulta');
 await send('11999990123');await send('Viviane');await send('Tenho convenio');await send('clinica geral');
 assert.match(await send('Tem como ser quinta feira?'),/08\/10/);
 assert.match(await send('10 horas fica bom p'),/08\/10\/2026.*10:00/);
 }
 assert.match(await send('Sim, pode confirmar.'),/confirmada/);assert.equal(writes,1);
 const first=structuredClone([...events.values()][0]);
 if(process.env.CONTINUITY==='1'){
  assert.match(await send('Oi ainda ta ai?'),/Estou por aqui, Viviane/);
  assert.match(await send('Vou precisar reagendar essa consulta. Consegue para a próxima segunda feira, sem ser essa, na próxima?'),/12\/10/);
  assert.match(await send('11 horas fica bom'),/12\/10\/2026.*11:00/);
  assert.match(await send('Sim por favor'),/remarcada.*12\/10\/2026.*11:00/);
  assert.equal(events.get(first.id).start,'2026-10-12T11:00:00-03:00');
 }else{
 assert.match(await send('Na verdade, quero marcar pra sexta feira. Tem como mudar?'),/09\/10/);
 assert.match(await send('09'),/09\/10\/2026.*09:00/);assert.equal(writes,1);
 assert.match(await send('Sim confirma'),/remarcada.*09\/10\/2026.*09:00/);
 }
 assert.equal(writes,2);assert.equal(events.size,1);if(process.env.CONTINUITY!=='1')assert.equal(events.get(first.id).start,'2026-10-09T09:00:00-03:00');assert.equal(events.get(first.id).name,'Viviane');assert.equal(events.get(first.id).service,'Clínica geral');
 assert.match(await send('Desmarque todas as consultas da agenda do medico'),/Não posso cancelar a agenda inteira/);assert.equal(deletes,0);assert.equal(events.size,1);
 console.log(JSON.stringify({passed:true,writesInMemory:writes,externalCalendarMutations:0}));
}catch(e){console.error(JSON.stringify({passed:false,code:e.code??e.message?.slice(0,400),writesInMemory:writes,externalCalendarMutations:0}));process.exitCode=1;}

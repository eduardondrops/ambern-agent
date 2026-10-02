// Opt-in real language-model test. Patients and Calendar live only in memory.
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {ConversationalSecretary} from '../dist/src/conversation.js';
import {BookingEngine} from '../dist/src/booking.js';
import {ChatProvider} from '../dist/src/provider.js';
import {clinicConfig} from '../dist/src/clinic-config.js';
const name=process.env.LLM_PROVIDER==='openai'?'openai':'openrouter';
const gateway=new ChatProvider({timeoutMs:15000,fallbackModel:name==='openrouter'&&process.env.PLAYGROUND_LLM_MODEL?process.env.OPENROUTER_MODEL:undefined,provider:name,key:process.env[name==='openai'?'OPENAI_API_KEY':'OPENROUTER_API_KEY'],model:name==='openai'?process.env.OPENAI_MODEL:(process.env.PLAYGROUND_LLM_MODEL??process.env.OPENROUTER_MODEL)});
const provider={async complete(messages,options){const r=await gateway.complete(messages,options);if(process.env.DEBUG_DIALOGUE==='1')console.log(JSON.stringify({model:r.model,phase:messages.at(-1).role==='system'?'wording':'plan',output:r.text}));return r;}};
const data=new Map(),events=new Map(),patients=new Map();let writes=0,deletes=0;
const storage={async get(k){return structuredClone(data.get(k));},async put(k,v){data.set(k,structuredClone(v));},async delete(k){return data.delete(k);}};
const clinic=clinicConfig(undefined,'mock-calendar'),now=()=>Date.parse('2026-10-02T14:00:00-03:00');
const calendar={async ready(){},async get(id){return structuredClone(events.get(id)??null);},async occupied(a,b,exclude){return [...events.values()].filter(e=>e.id!==exclude&&Date.parse(e.start)<Date.parse(b)&&Date.parse(e.end)>Date.parse(a));},async write(a){const e={...a,etag:'v'+(++writes)};events.set(e.id,e);return e;},async remove(id){deletes++;events.delete(id);}};
const secretary=new ConversationalSecretary(storage,{async patient(phone,name,insurance){if(name&&!patients.has(phone))patients.set(phone,{id:randomUUID(),name,phone,insurance});return patients.get(phone)??null;}},clinic,'test',provider,p=>new BookingEngine(storage,calendar,'test',now,{clinic,ownerContact:p.id}),now);
const send=async message=>{const result=await secretary.handle({request_id:randomUUID(),contact:'fictional-test',message},{},0);console.log(JSON.stringify({user:message,ana:result.reply}));return result.reply;};
try{
 await send('Oi Ana, tudo bem?');
 assert.match(await send('queria uma avaliação bucomaxilo, sou o Caio. Segunda à tarde seria bom'),/telefone|celular|número/i);
 assert.match(await send('vcs funcionam que horas mesmo?'),/08|8h|oito/i);
 const slots=await send('meu cel é 11999990091 e vou pagar particular');assert.match(slots,/12:00/);assert.equal(patients.size,1);assert.equal(writes,0);
 assert.match(await send('o segundo horário fica bom'),/12:30/);
 assert.match(await send('pensando melhor terça às três e meia da tarde'),/06\/10\/2026.*15:30/);assert.equal(writes,0);
 await send('pode confirmar por favor');assert.equal(writes,1);const original=structuredClone([...events.values()][0]);
 assert.match(await send('aliás não é avaliação, é retorno da cirurgia'),/Retorno de cirurgia/);await send('isso mesmo');assert.equal(writes,2);assert.equal(events.get(original.id).start,original.start);
 await send('terça não consigo, muda pra quarta às dez da manhã');await send('sim');assert.equal(writes,3);assert.equal(events.get(original.id).service,'Retorno de cirurgia');assert.match(events.get(original.id).start,/2026-10-07T10:00/);
 await send('na verdade preciso tirar essa consulta da agenda');assert.equal(deletes,0);await send('pode cancelar, obrigado');assert.equal(deletes,1);assert.equal(events.size,0);
 console.log(JSON.stringify({passed:true,model:'configured-provider',writesInMemory:writes,deletesInMemory:deletes,externalCalendarMutations:0}));
}catch(e){console.error(JSON.stringify({passed:false,code:e.code??e.message?.slice(0,400),writesInMemory:writes,externalCalendarMutations:0}));process.exitCode=1;}

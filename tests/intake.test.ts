import {test} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {respond,AppError} from '../src/core.ts';
import type {Repository} from '../src/core.ts';
import type {Memory} from '../src/memory.ts';
import {localDecision} from '../src/memory.ts';
import {correctedPreference,validPreference} from '../src/intake.ts';
import {ChatProvider} from '../src/provider.ts';
const specialties=['Dermatologia','Clínica geral'];
test('reported booking, hour correction and name collection succeed with provider unavailable',async()=>{
 let memory:Memory={};let calls=0;
 const repo:Repository={async begin(){return {status:'pending',run_id:randomUUID(),ai_enabled:true,memory,facts:{specialties}};},async finish(_r,_reply,_s,_model,_u,next){memory=next!;},async fail(){assert.fail('No run should fail');}};
 const send=(message:string)=>respond({request_id:randomUUID(),contact:'regression',message},repo,{async complete(){calls++;throw new AppError('provider_invalid_response',502);}});
 const first=await send('Gostaria de marcar uma consulta dermatológica para amanhã as 1h');
 assert.match(first.reply??'',/Qual é o seu nome/);assert.equal(memory.specialty,'Dermatologia');assert.equal(memory.preference,'amanhã as 1h');
 await send('15h');assert.equal(memory.preference,'amanhã às 15h');
 const name=await send('Meu nome é Eduardo');assert.equal(memory.name,'Eduardo');assert.match(name.reply??'',/amanhã às 15h/);assert.match(name.reply??'',/não é um agendamento/);
 await send('Conseguimos marcar uma consulta pra amanhã?');assert.equal(memory.preference,'amanhã');assert.equal(memory.specialty,'Dermatologia');assert.equal(calls,0);
});
test('local booking grammar rejects negation, multiple choices, clinical prose and unsupported specialties',()=>{
 for(const message of ['Não quero marcar uma consulta','Quero marcar uma consulta dermatológica para amanhã ou sexta','Quero marcar uma consulta dermatológica para amanhã pois estou com dor','Gostaria de marcar uma consulta cardiológica para amanhã','Quero cancelar uma consulta','Quero marcar uma consulta para amanhã às 25h','Quero marcar uma consulta para amanhã às 15h99','Meu nome é Eduardo e tenho dor'])assert.equal(localDecision(message,{collecting:true},specialties),null,message);
 assert.equal(localDecision('15h',{},specialties),null);
});
test('time correction preserves only a recognized prior day and literal current hour',()=>{
 assert.equal(correctedPreference('sexta à tarde','15:30'),'sexta às 15:30');
 assert.equal(correctedPreference('amanhã as 1h','às 15h'),'amanhã às 15h');
 assert.equal(correctedPreference('qualquer dia depois da viagem','15h'),'15h');
 assert.equal(correctedPreference('amanhã às 15h','segunda de manhã'),'segunda de manhã');
 for(const value of ['0h','23h59','15:30','amanhã às 15h','terça-feira de manhã'])assert.equal(validPreference(value),true,value);
 for(const value of ['24h','15:99','15','amanhã ou sexta','não sei'])assert.equal(validPreference(value),false,value);
});
test('booking still gives precedence to paused conversations and emergency policy',async()=>{
 for(const enabled of [true,false]){
 let state='';const repo:Repository={async begin(){return {status:'pending',run_id:randomUUID(),ai_enabled:enabled,memory:{},facts:{specialties}};},async finish(_r,_reply,s){state=s;},async fail(){assert.fail();}};
 await respond({request_id:randomUUID(),contact:'policy',message:enabled?'Quero marcar uma consulta pois estou com falta de ar':'Quero marcar uma consulta'},repo,{async complete(){assert.fail();}});assert.equal(state,'handoff');
 }
});
test('OpenRouter requests JSON and bounded output, while truncation remains rejected',async()=>{
 const provider=new ChatProvider({provider:'openrouter',key:'fake',model:'openrouter/free'},async(_url,init)=>{
 const body=JSON.parse(String(init?.body));assert.deepEqual(body.response_format,{type:'json_object'});assert.equal(body.reasoning.enabled,false);assert.equal(body.max_tokens,1200);
 return Response.json({choices:[{finish_reason:'length',message:{content:'{"intent":"booking"}'}}]});
 });await assert.rejects(provider.complete([]),/provider_truncated_response/);
});

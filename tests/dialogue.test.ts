import {test} from 'node:test';
import assert from 'node:assert/strict';
import {interpretMessage,naturalDate,naturalTime,type DialogueContext} from '../src/dialogue.ts';
import {clinicConfig} from '../src/clinic-config.ts';
import {AppError,type Provider} from '../src/core.ts';
const now=Date.parse('2026-10-02T14:18:00-03:00');
const context:DialogueContext={stage:'booking',clinic:clinicConfig(undefined,'calendar'),draft:{kind:'create',service:'Clínica geral'},lastReply:'Para qual dia e horário?'};
const provider=(data:unknown):Provider=>({async complete(messages){assert.ok(messages.some(m=>m.content.includes('lastQuestion')));return {text:JSON.stringify(data),model:'mock',usage:{}};}});
test('reported phrases retain context and relative dates use Sao Paulo',async()=>{
 assert.deepEqual(await interpretMessage('Geral',context,undefined,now),{message:'Clínica geral'});
 assert.deepEqual(await interpretMessage('agendar',context,undefined,now),{message:'Clínica geral'});
 assert.deepEqual(await interpretMessage('depois de amanhã as 15h30',context,undefined,now),{message:'2026-10-04 às 15:30'});
 assert.equal(naturalDate('amanhã',Date.parse('2026-10-03T01:00:00Z')),'2026-10-03');
 assert.equal(naturalDate('segunda-feira',now),'2026-10-05');assert.equal(naturalDate('sexta que vem',now),'2026-10-09');
 assert.equal(naturalTime('três e meia da tarde'),'15:30');assert.equal(naturalDate('31/02/2027',now),null);
});
test('AI interprets misspellings and combines grounded service, date and hour',async()=>{
 const result=await interpretMessage('qria uma cnsulta geral na segunda às três da tarde',context,provider({intent:'book',service:'Clínica geral',date:'segunda',time:'três da tarde'}),now);
 assert.deepEqual(result,{message:'agendar consulta de Clínica geral para 2026-10-05 às 15:00'});
});
test('colloquial rescheduling and cancellation produce proposals, not confirmation commands',async()=>{
 assert.deepEqual(await interpretMessage('não vou conseguir, passa pra terça às 16h',context,provider({intent:'move',date:'terça',time:'16h'}),now),{message:'remarcar para 2026-10-06 às 16:00'});
 assert.deepEqual(await interpretMessage('preciso tirar essa consulta da agenda',context,provider({intent:'cancel'}),now),{message:'cancelar consulta'});
});
test('model cannot invent dates, services, arbitrary commands or approval',async()=>{
 for(const output of [{intent:'answer',date:'2026-10-07'},{intent:'answer',service:'Cirurgia não cadastrada'},{intent:'confirm'},{intent:'cancel',command:'DELETE ALL'},{intent:'answer',time:'16h'}]){
  const result=await interpretMessage('talvez, preciso pensar melhor',{...context,proposal:true},provider(output),now);assert.ok('reply' in result);
 }
 assert.deepEqual(await interpretMessage('sim, pode marcar',{...context,proposal:true},undefined,now),{message:'sim'});
 const result=await interpretMessage('pode ser, mas muda para terça',{...context,proposal:true},provider({intent:'confirm'}),now);assert.ok('reply' in result);
});
test('unknown insurance, identity and malformed model output ask instead of guessing',async()=>{
 assert.ok('reply' in await interpretMessage('não sei',{...context,stage:'insurance'},provider({intent:'answer',insurance:true}),now));
 assert.ok('reply' in await interpretMessage('acho que é esse',{...context,stage:'identity'},provider({intent:'confirm'}),now));
 assert.ok('reply' in await interpretMessage('uma duvida',context,provider(['bad']),now));
});
test('grounded intake and semantic human handoff use controlled results',async()=>{
 assert.deepEqual(await interpretMessage('pode me chamar de joão',{...context,stage:'name'},provider({intent:'answer',name:'joão'}),now),{message:'Meu nome é joão'});
 const r=await interpretMessage('quero saber se meu tratamento está certo',context,provider({intent:'handoff'}),now);assert.ok('state' in r&&r.state==='handoff');
});

test('one transient model failure is retried without an action; rate limit is not retried',async()=>{
 let calls=0;const p:Provider={async complete(){calls++;if(calls===1)throw new AppError('provider_unavailable',503);return {text:'{"intent":"cancel"}',model:'test',usage:{}};}};
 assert.deepEqual(await interpretMessage('tira minha consulta da agenda',context,p,now),{message:'cancelar consulta'});assert.equal(calls,2);
 calls=0;await assert.rejects(interpretMessage('tira minha consulta da agenda',context,{async complete(){calls++;throw new AppError('provider_rate_limited',503);}},now),/provider_rate_limited/);assert.equal(calls,1);
});

test('Brazilian dotted dates are dates, with leap day and invalid-date validation',()=>{
 const now=Date.parse('2026-10-04T18:00:00-03:00');
 assert.equal(naturalDate('12.10',now),'2026-10-12');
 assert.equal(naturalDate('12.10.2026',now),'2026-10-12');
 assert.equal(naturalDate('31.02.2027',now),null);
 assert.equal(naturalDate('29.02.2028',now),'2028-02-29');
});

test('financial and configuration refusals are not retried as transient failures',async()=>{
 for(const code of ['provider_insufficient_credits','provider_key_limit_exceeded','provider_budget_limited','provider_invalid_key','provider_request_invalid','provider_model_unavailable','provider_failed']){
  let calls=0;
  await assert.rejects(interpretMessage('tira minha consulta da agenda',context,{async complete(){calls++;throw new AppError(code,503);}},now),e=>e instanceof AppError&&e.code===code);
  assert.equal(calls,1,code);
 }
});

import {test} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {readCatalog,catalogDecision,catalogReply} from '../src/catalog.ts';
import type {ClinicCatalog} from '../src/catalog.ts';
import {respond} from '../src/core.ts';
import type {Repository,Provider} from '../src/core.ts';
const catalog:ClinicCatalog={name:'Clínica de teste',demo:true,timezone:'America/Sao_Paulo',booking_policy:'Sem reservas nesta demonstração.',cancellation_policy:'Solicite um atendente.',specialties:[{id:'s',name:'Dermatologia'}],services:[{id:'svc',name:'Consulta demonstrativa',specialty_id:'s',duration_minutes:30}],providers:[{id:'p',name:'Marina — fictícia',service_ids:['svc']}],hours:[{weekday:1,opens_at:'08:00',closes_at:'18:00'}]};
function fixture(c:unknown=catalog,enabled=true){
 let memory={name:'Lia',collecting:true};let calls=0;let failed='';
 const repo:Repository={async begin(){return {status:'pending',run_id:randomUUID(),ai_enabled:enabled,catalog:c,facts:{specialties:['Legacy wrong']},memory};},async finish(_r,_reply,_s,_m,_u,m){memory=m as typeof memory;},async fail(_r,code){failed=code;}};
 const provider:Provider={async complete(){calls++;throw new Error('unexpected LLM');}};
 return {repo,provider,read:()=>({memory,calls,failed})};
}
const input=(message:string)=>({request_id:randomUUID(),contact:'catalog-test',message});
test('validates references, duration and malformed snapshots',()=>{
 assert.deepEqual(readCatalog(catalog),catalog);
 for(const bad of [{...catalog,providers:[{id:'p',name:'Injected',service_ids:['other-tenant']}]},{...catalog,services:[{...catalog.services[0],specialty_id:'foreign'}]},{...catalog,services:[{...catalog.services[0],duration_minutes:0}]},{...catalog,hours:[{weekday:1,opens_at:'19:00',closes_at:'08:00'}]}])assert.equal(readCatalog(bad),null);
});
test('catalog questions do not depend on the provider and preserve intake',async()=>{
 const f=fixture();
 for(const [question,expected] of [['Quais médicos atendem?','Marina'],['Quais serviços vocês têm?','30 minutos'],['Qual o horário de funcionamento?','segunda-feira'],['Quais especialidades?','Dermatologia'],['Quais as regras de agendamento?','Sem reservas'],['Quanto custa uma consulta?','Não há preços']]){
 const r=await respond(input(question!),f.repo,f.provider);assert.ok(r.reply?.includes(expected!));assert.doesNotMatch(r.reply??'',/Legacy wrong/);
 }
 assert.equal(f.read().calls,0);assert.deepEqual(f.read().memory,{name:'Lia',collecting:true});
});
test('ambiguous questions remain with classifier; availability is not opening hours',()=>{
 for(const q of ['Quais médicos não atendem?','Tem horário sexta às 14h?','Quero cancelar minha consulta','Quais médicos atendem? Estou com sintomas','Quais serviços oferecem e como tratar minha dor?'])assert.equal(catalogDecision(q),null);
 assert.match(catalogReply('hours',catalog)??'',/não significa horário livre/);
 assert.match(catalogReply('doctors',catalog)??'',/não informa disponibilidade/);
});
test('empty configured catalog does not revive legacy specialties',async()=>{
 const f=fixture({...catalog,specialties:[],services:[],providers:[]});
 const r=await respond(input('Quais especialidades?'),f.repo,f.provider);
 assert.match(r.reply??'',/Nenhum item ativo/);assert.doesNotMatch(r.reply??'',/Legacy wrong/);
});
test('handoff and pause take precedence over catalog and validation',async()=>{
 const f=fixture({},false);assert.equal((await respond(input('Quais médicos atendem?'),f.repo,f.provider)).reply,'');
 const g=fixture();assert.equal((await respond(input('Quero um atendente humano'),g.repo,g.provider)).state,'handoff');
 assert.equal(g.read().calls,0);
});
test('invalid catalog fails closed and records sanitized error',async()=>{
 const f=fixture({});await assert.rejects(respond(input('Quais médicos atendem?'),f.repo,f.provider),/invalid_catalog/);assert.equal(f.read().failed,'invalid_catalog');assert.equal(f.read().calls,0);
});
test('classified catalog response never renders invented model fields',async()=>{
 const f=fixture();f.provider.complete=async()=>({text:JSON.stringify({intent:'doctors',fields:{doctor:{value:'Dr. Inventado',evidence:'x'}}}),model:'test',usage:{}});
 const r=await respond(input('Quem atende dermatologia nesta clínica?'),f.repo,f.provider);
 assert.match(r.reply??'',/Marina/);assert.doesNotMatch(r.reply??'',/Inventado/);
});

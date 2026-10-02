// Opt-in: uses configured model credentials. No DB, Calendar or WhatsApp calls.
import assert from 'node:assert/strict';
import {ChatProvider} from '../dist/src/provider.js';
import {interpretMessage} from '../dist/src/dialogue.js';
import {clinicConfig} from '../dist/src/clinic-config.js';
const providerName=process.env.LLM_PROVIDER==='openai'?'openai':'openrouter';
const provider=new ChatProvider({timeoutMs:15000,provider:providerName,key:process.env[providerName==='openai'?'OPENAI_API_KEY':'OPENROUTER_API_KEY'],model:process.env[providerName==='openai'?'OPENAI_MODEL':'OPENROUTER_MODEL']});
const clinic=clinicConfig(undefined,'test-calendar'),now=Date.parse('2026-10-02T14:18:00-03:00');
const cases=[
 {name:'misspelled booking',input:'qria uma cnsulta geral na segunda às três da tarde',context:{stage:'start'},expected:'agendar consulta de Clínica geral para 2026-10-05 às 15:00'},
 {name:'contextual service',input:'pode ser com o generalista',context:{stage:'booking',draft:{kind:'create'},lastReply:'Qual atendimento você procura? Clínica geral ou retorno de cirurgia?'},expected:'Clínica geral'},
 {name:'colloquial reschedule',input:'não vou conseguir, passa pra terça às quatro da tarde',context:{stage:'booking',lastReply:'Consulta marcada para segunda às 15h.'},expected:'remarcar para 2026-10-06 às 16:00'},
 {name:'colloquial cancel',input:'preciso tirar minha consulta da agenda',context:{stage:'booking',lastReply:'Consulta marcada para segunda às 15h.'},expected:'cancelar consulta'}
];
let passed=0;
for(const c of cases){
 try{const result=await interpretMessage(c.input,{...c.context,clinic},provider,now);if(result.message!==c.expected)console.log(JSON.stringify({case:c.name,result}));assert.equal(result.message,c.expected);passed++;console.log(c.name+': PASS');}
 catch(error){console.log(c.name+': FAIL ('+(error.code??error.message?.slice(0,160)??'error')+')');}
}
console.log(JSON.stringify({passed,total:cases.length,externalMutations:0}));if(passed!==cases.length)process.exitCode=1;

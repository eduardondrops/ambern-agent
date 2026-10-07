import {createHash} from 'node:crypto';
import {interpretMessage,type DialogueContext} from './dialogue.ts';
import type {Provider} from './core.ts';
import {AppError,type Input} from './core.ts';
import type {Memory} from './memory.ts';
import type {BookingReply} from './booking.ts';
import type {CalendarStorage} from './google-calendar.ts';
import {normalize,type ClinicConfig} from './clinic-config.ts';
export type Patient={id:string;name:string;phone:string;insurance:boolean};
export interface PatientRepository {identityMode?:'visitor';patient(phone:string,name?:string,insurance?:boolean):Promise<Patient|null>}
export function normalizePhone(text:string):string|null {
 const stripped=normalize(text).replace(/^(?:(?:meu|minha|o|a)\s+)?(?:telefone|tel|celular|numero|whatsapp|whats|zap)\s*(?:e|eh)?\s*[:=]?\s*/,'')
  .replace(/^ddd\s*[:=]?\s*([1-9]\d)\s*[,;-]?\s*(?:(?:numero|telefone|celular)\s*(?:e|eh)?\s*[:=]?\s*)?/,'$1 ').trim();
 if(!/^\+?[\d ()-]+$/.test(stripped))return null;
 let digits=stripped.replace(/\D/g,'');if(digits.length===10||digits.length===11)digits='55'+digits;
 return /^55[1-9][0-9]{9,10}$/.test(digits)?digits:null;
}
// A normalized model value must match one unambiguous phone in this turn.
// Labels permit collection even if the model omits a field; unrelated identifiers do not.
export function phoneEvidence(message:string):{phone:string;explicit:boolean}|null {
 const bare=normalizePhone(message);if(bare)return {phone:bare,explicit:true};
 const text=normalize(message),pattern=/(?<![\p{L}\d])(?:\+?55[ -]*)?(?:ddd\s*[:=]?\s*)?(?:\([1-9]\d\)|[1-9]\d)\s*[,;-]?\s*(?:(?:numero|telefone|celular)\s*(?:e|eh)?\s*[:=]?\s*)?\d{4,5}[ -]?\d{4}(?![\p{L}\d])/gu;
 const matches=[...text.matchAll(pattern)];
 if(matches.length!==1)return null;
 const m=matches[0]!,phone=normalizePhone(m[0]);if(!phone)return null;
 const before=text.slice(0,m.index).split(/[;!?]/).at(-1)!.slice(-100);
 if(/\b(?:nao|nem|antigo|errado|exemplo|cpf|cnpj|documento|rg)\b/.test(before))return null;
 const explicit=/^ddd\b/.test(m[0])||/\b(?:telefone|tel|celular|numero|whatsapp|whats|zap)\s*(?:e|eh)?\s*[:=]?\s*$/.test(before);
 return {phone,explicit};
}
type State={patient?:Patient;candidate?:Patient;phone?:string;name?:string;insurance?:boolean;pending?:string;version?:number;needsReset?:boolean;lastReply?:string};
export class Secretary {
 constructor(private storage:CalendarStorage,private patients:PatientRepository,private clinic:ClinicConfig,private scope:string,private language?:{provider:Provider;context:(patient:Patient,contact:string)=>Promise<Pick<DialogueContext,'draft'|'proposal'|'selection'>>;invalidate?:(patient:Patient,contact:string)=>Promise<void>;now?:()=>number}){}
 async handle(input:Input,memory:Memory,version:number,run:(patient:Patient,message:Input,memory:Memory,reset:boolean)=>Promise<BookingReply|null>):Promise<BookingReply>{
  const prefix='secretary:'+createHash('sha256').update(this.scope+'|'+input.contact).digest('hex');
  const cached=await this.storage.get<{message:string;result:BookingReply}>(prefix+':'+input.request_id);
  if(cached){if(cached.message!==input.message)throw new AppError('request_conflict',409);return cached.result;}
  const state=await this.storage.get<State>(prefix)??{};
  const stage=state.patient?'booking':state.candidate?'identity':!state.pending?'start':!state.phone?'phone':!state.name?'name':'insurance';
  const context=state.patient&&state.version===version&&!state.needsReset?await this.language?.context(state.patient,input.contact):undefined;
  const interpreted=await interpretMessage(input.message,{stage,lastReply:state.lastReply,clinic:this.clinic,...context},this.language?.provider,this.language?.now?.()??Date.now());
  if('clearProposal' in interpreted&&interpreted.clearProposal&&state.patient){if(this.language?.invalidate)await this.language.invalidate(state.patient,input.contact);else{state.needsReset=true;await this.storage.put(prefix,state);}}
  const result='message' in interpreted?await this.process({...input,message:interpreted.message},memory,version,run):interpreted;
  const updated=await this.storage.get<State>(prefix)??state;updated.lastReply=result.reply;await this.storage.put(prefix,updated);
  await this.storage.put(prefix+':'+input.request_id,{message:input.message,result});return result;
 }
 private async process(input:Input,memory:Memory,version:number,run:(patient:Patient,message:Input,memory:Memory,reset:boolean)=>Promise<BookingReply|null>):Promise<BookingReply>{
  const prefix='secretary:'+createHash('sha256').update(this.scope+'|'+input.contact).digest('hex');
  const cache=await this.storage.get<{message:string;result:BookingReply}>(prefix+':'+input.request_id);
  if(cache){if(cache.message!==input.message)throw new AppError('request_conflict',409);return cache.result;}
  const state=await this.storage.get<State>(prefix)??{},text=normalize(input.message);
  const reset=state.version!==version;state.version=version;
  if(reset){state.needsReset=true;delete state.pending;delete state.candidate;}
  const save=async(result:BookingReply)=>{await this.storage.put(prefix,state);await this.storage.put(prefix+':'+input.request_id,{message:input.message,result});return result;};
  const reply=(reply:string)=>save({reply});
  // These facts are operator-owned. A later retriever can supply reviewed administrative FAQs.
  if(/^(oi|ola|bom dia|boa tarde|boa noite|oi tudo bem)$/.test(text))return reply('Olá! Sou a secretária virtual da '+this.clinic.name+'. Posso cadastrar pacientes de teste, consultar horários, marcar, remarcar e cancelar consultas. Como posso ajudar?');
  if(/^(quais medicos atendem|quais profissionais|quais profissionais atendem)$/.test(text))return reply('Profissionais configurados para os testes: '+this.clinic.professionals.map(p=>p.name).join('; ')+'.');
  if(/^(quais servicos(?: voces tem)?|quais especialidades(?: voces tem)?)$/.test(text))return reply('Motivos administrativos disponíveis: '+this.clinic.services.join('; ')+'. Consultas de 30 minutos. Não realizo avaliação clínica.');
  if(/^(qual (?:o )?horario de funcionamento|qual (?:o )?expediente)$/.test(text)){const time=(n:number)=>String(Math.floor(n/60)).padStart(2,'0')+':'+String(n%60).padStart(2,'0');return reply('Expediente de teste: '+this.clinic.hours.weekdays.map(d=>['domingo','segunda-feira','terça-feira','quarta-feira','quinta-feira','sexta-feira','sábado'][d]).join(', ')+', '+time(this.clinic.hours.open)+' às '+time(this.clinic.hours.close)+', São Paulo. Horário livre será consultado na agenda.');}
  if(/^(quais (?:as )?regras de (?:agendamento|cancelamento)|quais convenios|aceita convenio|qual (?:o )?valor|quanto custa)$/.test(text))return reply('Agendamento, remarcação e cancelamento exigem sua confirmação. Convênio informado não confirma cobertura ou aceitação. Valores e regras comerciais ainda precisam ser cadastrados pela Ambern. Posso encaminhar para atendimento humano.');
  const faq=this.clinic.faq.find(f=>normalize(f.question)===text);if(faq)return reply(faq.answer);
  if(/^(desistir|cancelar cadastro)$/.test(text)&&!state.patient){delete state.pending;delete state.candidate;delete state.phone;delete state.name;delete state.insurance;return reply('Cadastro de teste interrompido. Nenhuma consulta foi marcada.');}
  const booking=/\b(agendar|marcar|remarcar|desmarcar|cancelar|consultas?|horarios?|motivo|objetivo)\b/.test(text);
  if(!state.patient){
   if(!state.pending&&!booking&&!normalizePhone(input.message))return reply('Posso ajudar com o cadastro e a agenda. Diga “quero marcar uma consulta” ou solicite atendimento humano.');
   if(!state.pending)state.pending=booking?input.message:'minhas consultas';
   if(state.candidate){
    if(/^(sim|confirmo|sou eu)$/.test(text)){state.patient=state.candidate;delete state.candidate;}
    else if(/^(nao|nao sou eu)$/.test(text)){delete state.candidate;delete state.phone;return reply('Informe outro telefone fictício. Números compartilhados precisam de conferência humana antes de vincular um cadastro.');}
    else return reply('Confirme se deseja usar esse cadastro de teste: responda “sim” ou “não”.');
   }else{
    const phone=normalizePhone(input.message);
    if(phone){state.phone=phone;const existing=await this.patients.patient(phone);if(existing){state.candidate=existing;return reply('Encontrei o cadastro de teste de '+existing.name+'. No simulador administrativo, deseja utilizá-lo? Responda “sim” ou “não”.');}}
    const explicit=input.message.trim().match(/^(?:meu nome [ée]|me chamo)\s+([\p{L}][\p{L} .'’-]{1,79})[.!]?$/iu)?.[1];
    if(explicit)state.name=explicit;
    if(!state.phone)return reply('Informe um telefone fictício com DDD para localizar ou criar o cadastro de teste. Exemplo: (11) 99999-0001.');
    if(!state.name){if(/^[\p{L}][\p{L} .'’-]{1,79}$/u.test(input.message)&&!booking&&!/^(sim|nao)$/.test(text)&&!phone)state.name=input.message.trim();else return reply('Como você se chama? Informe o nome do paciente de teste.');}
    if(state.insurance===undefined){if(/^(sim|tenho convenio|com convenio)$/.test(text))state.insurance=true;else if(/^(nao|nao tenho convenio|sem convenio|particular)$/.test(text))state.insurance=false;else return reply('O paciente possui convênio? Responda “sim” ou “não”. Isso não confirma cobertura nem aceitação pela clínica.');}
    state.patient=await this.patients.patient(state.phone,state.name,state.insurance)??undefined;
    if(!state.patient)throw new AppError('database_failed',503);
   }
  }
  const patient=state.patient!;
  // Only this authenticated playground can bind by typed phone. Never reuse this in WhatsApp.
  if(/^(meus dados|qual (?:e )?meu nome|o que voce (?:tem registrado|lembra) sobre mim)$/.test(text))return save({reply:'Cadastro de teste: '+patient.name+'; telefone '+patient.phone+'; convênio: '+(patient.insurance?'sim':'não')+'. Cobertura não verificada.',memory:{...memory,name:patient.name}});
  const message=state.pending??input.message;await this.storage.put(prefix,state);
  const result=await run(patient,{...input,message},{...memory,name:patient.name},state.needsReset===true);delete state.pending;delete state.needsReset;
  return save(result?{...result,memory:{...memory,...result.memory,name:patient.name}}:{reply:'Vamos continuar. Você quer marcar uma consulta, mudar o dia ou motivo de uma já agendada, ou cancelar?',memory:{...memory,name:patient.name}});
 }
}


import {createHash,randomUUID} from 'node:crypto';
import {clinicHours,appointmentRules,serviceDuration,type ClinicConfig} from './clinic-config.ts';
import {locationReply} from './location.ts';
import {procedureEligibility} from './procedures.ts';
import {AppError} from './core.ts';
import type {Input} from './core.ts';
import type {Memory} from './memory.ts';
import type {CalendarStorage} from './google-calendar.ts';
export type BookingCommand={procedure?:string;insurance?:boolean;insurance_name?:string;action:'create'|'update'|'move'|'reason'|'cancel'|'list'|'confirm'|'reject'|'select';service?:string;day?:string;time?:string;period?:'morning'|'afternoon';professional?:string;selection?:number;patient_report?:string};
export type BookingReply={reply:string;memory?:Memory;state?:'handoff'};
export type Appointment={procedure?:string;procedure_name?:string;insurance?:boolean;insurance_name?:string;id:string;name:string;service:string;start:string;end:string;etag:string;operation:string;professional?:string;patient_report?:string};
export interface BookingCalendar {
 ready():Promise<void>;
 confirmed?(value:Appointment):Promise<void>;
 changed?(kind:'create'|'move'|'reason'|'cancel',value:Appointment,previous?:Appointment):Promise<void>;
 get(id:string,professional?:string):Promise<Appointment|null>;
 occupied(start:string,end:string,exclude?:string,professional?:string):Promise<{start:string;end:string}[]>;
 remove?(id:string,etag:string,professional?:string):Promise<void>;
 write(value:Appointment,owner:string,create:boolean,etag?:string):Promise<Appointment>;
}
export const bookingServices=['Dermatologia','Retorno de cirurgia','Clínica geral'];
const norm=(s:string)=>s.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().trim().replace(/[.!?]+$/,'');
const service=(s:string)=>bookingServices.find(x=>norm(x)===norm(s))??(/^(dermatologica|dermatologista)$/.test(norm(s))?'Dermatologia':undefined);
const minute=60000;
const dayText=(date:Date)=>new Date(date.getTime()-180*minute).toISOString().slice(0,10);
export function appointmentTime(text:string,now:number):{day:string;start?:string}|null {
 const s=norm(text).replace(/^(?:para|pra|no dia|dia)\s+/,'');
 const m=s.match(/^(hoje|amanha|\d{4}-\d{2}-\d{2}|\d{2}\/\d{2}\/\d{4})(?:\s+(?:as?\s+)?([01]?\d|2[0-3])(?:h([0-5]\d)?|:([0-5]\d)))?$/);
 if(!m)return null;
 const day=m[1]==='hoje'?dayText(new Date(now)):m[1]==='amanha'?dayText(new Date(now+86400000)):m[1]!.includes('/')?m[1]!.split('/').reverse().join('-'):m[1]!;
 if(!Number.isFinite(Date.parse(day))||new Date(day+'T12:00:00Z').toISOString().slice(0,10)!==day)return null;
 return {day,...(m[2]!==undefined?{start:day+'T'+m[2].padStart(2,'0')+':'+(m[3]??m[4]??'00')+':00-03:00'}:{})};
}
export function allowedTime(start:string,now:number):boolean {
 const time=Date.parse(start),local=new Date(time-180*minute),h=local.getUTCHours()*60+local.getUTCMinutes(),day=local.getUTCDay();
 return Number.isFinite(time)&&time>=now+30*minute&&time<=now+90*86400000&&day>=1&&day<=5&&h>=480&&h+30<=1080&&h%30===0;
}
const duration=(a:Pick<Appointment,'start'|'end'>)=>Math.round((Date.parse(a.end)-Date.parse(a.start))/minute);
const label=(a:Pick<Appointment,'service'|'start'|'end'>)=>a.service+' — '+new Date(a.start).toLocaleString('pt-BR',{timeZone:'America/Sao_Paulo',dateStyle:'short',timeStyle:'short'})+' (São Paulo), '+duration(a)+' minutos';
type Draft={procedure?:string;insurance?:boolean;insurance_name?:string;kind:'create'|'reason'|'move'|'cancel';name?:string;service?:string;start?:string;day?:string;clock?:string;period?:'morning'|'afternoon';professional?:string;base?:Appointment;patient_report?:string};
type Proposal={id:string;expires:number;draft:Draft;target:Appointment};
type State={options?:{day:string;time:string}[];appointment?:Appointment;appointments?:Appointment[];selection?:{message:string;ids:string[];expires:number;command?:BookingCommand};draft?:Draft;proposal?:Proposal;operation?:Proposal};
const same=(a:Appointment,b:Appointment)=>a.procedure===b.procedure&&a.procedure_name===b.procedure_name&&a.insurance===b.insurance&&a.insurance_name===b.insurance_name&&a.professional===b.professional&&a.id===b.id&&a.name===b.name&&a.service===b.service&&Date.parse(a.start)===Date.parse(b.start)&&Date.parse(a.end)===Date.parse(b.end);
export class BookingEngine {
 constructor(private storage:CalendarStorage,private calendar:BookingCalendar,private scope:string,private now:()=>number=Date.now,private options?:{clinic:ClinicConfig;ownerContact:string}){}
 async context(contact:string){
  const owner=createHash('sha256').update(this.scope+'|'+(this.options?.ownerContact??contact)).digest('hex');
  const state=await this.storage.get<State>('booking:'+owner+(this.options?':'+contact:''));
  return {draft:state?.draft?{kind:state.draft.kind,procedure:state.draft.procedure,service:state.draft.service,day:state.draft.day,start:state.draft.start,professional:state.draft.professional,period:state.draft.period,clock:state.draft.clock}:undefined,proposal:!!state?.proposal,selection:!!state?.selection,options:state?.options,appointments:(state?.appointments??[]).map(a=>({service:a.service,start:a.start,professional:a.professional})),preview:state?.proposal?{kind:state.proposal.draft.kind,service:state.proposal.target.service,start:state.proposal.target.start}:undefined};
 }
 async reset(contact:string,keepDraft=false){
  const owner=createHash('sha256').update(this.scope+'|'+(this.options?.ownerContact??contact)).digest('hex');
  const key='booking:'+owner+(this.options?':'+contact:'');
  const state=await this.storage.get<State>(key);if(state){if(!keepDraft)delete state.draft;delete state.options;delete state.proposal;delete state.selection;await this.storage.put(key,state);}
 }
 async handle(input:Input,memory:Memory,command?:BookingCommand):Promise<BookingReply|null>{
  const owner=createHash('sha256').update(this.scope+'|'+(this.options?.ownerContact??input.contact)).digest('hex');
  const key='booking:'+owner+(this.options?':'+input.contact:''),state=await this.storage.get<State>(key)??{};
  const replayKey='booking-reply:'+owner+':'+input.request_id;
  const replay=await this.storage.get<{message:string;result:BookingReply}>(replayKey);
  if(replay){if(replay.message!==input.message)throw new AppError('request_conflict',409);return replay.result;}
  let text=command?({list:'minhas consultas',confirm:'confirmo',reject:'não',select:String(command.selection)} as Record<string,string>)[command.action]??'':norm(input.message),picked=false,clearJournal=false;
  // Structured commands are internal only; transport input cannot supply them.
  if(command){
   if(command.procedure!==undefined&&!this.options?.clinic.procedures?.some(p=>p.id===command?.procedure))throw new AppError('invalid_booking_command',400);
   if(command.insurance!==undefined&&typeof command.insurance!=='boolean'||command.insurance_name!==undefined&&(typeof command.insurance_name!=='string'||command.insurance_name.length>100))throw new AppError('invalid_booking_command',400);
   if(command.service!==undefined&&!this.options?.clinic.services.includes(command.service))throw new AppError('invalid_booking_command',400);
   if(command.professional!==undefined&&!this.options?.clinic.professionals.some(p=>p.id===command?.professional))throw new AppError('invalid_booking_command',400);
   if(command.day!==undefined&&(!/^\d{4}-\d{2}-\d{2}$/.test(command.day)||!Number.isFinite(Date.parse(command.day))||new Date(command.day+'T12:00:00Z').toISOString().slice(0,10)!==command.day))throw new AppError('invalid_booking_command',400);
   if(command.time!==undefined&&!/^([01]\d|2[0-3]):[0-5]\d$/.test(command.time))throw new AppError('invalid_booking_command',400);
   if(command.period!==undefined&&!['morning','afternoon'].includes(command.period))throw new AppError('invalid_booking_command',400);
  }
  const clinic=this.options?.clinic,services=clinic?.services??bookingServices;
  const chooseService=(text:string)=>services.find(s=>norm(s)===norm(text))??services.find(s=>s===service(text));
  const policies=appointmentRules(clinic),buffer=policies.buffer_minutes*minute;
  const rules=(start:string,minutes=30,professional?:string)=>{if(!clinic)return allowedTime(start,this.now());const n=Date.parse(start),local=new Date(n-180*minute),h=local.getUTCHours()*60+local.getUTCMinutes(),hours=clinicHours(clinic,local.getUTCDay(),professional);return Number.isFinite(n)&&n>=this.now()+policies.min_notice_minutes*minute&&n<=this.now()+policies.horizon_days*86400000&&!!hours&&h>=hours.open&&h+minutes<=hours.close&&h%(clinic.service_details||clinic.appointment_rules?15:30)===0;};
  const mutationAllowed=(kind:string,base?:Appointment)=>!base||Date.parse(base.start)-this.now()>=(kind==='cancel'?policies.cancel_notice_hours:policies.move_notice_hours)*3600000;
  const handoff=async()=>{delete state.proposal;delete state.draft;delete state.options;return save('Este pedido está dentro do prazo reservado à equipe. Vou encaminhar para uma pessoa conferir a consulta; nenhuma alteração foi feita.','handoff');};
  const occupied=(a:Appointment,exclude?:string)=>this.calendar.occupied(new Date(Date.parse(a.start)-buffer).toISOString(),new Date(Date.parse(a.end)+buffer).toISOString(),exclude,a.professional);
  const describe=(a:Appointment)=>label(a)+(a.procedure_name?' · avaliação sobre '+a.procedure_name:'')+(a.professional?' · '+(clinic?.professionals.find(p=>p.id===a.professional)?.name??'profissional indisponível'):'');
  const get=(a:Appointment)=>this.calendar.get(a.id,a.professional);
  if(clinic){state.appointments=await this.storage.get<Appointment[]>('appointments:'+owner)??[];state.operation=await this.storage.get<Proposal>('booking-operation:'+owner);}

  const save=async(reply:string,stateFlag?:'handoff'):Promise<BookingReply>=>{
   await this.storage.put(key,state);
   if(clinic){await this.storage.put('appointments:'+owner,state.appointments??[]);if(clearJournal)await this.storage.delete('booking-operation:'+owner);}
   const a=state.appointment;
   const result:BookingReply={reply,...(stateFlag?{state:stateFlag}:{}),...(a?{memory:{...memory,name:a.name,specialty:a.service,preference:label(a).slice(0,120),collecting:false}}:{})};
   await this.storage.put(replayKey,{message:input.message,result});return result;
  };
  const complete=async(p:Proposal,a:Appointment)=>{
   if(!same(a,p.target)||a.operation!==p.id){
    const fields=['id','name','service','professional','procedure','procedure_name','insurance','insurance_name','operation'] as const;
    await this.storage.put('last-calendar-error',{code:'booking_uncertain',status:200,method:'VERIFY',phase:'confirmation_mismatch',fields:fields.filter(k=>a[k]!==p.target[k]),time_mismatch:Date.parse(a.start)!==Date.parse(p.target.start)||Date.parse(a.end)!==Date.parse(p.target.end),at:new Date(this.now()).toISOString()}).catch(()=>undefined);
    throw new AppError('booking_uncertain',503);
   }
   await this.calendar.changed?.(p.draft.kind,a,p.draft.base);
   if(p.draft.kind==='create')await this.calendar.confirmed?.(a);
   state.appointment=a;if(clinic)state.appointments=[...(state.appointments??[]).filter(e=>e.id!==a.id),a];delete state.operation;
   if(clinic)clearJournal=true;delete state.proposal;delete state.draft;delete state.options;
   const prefix=p.draft.kind==='create'?'Consulta de demonstração confirmada':p.draft.kind==='reason'?'Motivo atualizado; data e horário preservados':'Consulta remarcada; motivo preservado';
   return save(clinic?(p.draft.kind==='create'?'Sua consulta está confirmada':p.draft.kind==='reason'?'Motivo atualizado, mantendo o dia e o horário':'Sua consulta foi remarcada')+': '+describe(a)+'.'+(p.draft.kind==='create'&&clinic.location?.send_on_confirmation&&clinic.location.maps_url?'\n'+locationReply(clinic):''):prefix+': '+describe(a)+'. Identificador do evento: '+a.id+'.');
  };
  if(/^(quais servicos|quais servicos voces tem|quais especialidades|quais especialidades voces tem)$/.test(text))return save('Para agendamento na agenda de demonstração DR ELON MUSK: '+services.join(', ')+'. Todos duram 30 minutos. Segunda a sexta, das 08h às 18h, fuso São Paulo. Use dados fictícios.');
  // An interrupted write is reconciled by its stored operation marker. Never blindly resend it.
  if(state.operation){
   await this.calendar.ready();const actual=await get(state.operation.target);
   if(state.operation.draft.kind==='cancel'&&!actual){await this.calendar.changed?.('cancel',state.operation.target,state.operation.draft.base);const id=state.operation.target.id;state.appointments=(state.appointments??[]).filter(a=>a.id!==id);delete state.operation;delete state.proposal;delete state.draft;delete state.options;delete state.appointment;clearJournal=true;return save('Cancelamento confirmado na agenda.');}
   if(actual&&actual.operation===state.operation.id)return complete(state.operation,actual);
   // An old failed CREATE can be released only after a successful read finds no
   // event in the unchanged primary calendar. Revalidate; require new consent.
   let primary:string|undefined;try{primary=JSON.parse(this.scope)[2];}catch{ /* Legacy scope cannot prove the calendar identity. */ }
   const targetCalendar=clinic?.professionals.find(p=>p.id===state.operation!.target.professional)?.calendar_id;
   if(clinic&&!actual&&state.operation.draft.kind==='create'&&this.now()>state.operation.expires+minute&&primary&&(targetCalendar===primary||!state.operation.target.professional)){
    state.draft=state.operation.draft;delete state.operation;delete state.proposal;clearJournal=true;
    await save('A conferência não encontrou a reserva anterior. Nenhuma consulta foi confirmada.');
    const fresh=await this.handle({...input,request_id:randomUUID()},memory,{action:'update'});
    if(fresh){const result={...fresh,reply:'A conferência não encontrou a reserva anterior. Consultei a agenda novamente; é necessária uma nova confirmação. '+fresh.reply};await this.storage.put(replayKey,{message:input.message,result});return result;}
   }
   return save('Existe uma alteração com resultado incerto. Não vou repetir nem criar outro evento. Vou encaminhar à equipe para conferir a agenda; a IA ficará pausada.','handoff');
  }
  if(clinic&&/^(minhas consultas|minha consulta|ver consultas|ver consulta)$/.test(text)){
   await this.calendar.ready();const live:Appointment[]=[];
   for(const a of state.appointments??[]){const current=await get(a);if(current&&Date.parse(current.end)>this.now())live.push(current);}
   state.appointments=live;delete state.appointment;
   return save(live.length?'Estas são suas consultas:\n'+live.map((a,i)=>(i+1)+'. '+describe(a)).join('\n')+'\nQuer ajustar alguma delas?':'Você ainda não tem consultas futuras neste cadastro. Quer marcar uma?');
  }
  if(clinic&&state.selection){
   const pick=text.match(/^(?:consulta )?([1-9]|[1-9][0-9])$/);
   if(pick){const selection=state.selection;if(selection.expires<this.now()){delete state.selection;return save('A seleção expirou. Faça novamente o pedido.');}const id=selection.ids[Number(pick[1])-1],a=state.appointments?.find(e=>e.id===id);if(!a)return save('Escolha um dos números da lista.');state.appointment=a;picked=true;text=selection.message;command=selection.command;delete state.selection;}
   else if(/^(nao|desistir|cancelar alteracao)$/.test(text)){delete state.selection;return save('Seleção descartada. Nenhum evento foi alterado.');}
   else delete state.selection;
  }
  if(/^(minha consulta|qual (?:e )?(?:a )?minha consulta|ver consulta|o que voce (?:tem registrado|lembra) sobre mim|quais (?:sao )?(?:os )?meus dados)$/.test(text)&&state.appointment){
   await this.calendar.ready();const actual=await get(state.appointment);
   if(!actual)return save('O evento não está mais disponível no Google Calendar. Solicite atendimento humano.');
   state.appointment=actual;return save('Consulta registrada na agenda de demonstração: '+label(actual)+'. Evento: '+actual.id+'.');
  }
  if(/^(nao|nao confirmo|desistir|cancelar alteracao)$/.test(text)&&(state.proposal||state.draft)){
   delete state.proposal;delete state.draft;delete state.options;return save('Proposta descartada. Nenhum evento foi alterado.');
  }
  if(/^(sim|confirmo|confirmar|pode confirmar)$/.test(text)){
   const p=state.proposal;
   if(!p)return save('Não há uma proposta pendente. Informe o que deseja agendar ou alterar.');
   if(p.expires<this.now()){delete state.proposal;await this.storage.put(key,state);if(!clinic)return save('A proposta expirou. Informe novamente a data e o horário para consultar a agenda.');const fresh=await this.handle({...input,request_id:randomUUID()},memory,p.draft.kind==='cancel'?{action:'cancel'}:{action:'update'});if(!fresh)return null;const result={...fresh,reply:'A proposta anterior expirou. Consultei a agenda novamente mantendo seus dados. '+fresh.reply};await this.storage.put(replayKey,{message:input.message,result});return result;}
   await this.calendar.ready();
   if(p.draft.kind!=='create'){
    const current=await get(p.target);
    if(!current||current.etag!==p.draft.base?.etag){delete state.proposal;delete state.draft;delete state.options;return save('A consulta foi alterada fora desta conversa. Consulte “minha consulta” e solicite a alteração novamente.');}
   }
   if(clinic&&p.draft.kind==='create'&&(!clinic.services.includes(p.target.service)||!clinic.professionals.some(x=>x.id===p.target.professional&&(!x.services||x.services.includes(p.target.service))))){delete state.proposal;delete state.draft;delete state.options;return save('Os atendimentos ou profissionais da clínica mudaram. Vamos conferir novamente o pedido antes de marcar?');}
   if(clinic&&p.draft.kind==='create'&&p.target.procedure){const procedure=clinic.procedures?.find(x=>x.id===p.target.procedure);if(!procedure||procedure.name!==p.target.procedure_name||procedure.evaluation_service!==p.target.service||!p.target.professional||procedureEligibility(clinic,procedure,p.target.professional,p.target.insurance,p.target.insurance_name)!=='allowed'){delete state.proposal;return save('Os vínculos do procedimento ou do convênio mudaram. Vamos conferir o profissional e a modalidade antes de reservar?');}}
   if(clinic&&p.draft.kind==='create'&&duration(p.target)!==serviceDuration(clinic,p.target.service)){
    delete state.proposal;await this.storage.put(key,state);
    const fresh=await this.handle({...input,request_id:randomUUID()},memory,{action:'update'});if(!fresh)return null;
    const result={...fresh,reply:'A duração do atendimento foi atualizada pela clínica. '+fresh.reply};await this.storage.put(replayKey,{message:input.message,result});return result;
   }
   if((p.draft.kind==='cancel'||p.draft.kind==='move')&&!mutationAllowed(p.draft.kind,p.draft.base))return handoff();
   if(p.draft.kind==='cancel'){
    if(!this.calendar.remove)throw new AppError('booking_cancel_unavailable',503);
    state.operation=p;await this.storage.put(key,state);await this.storage.put('booking-operation:'+owner,p);
    try{await this.calendar.remove(p.target.id,p.draft.base!.etag,p.target.professional);}
    catch(e){if(e instanceof AppError&&['booking_conflict','calendar_permission_denied','calendar_write_rejected','calendar_event_not_found','calendar_reconnect_required','calendar_api_disabled','inbox_superseded','conversation_interrupted','widget_session_revoked'].includes(e.code)){delete state.operation;delete state.proposal;delete state.draft;delete state.options;await this.storage.delete('booking-operation:'+owner);await this.storage.put(key,state);}throw e;}
    await this.calendar.changed?.('cancel',p.target,p.draft.base);
    state.appointments=(state.appointments??[]).filter(a=>a.id!==p.target.id);delete state.appointment;delete state.operation;delete state.proposal;delete state.draft;delete state.options;clearJournal=true;
    return save('Consulta cancelada: '+describe(p.target)+'.');
   }
   if(p.draft.kind!=='reason'&&!rules(p.target.start,duration(p.target),p.target.professional)){delete state.proposal;return save('Esse horário não atende mais às regras. Escolha outro horário.');}
   if(p.draft.kind!=='reason'&&(await occupied(p.target,p.draft.kind==='move'?p.target.id:undefined)).length){delete state.proposal;return save('Esse horário ficou ocupado. Nenhuma alteração foi feita. Escolha outro horário.');}
   // Durable intent precedes the external side effect. Google event ID/operation handles recovery.
   state.operation=p;await this.storage.put(key,state);if(clinic)await this.storage.put('booking-operation:'+owner,p);
   try{return await complete(p,await this.calendar.write(p.target,owner,p.draft.kind==='create',p.draft.base?.etag));}
   catch(error){
    if(error instanceof AppError&&['booking_conflict','calendar_permission_denied','calendar_write_scope_required','calendar_write_rejected','calendar_event_not_found','calendar_reconnect_required','calendar_api_disabled','inbox_superseded','conversation_interrupted','widget_session_revoked'].includes(error.code)){delete state.operation;delete state.proposal;delete state.draft;delete state.options;await this.storage.put(key,state);if(clinic)await this.storage.delete('booking-operation:'+owner);}
    throw error;
   }
  }
  const create=command?(command.action==='create'?['',command.service,'']:null):text.match(/^(?:(?:eu )?(?:quero|gostaria de|preciso|podemos|conseguimos) )?(?:marcar|agendar)(?: uma)? consulta(?: (?:de |com )?(.+?))?(?: (?:para|pra) (.+))?$/);
  const reason=command?(command.action==='reason'?['',command.service??'']:null):text.match(/^(?:(?:eu )?(?:quero|gostaria de) )?(?:mudar|alterar|trocar)(?: o)? (?:motivo|objetivo|servico|especialidade)(?: da (?:minha )?consulta)?(?: de .+?)? para (.+)$/);
  const move=command?(command.action==='move'?['','']:null):text.match(/^(?:(?:eu )?(?:quero|gostaria de) )?(?:remarcar(?: a (?:minha )?consulta)?|mudar a data(?: da (?:minha )?consulta)?)(?: (?:para|pra) (.+))?$/);
  const cancel=command?command.action==='cancel':clinic&&/^(?:(?:eu )?(?:quero|gostaria de) )?(?:cancelar|desmarcar)(?: a| minha| a minha)? consulta$/.test(text);
  if(create||reason||move||cancel){
   if(!clinic||!create)await this.calendar.ready();delete state.proposal;
   if(clinic&&!picked)delete state.appointment;
   if(create){
    if(clinic&&(state.appointments??[]).filter(a=>Date.parse(a.end)>this.now()).length>=20)return save('Este cadastro atingiu o limite de 20 consultas futuras no simulador. Solicite atendimento humano para conferir.');
    if(!clinic&&state.appointment)return save('Já existe uma consulta nesta conversa. Use “minha consulta”, “alterar o motivo para …” ou “remarcar para …”.');
    const requested=create[1]?chooseService(create[1]):undefined;
    if(create[1]&&!requested)return save('Na agenda de demonstração, os motivos disponíveis são: '+services.join(', ')+'. Faça um pedido de cada vez.');
    const previous=clinic&&state.draft?.kind==='create'?state.draft:undefined;
    const time=command?.day?{day:command.day,start:command.time?command.day+'T'+command.time+':00-03:00':undefined}:create[2]?appointmentTime(create[2],this.now()):null;
    state.draft={...previous,kind:'create',professional:command?.professional??previous?.professional??(clinic?.professionals.length===1?clinic.professionals[0]!.id:undefined),name:memory.name,service:requested??previous?.service,...(time?{start:time.start,day:time.day}:{})};
   }else{
    if(clinic&&!state.appointment){
     const candidates:Appointment[]=[];for(const a of state.appointments??[]){const actual=await get(a);if(actual&&Date.parse(actual.end)>this.now())candidates.push(actual);}
     state.appointments=candidates;
     if(candidates.length>1){state.selection={message:text,...(command?{command}:{}),ids:candidates.map(a=>a.id),expires:this.now()+10*minute};return save('Qual consulta deseja alterar? '+candidates.map((a,i)=>(i+1)+'. '+describe(a)).join('; ')+'. Qual delas?');}
     state.appointment=candidates[0];
    }
    if(!state.appointment)return save(clinic?'Não encontrei uma consulta futura no seu cadastro. Você quer marcar uma?':'Não há consulta vinculada a esta conversa. Faça o agendamento nesta mesma conversa primeiro.');
    const current=await get(state.appointment);
    if(!current)return save('A consulta não foi encontrada no Google. Solicite atendimento humano.');
    state.appointment=current;
    if((cancel||move)&&!mutationAllowed(cancel?'cancel':'move',current))return handoff();
    if(cancel){const target={...current,operation:randomUUID()};state.proposal={id:target.operation,expires:this.now()+10*minute,draft:{kind:'cancel',base:current},target};delete state.draft;return save('Cancelar '+describe(current)+'? Você confirma o cancelamento? Se preferir, podemos manter a consulta.');}
    if(reason){const requested=chooseService(reason[1]!);if(!requested)return save('Escolha um único motivo: '+services.join(', ')+'. A data será preservada.');state.draft={kind:'reason',professional:current.professional,name:current.name,service:requested,start:current.start,base:current};}
    else state.draft={kind:'move',professional:current.professional,name:current.name,service:current.service,start:move![1]?appointmentTime(move![1]!,this.now())?.start:undefined,day:move![1]?appointmentTime(move![1]!,this.now())?.day:undefined,base:current};
   }
  }else if(state.draft&&command?.action!=='update'){
   const name=input.message.trim().match(/^(?:meu nome [ée]|me chamo)\s+([\p{L}][\p{L} .'’-]{1,79})[.!]?$/iu)?.[1];
   const clock=text.match(/^(?:as? )?([01]?\d|2[0-3])(?:h([0-5]\d)?|:([0-5]\d))$/);
   const chosen=chooseService(text),time=appointmentTime(text,this.now());
   const professional=clinic?.professionals.find(p=>norm(p.name)===text||p.id===text||norm('profissional '+p.id)===text);
   if(professional&&state.draft.kind==='create')state.draft.professional=professional.id;
   else if(name&&state.draft.kind==='create'){if(clinic)return save('O agendamento usa o nome do cadastro vinculado. Para corrigir esse cadastro, solicite atendimento humano.');state.draft.name=name;}
   else if(chosen&&state.draft.kind==='create')state.draft.service=chosen;
   else if(time&&state.draft.kind!=='reason'){state.draft.start=time.start;state.draft.day=time.day;}
   else if(clock&&(state.draft.start||state.draft.day)&&state.draft.kind!=='reason')state.draft.start=(state.draft.day??dayText(new Date(state.draft.start!)))+'T'+clock[1]!.padStart(2,'0')+':'+(clock[2]??clock[3]??'00')+':00-03:00';
   else if(!time)return null;
   delete state.proposal;
  }else if(!state.draft||command?.action!=='update')return null;
  const d=state.draft!;
  if(command){
   const changing=command.service||command.day||command.time||command.professional||command.period;
   if(changing){delete state.proposal;delete state.options;}
   if(d.kind==='create'){if(command.procedure){if(d.procedure!==command.procedure&&!command.professional)delete d.professional;d.procedure=command.procedure;}if(command.insurance!==undefined){d.insurance=command.insurance;if(!command.insurance)delete d.insurance_name;}if(command.insurance_name)d.insurance_name=command.insurance_name;}
   if(command.patient_report&&d.kind==='create')d.patient_report=command.patient_report.slice(0,800);
   if(command.service&&d.kind==='create')d.service=command.service;
   if(command.professional&&d.kind==='create')d.professional=command.professional;
   if(command.period&&d.kind!=='reason'){d.day??=d.start?.slice(0,10);d.period=command.period;delete d.start;delete d.clock;}
   if(command.day&&d.kind!=='reason'){d.day=command.day;delete d.start;}
   if(command.time&&d.kind!=='reason'){d.clock=command.time;delete d.period;}
   if(d.kind!=='reason'&&d.clock&&(command.time||command.day)){const day=d.day??(d.start?dayText(new Date(d.start)):undefined);if(day)d.start=day+'T'+d.clock+':00-03:00';else return save('Às '+d.clock+', certo. Para qual dia?');}
  }
  if(clinic&&d.kind==='create'&&d.procedure){const procedure=clinic.procedures?.find(p=>p.id===d.procedure);if(!procedure)return save('Esse procedimento não está mais no catálogo. Solicite atendimento humano.');d.service=procedure.evaluation_service;const eligible=procedure.providers.filter(l=>procedureEligibility(clinic,procedure,l.professional_id,d.insurance,d.insurance_name)==='allowed');
   if(!d.professional&&eligible.length===1)d.professional=eligible[0]!.professional_id;
   if(d.professional&&procedureEligibility(clinic,procedure,d.professional,d.insurance,d.insurance_name)!=='allowed')return save('Esse profissional ou convênio não está habilitado para a avaliação de '+procedure.name+'. Podemos ajustar o profissional ou a modalidade de pagamento?');
   if(!eligible.length)return save('Para esta avaliação, precisamos conferir o convênio ou escolher atendimento particular com a equipe. Nenhuma reserva foi feita.');
   if(!d.professional)return save('Quem você prefere para avaliar '+procedure.name+'? '+eligible.map(l=>clinic.professionals.find(p=>p.id===l.professional_id)!.name).join(' ou ')+'.');
  }
  if(clinic&&!d.professional)return save('Qual profissional? '+clinic.professionals.map(p=>p.name).join('; ')+'. Com quem você prefere?');
  if(clinic&&d.service&&clinic.professionals.find(p=>p.id===d.professional)?.services&&!clinic.professionals.find(p=>p.id===d.professional)!.services!.includes(d.service))return save('Esse atendimento não está cadastrado para o profissional escolhido. Podemos selecionar outro atendimento ou profissional?');
  const minutes=d.base?duration(d.base):serviceDuration(clinic,d.service);
  if(!d.name)return save('Para a consulta de demonstração, informe “Meu nome é …”.');
  if(!d.service)return save('Qual atendimento deseja agendar: '+services.join(' ou ')+'?');
  if(!d.start){
   const requested=appointmentTime(command?d.day??text:create?.[2]??move?.[1]??d.day??text,this.now());
   if(requested&&!requested.start){
    const min=requested.day+'T00:00:00-03:00',max=new Date(Date.parse(min)+86400000).toISOString();
    if(Date.parse(min)>this.now()+policies.horizon_days*86400000||Date.parse(max)<this.now())return save('Escolha uma data futura, até '+policies.horizon_days+' dias.');
    await this.storage.put(key,state);await this.calendar.ready();
    const busy=await this.calendar.occupied(new Date(Date.parse(min)-buffer).toISOString(),new Date(Date.parse(max)+buffer).toISOString(),d.kind==='move'?d.base?.id:undefined,d.professional),options:string[]=[];
    for(let h=0;h<24;h++)for(const m of clinic?['00','15','30','45']:['00','30']){const start=requested.day+'T'+String(h).padStart(2,'0')+':'+m+':00-03:00',a=Date.parse(start);if(rules(start,minutes,d.professional)&&!busy.some(b=>Date.parse(b.start)<a+minutes*minute+buffer&&Date.parse(b.end)>a-buffer))options.push(requested.day+' às '+String(h).padStart(2,'0')+':'+m);}
    d.day=requested.day;
    const morning=options.filter(o=>Number(o.slice(-5,-3))<12),afternoon=options.filter(o=>Number(o.slice(-5,-3))>=12);
    const matching=d.period==='morning'?morning:d.period==='afternoon'?afternoon:options;
    // Without a preference, include both periods rather than hiding the afternoon behind a limit.
    const shown=!d.period&&clinic&&morning.length&&afternoon.length?[...morning.slice(0,Math.max(3,6-Math.min(3,afternoon.length))),...afternoon.slice(0,Math.max(3,6-Math.min(3,morning.length)))]:matching.slice(0,6);
    state.options=shown.map(o=>({day:requested.day,time:o.slice(-5)}));
    const date=new Date(requested.day+'T12:00:00Z').toLocaleDateString('pt-BR',{timeZone:'America/Sao_Paulo',weekday:'long',day:'2-digit',month:'2-digit'});
    const period=d.period==='afternoon'?'à tarde':d.period==='morning'?'pela manhã':'';
    if(!matching.length&&d.period)return save('Não encontrei horários livres '+period+' para '+date+'. '+(options.length?'Posso consultar o outro período desse dia ou outra data?':'Quer que eu consulte outro dia?'));
    return save(matching.length?(clinic?'Encontrei estes horários'+(period?' '+period:'')+' para '+date+': '+state.options.map(o=>o.time).join(', ')+'. Qual fica melhor para você?':'Horários disponíveis agora: '+shown.join('; ')+'. Qual desses horários fica melhor para você? Ainda não há reserva.'):'Não há horários disponíveis nessa data dentro do expediente. Escolha outro dia.');
   }
   return save(clinic?'Qual data e horário você prefere? Se quiser, me diga só o dia e eu consulto as opções.':'Informe data e horário: por exemplo, “2026-10-05 às 15h” ou “amanhã às 15h”. Para consultar opções, informe apenas a data.');
  }
  if(d.kind!=='reason'&&!rules(d.start,minutes,d.professional)){const asked=new Date(d.start).toLocaleDateString('pt-BR',{timeZone:'America/Sao_Paulo',weekday:'long',day:'2-digit',month:'2-digit'});delete d.start;return save(clinic?'Você pediu '+asked+'. Esse horário está fora do expediente ou da antecedência permitida. Podemos escolher outro dia? Atendemos nos dias '+clinic.hours.weekdays.map(n=>['domingo','segunda','terça','quarta','quinta','sexta','sábado'][n]).join(', ')+', com consultas de '+minutes+' minutos e até '+policies.horizon_days+' dias à frente.':'Escolha segunda a sexta, entre 08h e 17h30, em intervalos de 30 minutos, com antecedência mínima de 30 minutos e até 90 dias. Fuso: São Paulo.');}
  await this.storage.put(key,state);await this.calendar.ready();
  const procedure=d.kind==='create'?clinic?.procedures?.find(p=>p.id===d.procedure):d.kind==='move'||d.service===d.base?.service?d.base:undefined;
  const catalog=procedure&&'evaluation_service' in procedure?{procedure:procedure.id,procedure_name:procedure.name,insurance:d.insurance,...(d.insurance_name?{insurance_name:d.insurance_name}:{})}:procedure&&'procedure' in procedure?{procedure:procedure.procedure,procedure_name:procedure.procedure_name,insurance:procedure.insurance,insurance_name:procedure.insurance_name}:{};
  const target:Appointment={...catalog,...(d.patient_report||d.base?.patient_report?{patient_report:d.patient_report??d.base?.patient_report}:{}),professional:d.professional,id:d.base?.id??createHash('sha256').update(owner+':'+input.request_id).digest('hex'),name:d.name,service:d.service,start:d.start,end:new Date(Date.parse(d.start)+minutes*minute).toISOString(),etag:d.base?.etag??'',operation:randomUUID()};
  if(d.kind!=='reason'&&(await occupied(target,d.kind==='move'?target.id:undefined)).length){delete d.start;return save('Esse horário está ocupado. Escolha outro dia ou horário. Nenhuma reserva foi feita.');}
  const p:Proposal={id:target.operation,expires:this.now()+10*minute,draft:structuredClone(d),target};state.proposal=p;
  const detail=d.kind==='create'?'Criar consulta para '+d.name:d.kind==='reason'?'Alterar apenas o motivo de '+d.base!.service+' para '+d.service:'Remarcar de '+label(d.base!)+' para o novo horário';
  return save(clinic?(d.kind==='create'?'Posso marcar para '+d.name+': ':d.kind==='reason'?'Vamos alterar apenas o motivo, de '+d.base!.service+' para ': 'Vamos mudar de '+label(d.base!)+' para ')+describe(target)+'. Posso confirmar?':detail+': '+describe(target)+'. Agenda de demonstração. Responda “confirmo” para executar ou “não” para descartar. Proposta válida por 10 minutos.');
 }
}


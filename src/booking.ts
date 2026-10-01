import {createHash,randomUUID} from 'node:crypto';
import {AppError} from './core.ts';
import type {Input} from './core.ts';
import type {Memory} from './memory.ts';
import type {CalendarStorage} from './google-calendar.ts';
export type BookingReply={reply:string;memory?:Memory};
export type Appointment={id:string;name:string;service:string;start:string;end:string;etag:string;operation:string};
export interface BookingCalendar {
 ready():Promise<void>;
 get(id:string):Promise<Appointment|null>;
 occupied(start:string,end:string,exclude?:string):Promise<{start:string;end:string}[]>;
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
const label=(a:Pick<Appointment,'service'|'start'>)=>a.service+' — '+new Date(a.start).toLocaleString('pt-BR',{timeZone:'America/Sao_Paulo',dateStyle:'short',timeStyle:'short'})+' (São Paulo), 30 minutos';
type Draft={kind:'create'|'reason'|'move';name?:string;service?:string;start?:string;day?:string;base?:Appointment};
type Proposal={id:string;expires:number;draft:Draft;target:Appointment};
type State={appointment?:Appointment;draft?:Draft;proposal?:Proposal;operation?:Proposal};
const same=(a:Appointment,b:Appointment)=>a.id===b.id&&a.name===b.name&&a.service===b.service&&Date.parse(a.start)===Date.parse(b.start)&&Date.parse(a.end)===Date.parse(b.end);
export class BookingEngine {
 constructor(private storage:CalendarStorage,private calendar:BookingCalendar,private scope:string,private now:()=>number=Date.now){}
 async handle(input:Input,memory:Memory):Promise<BookingReply|null>{
  const owner=createHash('sha256').update(this.scope+'|'+input.contact).digest('hex');
  const key='booking:'+owner,state=await this.storage.get<State>(key)??{};
  const replayKey='booking-reply:'+owner+':'+input.request_id;
  const replay=await this.storage.get<{message:string;result:BookingReply}>(replayKey);
  if(replay){if(replay.message!==input.message)throw new AppError('request_conflict',409);return replay.result;}
  const text=norm(input.message);
  const save=async(reply:string):Promise<BookingReply>=>{
   await this.storage.put(key,state);
   const a=state.appointment;
   const result:BookingReply={reply,...(a?{memory:{...memory,name:a.name,specialty:a.service,preference:label(a),collecting:false}}:{})};
   await this.storage.put(replayKey,{message:input.message,result});return result;
  };
  const complete=async(p:Proposal,a:Appointment)=>{
   if(!same(a,p.target)||a.operation!==p.id)throw new AppError('booking_uncertain',503);
   state.appointment=a;delete state.operation;delete state.proposal;delete state.draft;
   const prefix=p.draft.kind==='create'?'Consulta de demonstração confirmada':p.draft.kind==='reason'?'Motivo atualizado; data e horário preservados':'Consulta remarcada; motivo preservado';
   return save(prefix+': '+label(a)+'. Identificador do evento: '+a.id+'.');
  };
  if(/^(quais servicos|quais servicos voces tem|quais especialidades|quais especialidades voces tem)$/.test(text))return save('Para agendamento na agenda de demonstração DR ELON MUSK: '+bookingServices.join(', ')+'. Todos duram 30 minutos. Segunda a sexta, das 08h às 18h, fuso São Paulo. Use dados fictícios.');
  // An interrupted write is reconciled by its stored operation marker. Never blindly resend it.
  if(state.operation){
   await this.calendar.ready();const actual=await this.calendar.get(state.operation.target.id);
   if(actual&&actual.operation===state.operation.id)return complete(state.operation,actual);
   return save('Existe uma alteração com resultado incerto. Não vou repetir nem criar outro evento. Solicite atendimento humano para conferir a agenda.');
  }
  if(/^(minha consulta|qual (?:e )?(?:a )?minha consulta|ver consulta|o que voce (?:tem registrado|lembra) sobre mim|quais (?:sao )?(?:os )?meus dados)$/.test(text)&&state.appointment){
   await this.calendar.ready();const actual=await this.calendar.get(state.appointment.id);
   if(!actual)return save('O evento não está mais disponível no Google Calendar. Solicite atendimento humano.');
   state.appointment=actual;return save('Consulta registrada na agenda de demonstração: '+label(actual)+'. Evento: '+actual.id+'.');
  }
  if(/^(nao|nao confirmo|desistir|cancelar alteracao)$/.test(text)&&(state.proposal||state.draft)){
   delete state.proposal;delete state.draft;return save('Proposta descartada. Nenhum evento foi alterado.');
  }
  if(/^(sim|confirmo|confirmar|pode confirmar)$/.test(text)){
   const p=state.proposal;
   if(!p)return save('Não há uma proposta pendente. Informe o que deseja agendar ou alterar.');
   if(p.expires<this.now()){delete state.proposal;return save('A proposta expirou. Informe novamente a data e o horário para consultar a agenda.');}
   await this.calendar.ready();
   if(p.draft.kind!=='create'){
    const current=await this.calendar.get(p.target.id);
    if(!current||current.etag!==p.draft.base?.etag){delete state.proposal;delete state.draft;return save('A consulta foi alterada fora desta conversa. Consulte “minha consulta” e solicite a alteração novamente.');}
   }
   if(!allowedTime(p.target.start,this.now())){delete state.proposal;return save('Esse horário não atende mais às regras. Escolha outro horário.');}
   if(p.draft.kind!=='reason'&&(await this.calendar.occupied(p.target.start,p.target.end,p.draft.kind==='move'?p.target.id:undefined)).length){delete state.proposal;return save('Esse horário ficou ocupado. Nenhuma alteração foi feita. Escolha outro horário.');}
   // Durable intent precedes the external side effect. Google event ID/operation handles recovery.
   state.operation=p;await this.storage.put(key,state);
   try{return await complete(p,await this.calendar.write(p.target,owner,p.draft.kind==='create',p.draft.base?.etag));}
   catch(error){
    if(error instanceof AppError&&['booking_conflict','calendar_permission_denied','calendar_write_scope_required'].includes(error.code)){delete state.operation;delete state.proposal;delete state.draft;await this.storage.put(key,state);}
    throw error;
   }
  }
  const create=text.match(/^(?:(?:eu )?(?:quero|gostaria de|preciso|podemos|conseguimos) )?(?:marcar|agendar)(?: uma)? consulta(?: (?:de |com )?(.+?))?(?: (?:para|pra) (.+))?$/);
  const reason=text.match(/^(?:(?:eu )?(?:quero|gostaria de) )?(?:mudar|alterar|trocar)(?: o)? (?:motivo|objetivo|servico|especialidade)(?: da (?:minha )?consulta)?(?: de .+?)? para (.+)$/);
  const move=text.match(/^(?:(?:eu )?(?:quero|gostaria de) )?(?:remarcar(?: a (?:minha )?consulta)?|mudar a data(?: da (?:minha )?consulta)?)(?: (?:para|pra) (.+))?$/);
  if(create||reason||move){
   await this.calendar.ready();delete state.proposal;
   if(create){
    if(state.appointment)return save('Já existe uma consulta nesta conversa. Use “minha consulta”, “alterar o motivo para …” ou “remarcar para …”.');
    const requested=create[1]?service(create[1]):undefined;
    if(create[1]&&!requested)return save('Na agenda de demonstração, os motivos disponíveis são: '+bookingServices.join(', ')+'. Faça um pedido de cada vez.');
    const time=create[2]?appointmentTime(create[2],this.now()):null;
    state.draft={kind:'create',name:memory.name,service:requested,start:time?.start,day:time?.day};
   }else{
    if(!state.appointment)return save('Não há consulta vinculada a esta conversa. Faça o agendamento nesta mesma conversa primeiro.');
    const current=await this.calendar.get(state.appointment.id);
    if(!current)return save('A consulta não foi encontrada no Google. Solicite atendimento humano.');
    state.appointment=current;
    if(reason){const requested=service(reason[1]!);if(!requested)return save('Escolha um único motivo: '+bookingServices.join(', ')+'. A data será preservada.');state.draft={kind:'reason',name:current.name,service:requested,start:current.start,base:current};}
    else state.draft={kind:'move',name:current.name,service:current.service,start:move![1]?appointmentTime(move![1]!,this.now())?.start:undefined,base:current};
   }
  }else if(state.draft){
   const name=input.message.trim().match(/^(?:meu nome [ée]|me chamo)\s+([\p{L}][\p{L} .'’-]{1,79})[.!]?$/iu)?.[1];
   const clock=text.match(/^(?:as? )?([01]?\d|2[0-3])(?:h([0-5]\d)?|:([0-5]\d))$/);
   const chosen=service(text),time=appointmentTime(text,this.now());
   if(name&&state.draft.kind==='create')state.draft.name=name;
   else if(chosen&&state.draft.kind==='create')state.draft.service=chosen;
   else if(time&&state.draft.kind!=='reason'){state.draft.start=time.start;state.draft.day=time.day;}
   else if(clock&&state.draft.start&&state.draft.kind!=='reason')state.draft.start=dayText(new Date(state.draft.start))+'T'+clock[1]!.padStart(2,'0')+':'+(clock[2]??clock[3]??'00')+':00-03:00';
   else if(!time)return null;
   delete state.proposal;
  }else return null;
  const d=state.draft!;
  if(!d.name)return save('Para a consulta de demonstração, informe “Meu nome é …”.');
  if(!d.service)return save('Qual o motivo? '+bookingServices.join(', ')+'.');
  if(!d.start){
   const requested=appointmentTime(create?.[2]??move?.[1]??d.day??text,this.now());
   if(requested&&!requested.start){
    const min=requested.day+'T00:00:00-03:00',max=new Date(Date.parse(min)+86400000).toISOString();
    if(Date.parse(min)>this.now()+90*86400000||Date.parse(max)<this.now())return save('Escolha uma data futura, até 90 dias.');
    const busy=await this.calendar.occupied(min,max,d.kind==='move'?d.base?.id:undefined),options:string[]=[];
    for(let h=8;h<18;h++)for(const m of ['00','30']){const start=requested.day+'T'+String(h).padStart(2,'0')+':'+m+':00-03:00',a=Date.parse(start);if(allowedTime(start,this.now())&&!busy.some(b=>Date.parse(b.start)<a+30*minute&&Date.parse(b.end)>a))options.push(requested.day+' às '+String(h).padStart(2,'0')+':'+m);}
    return save(options.length?'Horários disponíveis agora: '+options.slice(0,6).join('; ')+'. Responda com a data e o horário desejados. Ainda não há reserva.':'Não há horários disponíveis nessa data dentro do expediente. Escolha outro dia.');
   }
   return save('Informe data e horário: por exemplo, “2026-10-05 às 15h” ou “amanhã às 15h”. Para consultar opções, informe apenas a data.');
  }
  if(!allowedTime(d.start,this.now())){delete d.start;return save('Escolha segunda a sexta, entre 08h e 17h30, em intervalos de 30 minutos, com antecedência mínima de 30 minutos e até 90 dias. Fuso: São Paulo.');}
  const target:Appointment={id:d.base?.id??createHash('sha256').update(owner+':'+input.request_id).digest('hex'),name:d.name,service:d.service,start:d.start,end:new Date(Date.parse(d.start)+30*minute).toISOString(),etag:d.base?.etag??'',operation:randomUUID()};
  if(d.kind!=='reason'&&(await this.calendar.occupied(target.start,target.end,d.kind==='move'?target.id:undefined)).length){delete d.start;return save('Esse horário está ocupado. Escolha outro dia ou horário. Nenhuma reserva foi feita.');}
  const p:Proposal={id:target.operation,expires:this.now()+10*minute,draft:structuredClone(d),target};state.proposal=p;
  const detail=d.kind==='create'?'Criar consulta para '+d.name:d.kind==='reason'?'Alterar apenas o motivo de '+d.base!.service+' para '+d.service:'Remarcar de '+label(d.base!)+' para o novo horário';
  return save(detail+': '+label(target)+'. Agenda DR ELON MUSK, demonstração. Responda “confirmo” para executar ou “não” para descartar. Proposta válida por 10 minutos.');
 }
}

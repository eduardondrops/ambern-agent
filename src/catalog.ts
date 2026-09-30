import type {Decision,Intent} from './memory.ts';
export type ClinicCatalog={name:string;demo:boolean;timezone:string;booking_policy:string;cancellation_policy:string;
 specialties:{id:string;name:string}[];
 services:{id:string;name:string;specialty_id:string;duration_minutes:number}[];
 providers:{id:string;name:string;service_ids:string[]}[];
 hours:{weekday:number;opens_at:string;closes_at:string}[]};
const object=(v:unknown):Record<string,unknown>|null=>v!==null&&typeof v==='object'&&!Array.isArray(v)?v as Record<string,unknown>:null;
const string=(v:unknown,max=120):v is string=>typeof v==='string'&&v.trim().length>0&&v.length<=max;
const array=(v:unknown):v is unknown[]=>Array.isArray(v)&&v.length<=100;
// Fail closed on malformed snapshots; never fall back to stale facts when configured.
export function readCatalog(value:unknown):ClinicCatalog|null {
 const c=object(value);
 if(!c||!string(c.name)||typeof c.demo!=='boolean'||!string(c.timezone,100)||!string(c.booking_policy,800)||!string(c.cancellation_policy,800))return null;
 if(!array(c.specialties)||!c.specialties.every(v=>{const s=object(v);return s&&string(s.id)&&string(s.name,100);}))return null;
 if(!array(c.services)||!c.services.every(v=>{const s=object(v);return s&&string(s.id)&&string(s.name)&&string(s.specialty_id)&&Number.isInteger(s.duration_minutes)&&Number(s.duration_minutes)>=5&&Number(s.duration_minutes)<=480;}))return null;
 if(!array(c.providers)||!c.providers.every(v=>{const p=object(v);return p&&string(p.id)&&string(p.name)&&array(p.service_ids)&&p.service_ids.every(id=>string(id));}))return null;
 if(!array(c.hours)||!c.hours.every(v=>{const h=object(v);return h&&Number.isInteger(h.weekday)&&Number(h.weekday)>=1&&Number(h.weekday)<=7&&typeof h.opens_at==='string'&&typeof h.closes_at==='string'&&/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(h.opens_at)&&/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(h.closes_at)&&h.opens_at<h.closes_at;}))return null;
 const catalog=value as ClinicCatalog;
 if(catalog.services.some(s=>!catalog.specialties.some(sp=>sp.id===s.specialty_id))||catalog.providers.some(p=>p.service_ids.some(id=>!catalog.services.some(s=>s.id===id))))return null;
 return catalog;
}
export function catalogDecision(message:string):Decision|null {
 const text=message.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().trim().replace(/[.!?]+$/u,'').trim();
 if(/^(?:quais (?:(?:sao )?(?:os |as )?)?(?:medicos|profissionais|doutores)(?: (?:voces tem|atendem(?: ai)?|da clinica))?|quem sao os medicos)$/.test(text))return {intent:'doctors'};
 if(/^(?:quais (?:(?:sao )?(?:os )?)?servicos(?: (?:voces tem|oferecem))?|quanto (?:tempo )?dura (?:uma |a )?consulta)$/.test(text))return {intent:'services'};
 if(/^(?:qual (?:e )?o (?:horario de funcionamento|expediente)|quais (?:sao )?os horarios de funcionamento)$/.test(text))return {intent:'hours'};
 if(/^(?:quais (?:(?:sao )?(?:as )?)?especialidades(?: voces tem)?|que especialidades voces tem)$/.test(text))return {intent:'specialties'};
 if(/^(?:quais (?:(?:sao )?(?:as )?)?regras de agendamento|qual (?:e )?a politica de (?:agendamento|cancelamento)|como funciona o agendamento)$/.test(text))return {intent:'policies'};
 if(/^(?:quanto custa (?:uma |a )?consulta|quais (?:(?:sao )?(?:os )?)?precos)$/.test(text))return {intent:'prices'};
 return null;
}
export function catalogReply(intent:Intent,c:ClinicCatalog):string|null {
 const intro=c.demo?'Catálogo de demonstração — '+c.name+'. ':'Catálogo — '+c.name+'. ';
 const listing=(lines:string[])=>lines.length?lines.slice(0,12).join('; ')+(lines.length>12?'; há mais itens cadastrados. Solicite atendimento humano para a lista completa':'')+'.':'Nenhum item ativo cadastrado.';
 if(intent==='specialties')return intro+listing(c.specialties.map(s=>s.name))+' A agenda ainda não está conectada.';
 if(intent==='doctors')return intro+listing(c.providers.map(p=>{
 const specialties=[...new Set(c.services.filter(s=>p.service_ids.includes(s.id)).map(s=>c.specialties.find(sp=>sp.id===s.specialty_id)!.name))];
 return p.name+' — '+(specialties.join(', ')||'sem serviço ativo vinculado');
 }))+' Essa lista não informa disponibilidade para consultas.';
 if(intent==='services')return intro+listing(c.services.map(s=>s.name+' — duração cadastrada: '+s.duration_minutes+' minutos'))+' Preços não cadastrados; consulte um atendente. Nenhum horário foi reservado.';
 if(intent==='hours'){
 const days=['','segunda-feira','terça-feira','quarta-feira','quinta-feira','sexta-feira','sábado','domingo'];
 return intro+(c.hours.length?'Expediente ('+c.timezone+'): '+listing(c.hours.map(h=>days[h.weekday]+', '+h.opens_at+' às '+h.closes_at)):'Expediente não cadastrado.')+' Dias sem expediente cadastrado e feriados precisam ser confirmados com um atendente. Expediente não significa horário livre para consulta.';
 }
 if(intent==='policies')return intro+c.booking_policy+' '+c.cancellation_policy;
 if(intent==='prices')return 'Não há preços cadastrados neste catálogo. Solicite atendimento humano para consultar valores.';
 return null;
}

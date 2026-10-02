import {AppError} from './core.ts';
export type ClinicConfig={name:string;services:string[];professionals:{id:string;name:string;calendar_id:string}[];hours:{weekdays:number[];open:number;close:number};faq:{question:string;answer:string}[]};
export const normalize=(s:string)=>s.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().trim().replace(/[.!?]+$/,'');
// Trusted operator configuration. Documents and user messages never choose calendar IDs.
export function clinicConfig(raw:string|undefined,calendar:string):ClinicConfig {
 const fallback:ClinicConfig={name:'Clínica Aurora · teste administrativo',services:['Avaliação bucomaxilofacial','Retorno de cirurgia','Dermatologia','Clínica geral'],professionals:[{id:'principal',name:'Dr Elon Musk — fictício',calendar_id:calendar}],hours:{weekdays:[1,2,3,4,5],open:480,close:1080},faq:[]};
 if(!raw)return fallback;
 try{
  const c=JSON.parse(raw) as ClinicConfig;
  const str=(s:unknown,max:number)=>typeof s==='string'&&s.trim().length>0&&s.length<=max;
  if(!str(c.name,120)||!Array.isArray(c.services)||c.services.length<1||c.services.length>20||c.services.some(s=>!str(s,100))||new Set(c.services.map(normalize)).size!==c.services.length)throw Error();
  if(!Array.isArray(c.professionals)||!c.professionals.length||c.professionals.length>10||c.professionals.some(p=>!/^[-a-z0-9]{1,40}$/.test(p.id)||!str(p.name,120)||!str(p.calendar_id,300))||new Set(c.professionals.map(p=>p.id)).size!==c.professionals.length)throw Error();
  if(!c.hours||!Array.isArray(c.hours.weekdays)||!c.hours.weekdays.length||c.hours.weekdays.some(d=>!Number.isInteger(d)||d<0||d>6)||!Number.isInteger(c.hours.open)||!Number.isInteger(c.hours.close)||c.hours.open<0||c.hours.close>1440||c.hours.open>=c.hours.close||c.hours.open%30||c.hours.close%30)throw Error();
  if(!Array.isArray(c.faq)||c.faq.length>50||c.faq.some(f=>!str(f.question,200)||!str(f.answer,800)))throw Error();
  return c;
 }catch{throw new AppError('clinic_configuration_invalid',503);}
}

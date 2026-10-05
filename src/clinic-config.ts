import {AppError} from './core.ts';
export type ClinicConfig={name:string;services:string[];professionals:{id:string;name:string;calendar_id:string}[];hours:{weekdays:number[];open:number;close:number};faq:{question:string;answer:string}[];assistant_name?:string;system_prompt?:string;photo?:string;address?:string;phone?:string;hours_by_day?:{day:number;open:number;close:number}[]};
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
  if(c.assistant_name!==undefined&&!str(c.assistant_name,50)||c.system_prompt!==undefined&&(typeof c.system_prompt!=='string'||c.system_prompt.length>4000)||c.address!==undefined&&(typeof c.address!=='string'||c.address.length>300)||c.phone!==undefined&&(typeof c.phone!=='string'||c.phone.length>40))throw Error();
  if(c.photo!==undefined&&c.photo!==''&&!validPhoto(c.photo))throw Error();
  if(c.hours_by_day!==undefined&&(!Array.isArray(c.hours_by_day)||!c.hours_by_day.length||c.hours_by_day.length>7||new Set(c.hours_by_day.map(h=>h.day)).size!==c.hours_by_day.length||c.hours_by_day.some(h=>!Number.isInteger(h.day)||h.day<0||h.day>6||![h.open,h.close].every(Number.isInteger)||h.open<0||h.close>1440||h.open>=h.close||h.open%30||h.close%30)))throw Error();
  // Only supported fields cross the configuration boundary.
  return {name:c.name,services:c.services,professionals:c.professionals.map(({id,name,calendar_id})=>({id,name,calendar_id})),hours:c.hours,faq:c.faq,...Object.fromEntries(['assistant_name','system_prompt','photo','address','phone','hours_by_day'].filter(k=>k in c).map(k=>[k,c[k as keyof ClinicConfig]]))};
 }catch{throw new AppError('clinic_configuration_invalid',503);}
}

export function validPhoto(value:unknown):boolean {
 if(typeof value!=='string'||value.length>110000||!/^data:image\/(?:png|jpeg|webp);base64,[A-Za-z0-9+/]+={0,2}$/.test(value))return false;
 const [type,data]=value.split(',');const b=Buffer.from(data!,'base64');
 return type==='data:image/png;base64'?b.subarray(0,8).toString('hex')==='89504e470d0a1a0a':type==='data:image/jpeg;base64'?b[0]===255&&b[1]===216&&b[2]===255:b.subarray(0,4).toString()==='RIFF'&&b.subarray(8,12).toString()==='WEBP';
}
export function clinicHours(c:ClinicConfig,day:number){return c.hours_by_day?c.hours_by_day.find(h=>h.day===day):c.hours.weekdays.includes(day)?{open:c.hours.open,close:c.hours.close}:undefined;}
export function hoursDescription(c:ClinicConfig){const names=['domingo','segunda-feira','terça-feira','quarta-feira','quinta-feira','sexta-feira','sábado'];const clock=(v:number)=>String(Math.floor(v/60)).padStart(2,'0')+':'+String(v%60).padStart(2,'0');return [1,2,3,4,5,6,0].map(day=>{const h=clinicHours(c,day);return h?names[day]+', '+clock(h.open)+' às '+clock(h.close):null;}).filter(Boolean).join('; ');}

import type {Decision,Memory} from './memory.ts';
const normalize=(s:string)=>s.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();
export const specialtyAliases:Record<string,string[]>={dermatologia:['dermatologista','dermatológica','dermatológico'], 'clinica geral':['clínico geral','clínica geral']};
export function specialtyFor(text:string,specialties:string[]):string|undefined {
 return specialties.find(s=>[s,...(specialtyAliases[normalize(s)]??[])].some(alias=>normalize(alias)===normalize(text)));
}
const day='(?:(?:segunda|ter[cç]a|quarta|quinta|sexta)(?:-feira)?|s[aá]bado|domingo|amanh[ãa]|hoje)';
const clock='(?:[01]?\\d|2[0-3])(?:h(?:[0-5]\\d)?|:[0-5]\\d)';
const period='(?:manh[ãa]|tarde|noite)';
const preferencePattern=new RegExp('^(?:'+day+'(?:\\s+(?:[àa]s?\\s+)?'+clock+'|\\s+(?:[àa]|de|pela)\\s+'+period+')?|(?:[àa]s?\\s+)?'+clock+'|(?:(?:[àa]|de|pela)\\s+)?'+period+')$','iu');
const timeOnly=new RegExp('^(?:[àa]s?\\s+)?('+clock+')$','iu');
const dayStart=new RegExp('^('+day+')(?:\\s|$)','iu');
export function validPreference(value:string):boolean{return preferencePattern.test(value);}
// A correction of only the hour retains a previously evidenced day, never a guessed date.
export function correctedPreference(previous:string|undefined,incoming:string):string {
 const time=incoming.match(timeOnly),prior=previous&&validPreference(previous)?previous.match(dayStart):null;
 return time&&prior?prior[1]+' às '+time[1]:incoming;
}
export function intakeDecision(message:string,memory:Memory,specialties:string[]):Decision|null {
 const raw=message.trim().replace(/[.!?]+$/u,'').trim();
 // Anchored grammar: extra prose, symptoms, negation and alternatives go to the model.
 const booking=raw.match(/^(?:(?:eu )?(?:gostaria de|quero|preciso|posso|podemos|conseguimos|poderia|desejo)\s+)?(?:marcar|agendar)\s+(?:uma\s+)?consulta(?:\s+(.+))?$/iu);
 if(booking){
  let rest=booking[1]??'';let specialty:string|undefined;let preference:string|undefined;
  const temporal=rest.match(/^(.*?)(?:^|\s)(?:para|pra|no dia|na|no)\s+(.+)$/iu);
  if(temporal){rest=temporal[1]!.trim();preference=temporal[2]!.trim();if(!validPreference(preference))return null;}
  if(rest){specialty=specialtyFor(rest.replace(/^(?:de|com)\s+/iu,''),specialties);if(!specialty)return null;}
  return {intent:'booking',fields:{...(specialty?{specialty:{value:specialty,evidence:raw}}:{}),...(preference?{preference:{value:preference,evidence:raw}}:{})}};
 }
 if(!memory.collecting)return null;
 const specialty=specialtyFor(raw,specialties);
 if(specialty)return {intent:'booking',fields:{specialty:{value:specialty,evidence:raw}}};
 const preference=raw.replace(/^(?:(?:na verdade,?\s+)?prefiro\s+|melhor\s+|pode ser\s+|corrigindo[, :]\s*|quis dizer\s+)/iu,'');
 if(validPreference(preference))return {intent:'booking',fields:{preference:{value:preference,evidence:raw}}};
 const name=raw.match(/^(?:meu nome [ée]|me chamo)\s+([\p{L}][\p{L} .'’-]{1,79})$/iu)?.[1]?.trim();
 if(name&&!/\b(?:e|mas|nao|não|quero|consulta|dor|tenho|sou)\b/iu.test(name))return {intent:'booking',fields:{name:{value:name,evidence:raw}}};
 return null;
}

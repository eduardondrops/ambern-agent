// Channel-independent: a future audio adapter supplies a transcript as Input.message.
export type Memory={name?:string;specialty?:string;preference?:string;collecting?:boolean};
export const intents=['specialties','doctors','services','policies','prices','hours','booking','greeting','handoff','unknown','memory'] as const;
export type Intent=typeof intents[number];
export type Decision={intent:Intent;fields?:Record<string,unknown>};
const normalized=(s:string)=>s.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();
const limits={name:80,specialty:100,preference:120};
export function readMemory(value:unknown):Memory {
 if(!value||typeof value!=='object'||Array.isArray(value))return {};
 const v=value as Record<string,unknown>,result:Memory={};
 for(const field of ['name','specialty','preference'] as const){const text=v[field];if(typeof text==='string'&&text.length>0&&text.length<=limits[field])result[field]=text;}
 if(v.collecting===true)result.collecting=true;
 return result;
}
export function parseDecision(value:unknown):Decision|null {
 if(!value||typeof value!=='object'||Array.isArray(value))return null;
 const v=value as Record<string,unknown>;
 if(Object.keys(v).some(k=>!['intent','fields'].includes(k))||!intents.includes(v.intent as Intent))return null;
 if(v.fields!==undefined&&(!v.fields||typeof v.fields!=='object'||Array.isArray(v.fields)))return null;
 return v as Decision;
}
export function mergeMemory(previous:Memory,decision:Decision,message:string,specialties:string[]):Memory {
 const next={...previous};
 for(const field of ['name','specialty','preference'] as const){
  const proposal=decision.fields?.[field];
  if(!proposal||typeof proposal!=='object')continue;
  const {value,evidence}=proposal as Record<string,unknown>;
  // Never persist model guesses lacking a literal excerpt of this turn.
  if(typeof value!=='string'||typeof evidence!=='string'||!evidence.trim()||!message.includes(evidence))continue;
  const text=value.trim();
  if(!text||text.length>limits[field]||/[\r\n\x00-\x1f]/.test(text))continue;
  if(field==='specialty'){
   const canonical=specialties.find(s=>normalized(s)===normalized(text));
   const aliases:Record<string,string[]>={dermatologia:['dermatologista'], 'clinica geral':['clinico geral','clinica geral']};
   if(!canonical||![canonical,...(aliases[normalized(canonical)]??[])].some(s=>normalized(evidence).includes(normalized(s))))continue;
   // An informational question alone must not become an appointment preference.
   if(decision.intent!=='booking'&&!previous.collecting)continue;
   next.specialty=canonical;
  }else{
   if(!evidence.includes(text))continue;
   if(field==='name'&&!/^[\p{L}][\p{L} .'’-]{1,79}$/u.test(text))continue;
   if(field==='preference'&&decision.intent!=='booking'&&!previous.collecting)continue;
   next[field]=text;
  }
 }
 if(decision.intent==='booking')next.collecting=true;
 return next;
}
export function collectionReply(memory:Memory,specialties:string[]):string {
 const intro='A agenda ainda não está conectada. Não consigo consultar horários nem confirmar consultas; posso registrar seu interesse.';
 if(!memory.name)return intro+' Qual é o seu nome?';
 if(!memory.specialty)return intro+' '+memory.name+', qual especialidade você procura?'+(specialties.length?' Temos: '+specialties.join(', ')+'.':'');
 if(!memory.preference)return intro+' Qual dia ou período você prefere?';
 return 'Registrei seu interesse: nome — '+memory.name+'; especialidade — '+memory.specialty+'; preferência informada — “'+memory.preference+'”. Isso não é um agendamento: a agenda ainda não está conectada. Você pode corrigir esses dados ou solicitar atendimento humano.';
}
export function memorySummary(memory:Memory):string {
 const fields=[memory.name?'nome — '+memory.name:null,memory.specialty?'especialidade — '+memory.specialty:null,memory.preference?'preferência informada — “'+memory.preference+'”':null].filter(Boolean);
 return fields.length?'Tenho registrado nesta conversa: '+fields.join('; ')+'. Nenhuma consulta foi confirmada.':'Ainda não tenho nome, especialidade ou preferência registrados nesta conversa.';
}

// Narrow, whole-message rules for routine intake. Ambiguous prose still uses LLM.
export function localDecision(message:string,memory:Memory,specialties:string[]):Decision|null {
 const raw=message.trim().replace(/[.!?]+$/u,'').trim();
 const text=normalized(raw);
 if(/^(?:o que voce (?:tem registrado|lembra) sobre mim|qual (?:e )?(?:o )?meu nome|quais (?:sao )?(?:os )?meus dados)$/.test(text))return {intent:'memory'};
 if(!memory.collecting)return null;
 const specialty=specialties.find(s=>normalized(s)===text);
 if(specialty)return {intent:'booking',fields:{specialty:{value:specialty,evidence:raw}}};
 const preference=raw.replace(/^(?:(?:na verdade,?\s+)?prefiro\s+|melhor\s+|pode ser\s+)/iu,'');
 const p=normalized(preference);
 if(/^(?:(?:segunda|terca|quarta|quinta|sexta)(?:-feira)?|sabado|domingo|amanha|hoje)(?: (?:a|de|pela) (?:manha|tarde|noite))?$/.test(p)||/^(?:(?:a|de|pela) )?(?:manha|tarde|noite)$/.test(p))return {intent:'booking',fields:{preference:{value:preference,evidence:raw}}};
 return null;
}

import {createHash} from 'node:crypto';
import {AppError} from './core.ts';
import {clinicConfig,clinicHours,serviceDuration,appointmentRules,administrativeInstructions,type ClinicConfig} from './clinic-config.ts';
import {procedureIssues,clinicGraph} from './procedures.ts';
import type {CalendarStorage} from './google-calendar.ts';
export type SetupDraft={clinic:ClinicConfig;revision:number;base_revision:string;updated_at:string};
export type SetupIssue={step:number;field:string;message:string};
export function setupIssues(c:ClinicConfig):SetupIssue[]{
 const issues:SetupIssue[]=[];const add=(step:number,field:string,message:string)=>issues.push({step,field,message});
 if(!c.name.trim())add(1,'name','Informe o nome da clínica ou do médico.');
 if(!c.assistant_name?.trim())add(1,'assistant_name','Dê um nome à secretária.');
 if(!c.professionals.length)add(2,'professionals','Cadastre ao menos um profissional.');
 for(const p of c.professionals){if(!p.name.trim())add(2,'professionals','Informe o nome de cada profissional.');if(!p.calendar_id.trim())add(2,'professionals','Informe a agenda de cada profissional.');if(![0,1,2,3,4,5,6].some(d=>clinicHours(c,d,p.id)))add(2,'professionals','Confira o expediente de '+(p.name||'cada profissional')+'.');if(p.services?.some(name=>!c.services.includes(name)))add(2,'professionals','Os atendimentos de '+(p.name||'um profissional')+' precisam existir na etapa Atendimentos.');if(p.services&&!p.services.length)add(2,'professionals','Selecione atendimentos para '+(p.name||'cada profissional')+'.');}
 if(!(c.hours_by_day?.length??c.hours.weekdays.length))add(2,'hours','Ative ao menos um dia de atendimento.');
 if(c.hours_by_day?.some(h=>h.open>=h.close)||c.hours.open>=c.hours.close)add(2,'hours','A abertura deve ser anterior ao fechamento.');
 if(!c.services.length||c.services.some(s=>!s.trim()))add(3,'services','Cadastre ao menos um atendimento com nome.');
 if(new Set(c.services.map(s=>s.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase())).size!==c.services.length)add(3,'services','Evite nomes de atendimento repetidos.');
 for(const name of c.services.filter(Boolean)){if(!c.professionals.some(p=>(!p.services||p.services.includes(name))&&[0,1,2,3,4,5,6].some(day=>{const h=clinicHours(c,day,p.id);return h&&h.close-h.open>=serviceDuration(c,name);})))add(3,'services','Associe '+name+' a um profissional com expediente suficiente para a duração.');}
 if(c.payment?.insurance_mode==='listed'&&!c.payment.accepted.length)add(3,'payment','Informe os convênios aceitos ou escolha outra modalidade.');
 if(c.payment&&!c.payment.private_allowed&&c.payment.insurance_mode!=='listed')add(3,'payment','Habilite particular ou uma lista de convênios aceitos.');
 if(c.payment?.accepted.some(a=>!a.name.trim()))add(3,'payment','Informe o nome de cada convênio.');
 if(c.faq.some(f=>!f.question.trim()||!f.answer.trim()))add(5,'faq','Complete ou remova as perguntas frequentes vazias.');
 for(const message of procedureIssues(c))add(3,'procedures',message);
 if(!issues.length){try{clinicConfig(JSON.stringify(c),c.professionals[0]!.calendar_id);}catch{add(3,'configuration','Confira os campos e aliases: não podem existir convênios ou aliases repetidos.');}}
 return issues;
}
export function setupSummary(c:ClinicConfig){return {location:c.location??null,procedures:c.procedures??[],graph:clinicGraph(c),name:c.name,assistant:c.assistant_name||'Ana',tone:c.tone||'warm',address:c.address||'',phone:c.phone||'',professionals:c.professionals.map(p=>({id:p.id,name:p.name,calendar_id:p.calendar_id,services:p.services??c.services,hours:[0,1,2,3,4,5,6].map(day=>({day,...clinicHours(c,day,p.id)})).filter(h=>h.open!==undefined)})),services:c.services.map(name=>({name,duration_minutes:serviceDuration(c,name),price:c.service_details?.find(s=>s.name===name)?.price||''})),payment:c.payment??{private_allowed:true,insurance_mode:'unconfigured',accepted:[]},rules:appointmentRules(c),reception:c.reception??{ask_payment:true,reminders_24h:true,handoff_triggers:[]},faq_count:c.faq.length,system_prompt:administrativeInstructions(c)};}
// Lives in the existing organization-scoped DO; saving a draft never touches the active configuration.
export class ClinicSetup {
 constructor(private storage:CalendarStorage,private calendar:string,private active:()=>Promise<ClinicConfig>,private apply:(clinic:ClinicConfig)=>Promise<void>){}
 async snapshot(){const clinic=await this.active();return {clinic,revision:createHash('sha256').update(JSON.stringify(clinic)).digest('hex'),draft:await this.storage.get<SetupDraft>('clinic-setup-draft')??null};}
 private input(b:any){if(!b||typeof b!=='object'||Array.isArray(b)||Object.keys(b).some(k=>!['clinic','base_revision','draft_revision'].includes(k))||typeof b.base_revision!=='string'||!/^[-a-f0-9]{64}$/.test(b.base_revision)||!Number.isSafeInteger(b.draft_revision)||b.draft_revision<0)throw new AppError('invalid_input',400);}
 async save(b:any){this.input(b);const snapshot=await this.snapshot();if(b.base_revision!==snapshot.revision||b.draft_revision!==(snapshot.draft?.revision??0))throw new AppError('onboarding_conflict',409);const clinic=clinicConfig(JSON.stringify(b.clinic),this.calendar,true);const draft:SetupDraft={clinic,base_revision:snapshot.revision,revision:(snapshot.draft?.revision??0)+1,updated_at:new Date().toISOString()};await this.storage.put('clinic-setup-draft',draft);return {draft,revision:snapshot.revision};}
 async review(b:any){this.input(b);const s=await this.snapshot();if(!s.draft||s.draft.revision!==b.draft_revision||s.revision!==b.base_revision||s.draft.base_revision!==s.revision)throw new AppError('onboarding_conflict',409);return {issues:setupIssues(s.draft.clinic),summary:setupSummary(s.draft.clinic),draft_revision:s.draft.revision,base_revision:s.revision};}
 async publish(b:any){const review=await this.review(b);if(review.issues.length)throw new AppError('onboarding_incomplete',400);const draft=(await this.snapshot()).draft!;const next=clinicConfig(JSON.stringify(draft.clinic),this.calendar);await this.apply(next);await this.storage.delete('clinic-setup-draft');return {saved:true,clinic:next,revision:(await this.snapshot()).revision};}
 async discard(b:any){this.input(b);const s=await this.snapshot();if(b.draft_revision!==(s.draft?.revision??0)||b.base_revision!==s.revision)throw new AppError('onboarding_conflict',409);await this.storage.delete('clinic-setup-draft');return {discarded:true,clinic:s.clinic,revision:s.revision};}
}

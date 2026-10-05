import {normalize,clinicHours,serviceDuration,type ClinicConfig} from './clinic-config.ts';
export type ProcedurePayment={private_allowed:boolean;insurance_mode:'inherit'|'listed'|'none';accepted:string[]};
export type Procedure={id:string;name:string;aliases:string[];description:string;evaluation_service:string;providers:{professional_id:string;payment:ProcedurePayment}[]};
const bounded=(v:unknown,n:number)=>typeof v==='string'&&v.length<=n;
export function procedureIssues(c:ClinicConfig):string[]{
 const errors:string[]=[];const seen=new Set<string>();
 for(const p of c.procedures??[]){
  if(!p.name.trim())errors.push('Dê um nome a cada procedimento.');
  for(const name of [p.name,...p.aliases]){const key=normalize(name);if(!key||seen.has(key))errors.push('Use nomes e aliases únicos para os procedimentos.');seen.add(key);}
  if(!c.services.includes(p.evaluation_service))errors.push('Escolha um atendimento de avaliação para '+(p.name||'cada procedimento')+'.');
  if(!p.providers.length)errors.push('Associe '+(p.name||'cada procedimento')+' a pelo menos um profissional.');
  for(const link of p.providers){const doctor=c.professionals.find(d=>d.id===link.professional_id);if(!doctor||doctor.services&&!doctor.services.includes(p.evaluation_service))errors.push('O profissional de '+p.name+' precisa realizar o atendimento de avaliação escolhido.');if(doctor&&![0,1,2,3,4,5,6].some(day=>{const h=clinicHours(c,day,doctor.id);return h&&h.close-h.open>=serviceDuration(c,p.evaluation_service);}))errors.push('O expediente de '+doctor.name+' precisa comportar a avaliação de '+p.name+'.');const pay=link.payment;
   if(pay.insurance_mode==='listed'&&(c.payment?.insurance_mode!=='listed'||!pay.accepted.length||pay.accepted.some(name=>!c.payment?.accepted.some(a=>a.name===name))))errors.push('Selecione convênios cadastrados para '+p.name+'.');
   if(pay.insurance_mode!=='inherit'&&!pay.private_allowed&&pay.insurance_mode!=='listed')errors.push('Habilite particular ou convênios para '+p.name+'.');
  }
 }
 return [...new Set(errors)];
}
export function validProcedures(value:unknown):value is Procedure[]{
 return Array.isArray(value)&&value.length<=60&&new Set(value.map(p=>p?.id)).size===value.length&&value.every(p=>p&&/^[-a-z0-9]{1,40}$/.test(p.id)&&bounded(p.name,100)&&Array.isArray(p.aliases)&&p.aliases.length<=10&&p.aliases.every((a:unknown)=>bounded(a,100))&&bounded(p.description,800)&&bounded(p.evaluation_service,100)&&Array.isArray(p.providers)&&p.providers.length<=10&&new Set(p.providers.map((l:any)=>l?.professional_id)).size===p.providers.length&&p.providers.every((l:any)=>l&&/^[-a-z0-9]{1,40}$/.test(l.professional_id)&&l.payment&&typeof l.payment.private_allowed==='boolean'&&['inherit','listed','none'].includes(l.payment.insurance_mode)&&Array.isArray(l.payment.accepted)&&l.payment.accepted.length<=40&&new Set(l.payment.accepted).size===l.payment.accepted.length&&l.payment.accepted.every((a:unknown)=>bounded(a,100))&&(l.payment.insurance_mode==='listed'||!l.payment.accepted.length)));
}
export function matchProcedures(c:ClinicConfig,message:string):Procedure[]{
 const text=normalize(message);return (c.procedures??[]).filter(p=>[p.name,...p.aliases].some(name=>{const key=normalize(name).replace(/[.*+?^${}()|[\]\\]/g,'\\$&');return key&&new RegExp('(?:^|[^a-z0-9])'+key+'(?=$|[^a-z0-9])').test(text);}));
}
export function procedurePayment(c:ClinicConfig,p:Procedure,professional:string){
 const link=p.providers.find(l=>l.professional_id===professional)?.payment;if(!link)return undefined;
 return link.insurance_mode==='inherit'?c.payment??{private_allowed:true,insurance_mode:'unconfigured' as const,accepted:[]}: {private_allowed:link.private_allowed,insurance_mode:link.insurance_mode,accepted:link.accepted.map(name=>({name,aliases:c.payment?.accepted.find(a=>a.name===name)?.aliases??[]}))};
}
export function procedureEligibility(c:ClinicConfig,p:Procedure,professional:string,insurance?:boolean,name?:string):'allowed'|'rejected'|'unknown'{
 const doctor=c.professionals.find(d=>d.id===professional),pay=procedurePayment(c,p,professional);if(!doctor||!pay||doctor.services&&!doctor.services.includes(p.evaluation_service))return 'rejected';
 if(insurance===undefined)return 'unknown';if(!insurance)return pay.private_allowed?'allowed':'rejected';if(pay.insurance_mode==='none')return 'rejected';if(pay.insurance_mode==='unconfigured'||!name)return 'unknown';
 return pay.accepted.some(a=>[a.name,...a.aliases].some(n=>normalize(n)===normalize(name)))?'allowed':'rejected';
}
export type ClinicGraph={nodes:{id:string;type:'clinic'|'professional'|'procedure'|'insurance'|'calendar';label:string;detail:string}[];edges:{from:string;to:string;label:string}[]};
export function clinicGraph(c:ClinicConfig):ClinicGraph{
 const nodes:ClinicGraph['nodes']=[{id:'clinic',type:'clinic',label:c.name||'Clínica',detail:'Configuração administrativa'}],edges:ClinicGraph['edges']=[];
 for(const d of c.professionals){nodes.push({id:'doctor:'+d.id,type:'professional',label:d.name||'Profissional',detail:'Atendimentos: '+(d.services??c.services).join(', ')});edges.push({from:'clinic',to:'doctor:'+d.id,label:'equipe'});const id='calendar:'+d.calendar_id;if(!nodes.some(n=>n.id===id))nodes.push({id,type:'calendar',label:'Agenda '+(nodes.some(n=>n.type==='calendar')?nodes.filter(n=>n.type==='calendar').length+1:1),detail:'Agenda Google vinculada; expediente não significa disponibilidade'});edges.push({from:'doctor:'+d.id,to:id,label:'agenda'});}
 for(const a of c.payment?.accepted??[]){nodes.push({id:'insurance:'+a.name,type:'insurance',label:a.name,detail:'Aceitação cadastrada; cobertura precisa de confirmação'});edges.push({from:'clinic',to:'insurance:'+a.name,label:'convênio geral'});}
 for(const p of c.procedures??[]){nodes.push({id:'procedure:'+p.id,type:'procedure',label:p.name||'Procedimento',detail:p.description+' · Agendamento: '+p.evaluation_service});for(const l of p.providers){edges.push({from:'doctor:'+l.professional_id,to:'procedure:'+p.id,label:'realiza'});const pay=procedurePayment(c,p,l.professional_id);for(const a of pay?.accepted??[]){const id='insurance:'+a.name;if(!nodes.some(n=>n.id===id))nodes.push({id,type:'insurance',label:a.name,detail:'Aceitação cadastrada; cobertura precisa de confirmação'});edges.push({from:'procedure:'+p.id,to:id,label:'com '+(c.professionals.find(d=>d.id===l.professional_id)?.name??'profissional')});}}}
 return {nodes,edges:edges.filter(e=>nodes.some(n=>n.id===e.from)&&nodes.some(n=>n.id===e.to))};
}

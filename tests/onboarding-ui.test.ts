import {test} from 'node:test';
import assert from 'node:assert/strict';
import {Script,createContext} from 'node:vm';
import {onboardingHTML,onboardingJS} from '../src/onboarding-ui.ts';
import {ClinicSetup} from '../src/onboarding.ts';
import {clinicConfig,type ClinicConfig} from '../src/clinic-config.ts';
import {randomUUID} from 'node:crypto';
class Node {
 value='';textContent='';hidden=false;disabled=false;checked=false;dataset:Record<string,string>={};attrs:Record<string,string>={};handlers:Record<string,((e:any)=>unknown)[]>={};children:Node[]=[];controls=new Map<string,Node>();content='';classList={contains:(s:string)=>this.attrs.class?.split(' ').includes(s)??false};
 get innerHTML(){return this.content;}
 set innerHTML(s:string){this.content=s;this.children=[];
  if(s.includes('class="procedure-row"')){for(const part of s.split('class="procedure-row"').slice(1)){const row=new Node();row.dataset.id=part.match(/data-id="([^"]*)"/)?.[1]||'';
   for(const name of ['procedure-name','procedure-aliases','procedure-description']){const el=new Node(),tag=part.match(new RegExp('<(?:input|textarea)[^>]*class="'+name+'"[^>]*>'))![0];el.value=tag.match(/value="([^"]*)"/)?.[1]|| (name==='procedure-description'?part.split(tag)[1]!.split('</textarea>')[0]!:'');row.controls.set('.'+name,el);}
   const evaluation=new Node(),select=part.split('class="procedure-evaluation">')[1]!.split('</select>')[0]!;evaluation.value=select.match(/value="([^"]*)" selected/)?.[1]||'';row.controls.set('.procedure-evaluation',evaluation);
   for(const provider of part.split('class="procedure-provider"').slice(1)){const link=new Node();link.dataset.professional=provider.match(/data-professional="([^"]*)"/)![1]!;for(const name of ['procedure-doctor','procedure-private']){const el=new Node();el.checked=provider.match(new RegExp('<input[^>]*class="'+name+'"[^>]*>'))![0].includes('checked');link.controls.set('.'+name,el);}const mode=new Node();mode.value=provider.split('class="procedure-payment-mode">')[1]!.split('</select>')[0]!.match(/value="([^"]*)" selected/)?.[1]||'inherit';link.controls.set('.procedure-payment-mode',mode);for(const name of ['procedure-pay','procedure-payment-custom','procedure-insurances'])link.controls.set('.'+name,new Node());
    for(const m of provider.matchAll(/<input[^>]*class="procedure-insurance"[^>]*>/g)){const n=new Node();n.dataset.name=m[0].match(/data-name="([^"]*)"/)![1]!;n.checked=m[0].includes('checked');link.children.push(n);}row.children.push(link);
   }this.children.push(row);}return;}

  const type=['professional','service','insurance','faq'].find(t=>s.includes(t+'-row'));if(type){for(const part of s.split('class="editor-row '+type+'-row"').slice(1)){const row=new Node();row.attrs.class=type+'-row';row.dataset.id=part.match(/data-id="([^"]*)"/)?.[1]||'';for(const m of part.matchAll(/<(input|textarea)[^>]*class="([^"]+)"[^>]*>/g)){const el=new Node();el.attrs.class=m[2]!;el.value=m[0].match(/value="([^"]*)"/)?.[1]|| (m[1]==='textarea'?part.slice(m.index!+m[0].length).split('</textarea>')[0]!:'');el.checked=m[0].includes('checked');row.controls.set('.'+m[2],el);}const hours=new Node();hours.innerHTML=part;row.controls.set('.provider-hours',hours);this.children.push(row);}return;}
  if(s.includes('class="hours-row"'))for(const part of s.split('class="hours-row"').slice(1)){const row=new Node();row.dataset.day=part.match(/data-day="(\d)"/)![1]!;for(const name of ['day-enabled','day-open','day-close']){const el=new Node(),tag=part.match(new RegExp('<input[^>]*class="'+name+'"[^>]*>'))![0];el.value=tag.match(/value="([^"]*)"/)?.[1]||'';el.checked=tag.includes('checked');row.controls.set('.'+name,el);}this.children.push(row);}
 }
 addEventListener(k:string,fn:(e:any)=>unknown){(this.handlers[k]??=[]).push(fn);}
 querySelector(s:string){return this.controls.get(s)!;}
 querySelectorAll(s:string){return ['.hours-row','.procedure-provider','.procedure-insurance','[data-graph-type]'].includes(s)?this.children:[];}
 setAttribute(k:string,v:string){this.attrs[k]=v;}
 closest(){return this;}
 hasAttribute(k:string){return k in this.attrs;}
 insertAdjacentHTML(_position:string,s:string){this.innerHTML=this.innerHTML+s;}
 async trigger(k:string,event:any={}){for(const fn of this.handlers[k]??[])await fn(event);}
}
async function fixture(initial?:ClinicConfig){
 const els=new Map<string,Node>();for(const m of onboardingHTML.matchAll(/id="([a-z-]+)"/g))els.set(m[1]!,new Node());
 const get=(id:string)=>{const el=els.get(id);assert.ok(el,id);return el;};const pages=Array.from({length:7},(_,i)=>{const n=new Node();n.dataset.setupPage=String(i===6?5:i+1);return n;}),buttons=Array.from({length:6},(_,i)=>{const n=new Node();n.dataset.setupStep=String(i+1);return n;});
 const doc=new Node() as Node & {getElementById:(id:string)=>Node};doc.getElementById=get;doc.querySelectorAll=(s:string)=>s==='[data-setup-page]'?pages:s==='[data-setup-step]'?buttons:s==='.professional-row'?get('professionals-editor').children:s==='.service-row'?get('services-editor').children:s==='.insurance-row'?get('insurance-editor').children:s==='.faq-row'?get('faq-editor').children:s==='.procedure-row'?get('procedures-editor').children:[];
 let active:ClinicConfig=initial??{...clinicConfig(undefined,'calendar'),assistant_name:'Ana'};const st=new Map<string,unknown>(),setup=new ClinicSetup({async get<T>(k:string){return st.get(k) as T|undefined;},async put<T>(k:string,v:T){st.set(k,v);},async delete(k:string){return st.delete(k);},async setAlarm(){}},'calendar',async()=>active,async c=>{active=c;});let writes=0;
 const api=async(path:string,b?:unknown)=>{if(path==='onboarding')return setup.snapshot();if(path==='onboarding/draft'){writes++;return setup.save(b);}if(path==='onboarding/review')return setup.review(b);if(path==='onboarding/publish')return setup.publish(b);if(path==='onboarding/discard')return setup.discard(b);throw Error(path);};
 const context=createContext({document:doc,$:get,api,clinic:active,photo:'',data:{calendar:{booking_enabled:true}},configLoaded:false,identity(){},notice(){},loadKnowledge:async()=>{},ask:async()=>true,crypto:{randomUUID},Date,setTimeout(){return 1;},clearTimeout(){},escape:(s:unknown)=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]!)),date:(s:string)=>s,clock:(n:number)=>String(Math.floor(n/60)).padStart(2,'0')+':'+String(n%60).padStart(2,'0'),minutes:(s:string)=>{const [h,m]=s.split(':').map(Number);return h!*60+m!;},faqRow:(f:{question:string;answer:string})=>'<div class="editor-row faq-row"><input class="faq-question" value="'+f.question+'"><textarea class="faq-answer">'+f.answer+'</textarea></div>'});new Script(onboardingJS).runInContext(context);await new Script('loadConfig()').runInContext(context);
 const run=(s:string)=>new Script(s).runInContext(context);return {get,run,setup,pages,buttons,active:()=>active,writes:()=>writes,doc};
}
test('guided form restores data, saves changes in a durable draft, reviews and applies only on a distinct submit',async()=>{
 const f=await fixture();assert.equal(f.get('cfg-name').value,f.active().name);assert.equal(f.get('professionals-editor').children[0]!.querySelector('.professional-calendar').value,'calendar');
 f.get('cfg-name').value='Clínica Nova';await f.get('config-form').trigger('input',{});await f.get('setup-save-draft').trigger('click');assert.equal(f.writes(),1);assert.notEqual(f.active().name,'Clínica Nova');assert.equal((await f.setup.snapshot()).draft!.clinic.name,'Clínica Nova');
 await f.run('showSetupStep(6)');assert.equal(f.writes(),1,'Review must not create an extra revision for equal data with a different property order');assert.equal(f.get('config-save').disabled,false);assert.match(f.get('setup-summary').innerHTML,/Clínica Nova/);assert.equal(f.pages[5]!.hidden,false);assert.equal(f.pages[0]!.hidden,true);
 await f.get('config-form').trigger('submit',{preventDefault(){}});assert.equal(f.active().name,'Clínica Nova');assert.equal((await f.setup.snapshot()).draft,null);assert.equal(f.active().professionals[0]!.calendar_id,'calendar');
});
test('edits after review disable applying; an incomplete review lists missing data and cannot publish',async()=>{
 const f=await fixture();await f.run('showSetupStep(6)');f.get('cfg-name').value='';await f.get('config-form').trigger('input',{});assert.equal(f.get('config-save').disabled,true);await f.get('config-form').trigger('submit',{preventDefault(){}});assert.match(f.get('setup-issues').innerHTML,/Informe o nome/);assert.equal(f.get('config-save').disabled,true);assert.notEqual(f.active().name,'');
});
test('summary escapes operator input and knowledge remains a separate explicitly active form',async()=>{
 const f=await fixture();f.get('cfg-name').value='<img onerror=evil()>';await f.get('config-form').trigger('input',{});await f.run('showSetupStep(6)');assert.match(f.get('setup-summary').innerHTML,/&lt;img/);assert.doesNotMatch(f.get('setup-summary').innerHTML,/<img/);assert.match(onboardingHTML,/independentemente do rascunho/);assert.ok(onboardingHTML.indexOf('</form>')<onboardingHTML.indexOf('<form id="knowledge-form"'));
});

test('procedure editor saves provider and insurance choices, graph shows real links, and applying remains a distinct review action',async()=>{
 const c:ClinicConfig={...clinicConfig(undefined,'shared'),assistant_name:'Ana',professionals:[{id:'elon',name:'Dr Elon',calendar_id:'shared'},{id:'roberta',name:'Dra Roberta',calendar_id:'shared'}],payment:{private_allowed:true,insurance_mode:'listed',accepted:[{name:'Unimed',aliases:[]},{name:'IPÊ',aliases:[]}]}};const f=await fixture(c);await f.get('add-procedure').trigger('click');const row=f.get('procedures-editor').children[0]!;row.querySelector('.procedure-name').value='Rinoplastia';row.querySelector('.procedure-aliases').value='Cirurgia do nariz';row.querySelector('.procedure-evaluation').value='Clínica geral';const link=row.children[0]!;link.querySelector('.procedure-doctor').checked=true;link.querySelector('.procedure-payment-mode').value='listed';link.children[0]!.checked=true;
 await f.run('renderClinicGraph()');assert.match(f.get('clinic-graph').innerHTML,/Rinoplastia/);assert.equal(f.run('graphData.nodes.filter(n=>n.type==="calendar").length'),1);assert.equal(f.run('graphData.edges.some(e=>e.from==="doctor:roberta"&&e.to.startsWith("procedure:"))'),false);
 await f.get('setup-save-draft').trigger('click');assert.equal(f.active().procedures,undefined);const saved=(await f.setup.snapshot()).draft!.clinic.procedures![0]!;assert.equal(saved.providers.length,1);assert.equal(saved.providers[0]!.professional_id,'elon');assert.deepEqual(saved.providers[0]!.payment.accepted,['Unimed']);
 await f.run('showSetupStep(6)');assert.equal(f.get('config-save').disabled,false);assert.match(f.get('setup-summary').innerHTML,/Rinoplastia/);await f.get('config-form').trigger('submit',{preventDefault(){}});assert.equal(f.active().procedures![0]!.providers[0]!.professional_id,'elon');
 await f.run('fillSetup(clinic)');assert.equal(f.get('procedures-editor').children[0]!.children[0]!.children[0]!.checked,true);assert.equal(f.get('procedures-editor').children[0]!.children[1]!.querySelector('.procedure-doctor').checked,false);
});
test('graph search, type filters, selection and zoom are UI-only; operator text is escaped',async()=>{
 const f=await fixture();f.get('cfg-name').value='<script>evil()</script>';await f.run('renderClinicGraph()');assert.doesNotMatch(f.get('clinic-graph').innerHTML,/<script>/);assert.match(f.get('clinic-graph').innerHTML,/&lt;script/);await f.run('graphDetails("clinic")');assert.doesNotMatch(f.get('graph-details').innerHTML,/<script>/);
 f.get('graph-search').value='missing';await f.get('graph-search').trigger('input');assert.match(f.get('clinic-graph').innerHTML,/opacity="0.22"/);await f.get('graph-in').trigger('click');assert.deepEqual(f.get('clinic-graph').attrs.viewBox!.split(' ').map(Number).map(Math.round),[110,70,880,560]);await f.get('graph-fit').trigger('click');assert.equal(f.get('clinic-graph').attrs.viewBox,'0 0 1100 700');assert.equal(f.writes(),0);
 const filters=f.get('graph-filters');const n=new Node();n.dataset.graphType='professional';n.checked=false;filters.children=[n];await filters.trigger('change');assert.doesNotMatch(f.get('clinic-graph').innerHTML,/data-graph-node="doctor:/);assert.equal(f.writes(),0);
});

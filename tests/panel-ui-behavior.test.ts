import {test} from 'node:test';
import assert from 'node:assert/strict';
import {Script,createContext} from 'node:vm';
import {randomUUID} from 'node:crypto';
import {panelAsset} from '../src/panel-ui.ts';
import {clinicConfig} from '../src/clinic-config.ts';
class Element {
 width=1000;hidden=false;disabled=false;value='';innerHTML='';textContent='';dataset:Record<string,string>={};attributes:Record<string,string>={};handlers:Record<string,((e:any)=>unknown)[]>={};classes=new Set<string>();styles:Record<string,string>={};
 classList={toggle:(s:string,v?:boolean)=>{if(v??!this.classes.has(s))this.classes.add(s);else this.classes.delete(s);},contains:(s:string)=>this.classes.has(s),add:(s:string)=>this.classes.add(s),remove:(s:string)=>this.classes.delete(s)};
 style={setProperty:(s:string,v:string)=>{this.styles[s]=v;}};
 addEventListener(event:string,fn:(e:any)=>unknown){(this.handlers[event]??=[]).push(fn);}
 setAttribute(s:string,v:string){this.attributes[s]=v;}
 getBoundingClientRect(){return {width:this.width,left:0};}
 querySelector(){return new Element();}
 async trigger(event:string,value:unknown={}){for(const fn of this.handlers[event]??[])await fn(value);}
}
test('panel renders today only with ten rows per page, escapes names, explains attention, and adjusts both pane widths accessibly',async()=>{
 const html=await panelAsset('/painel')!.text(),elements=new Map<string,Element>();for(const m of html.matchAll(/id="([a-z-]+)"/g))elements.set(m[1]!,new Element());
 const get=(id:string)=>{const el=elements.get(id);assert.ok(el,'Missing static element '+id);return el;};get('agenda-filter').value='booked';get('conversation-filter').value='all';
 const doc=new Element() as Element & {getElementById:(s:string)=>Element;querySelectorAll:()=>unknown[];dispatchEvent:(e:Event)=>void};doc.getElementById=get;doc.querySelectorAll=()=>[];doc.dispatchEvent=()=>{};
 const today=new Date().toLocaleDateString('en-CA',{timeZone:'America/Sao_Paulo'}),appointments=Array.from({length:22},(_,i)=>({id:'event-'+i,name:i===0?'<b>Paciente</b>':'Paciente '+i,channel:'playground',reminder_at:Date.now()+60000,service:'Consulta',start:today+'T10:00:00-03:00',end:today+'T10:30:00-03:00',status:'booked',presence:'awaiting',reminder_status:'skipped',updated:10}));appointments.push({...appointments[0]!,name:'Fora do dia',start:'2030-01-01T10:00:00-03:00'});
 const overview={conversations:[{id:randomUUID(),external_id:'web-'+randomUUID(),memory:{name:'<img onerror=evil()>'},state:'handoff',ai_enabled:false,updated_at:new Date().toISOString()}],appointments,mirror_pending:0,calendar:{connected:true,booking_enabled:true}};
 class PanelDate extends Date {constructor(value?:string|number){super(value??Date.parse(today+'T08:00:00-03:00'));}static now(){return Date.parse(today+'T08:00:00-03:00');}}
 const context=createContext({document:doc,window:new Element(),navigator:{},crypto:{randomUUID},sessionStorage:{getItem(){return null;},setItem(){}},location:{hash:''},Event,TextDecoder,Date:PanelDate,setInterval(){},requestAnimationFrame(fn:()=>void){fn();},fetch:async(path:string)=>Response.json(path.endsWith('/overview')?overview:path.endsWith('/configuration')?{clinic:clinicConfig(undefined,'calendar')}:path.endsWith('/knowledge')?{documents:[]}:{}),console});
 const script=await panelAsset('/painel.js')!.text();new Script(script).runInContext(context);await new Promise<void>(resolve=>setImmediate(resolve));await new Promise<void>(resolve=>setImmediate(resolve));
 assert.equal((get('appointments').innerHTML.match(/<tr>/g)??[]).length,11);assert.doesNotMatch(get('appointments').innerHTML,/Fora do dia/);assert.match(get('agenda-pagination').innerHTML,/Página 1 de 3/);assert.match(get('attention').innerHTML,/Atendimento humano: IA pausada/);assert.match(get('attention').innerHTML,/&lt;img/);
 const click=async(dataset:Record<string,string>)=>doc.trigger('click',{target:{closest(){return {dataset,id:'',disabled:false,hasAttribute(){return false;}};}}});await click({page:'1'});assert.match(get('agenda-pagination').innerHTML,/Página 2 de 3/);await click({page:'1'});assert.equal((get('appointments').innerHTML.match(/<tr>/g)??[]).length,3);assert.match(get('agenda-pagination').innerHTML,/Página 3 de 3/);
 assert.match(get('calendar-grid').innerHTML,/&lt;b&gt;Paciente/);assert.match(get('conversation-list').innerHTML,/data-delete-conversation/);assert.doesNotMatch(get('conversation-list').innerHTML,/<button[^>]*>[\s\S]*?<button[^>]*>[\s\S]*?<\/button><\/button>/);assert.match(get('reminder-list').innerHTML,/Prévia da mensagem/);assert.match(get('reminder-list').innerHTML,/Envio previsto/);assert.match(get('reminder-list').innerHTML,/sem envio ao telefone/);assert.match(get('reminder-list').innerHTML,/Olá, &lt;b&gt;Paciente/);
 await get('calendar-next').trigger('click');assert.doesNotMatch(get('calendar-grid').innerHTML,/&lt;b&gt;Paciente/);await get('calendar-today').trigger('click');assert.match(get('calendar-grid').innerHTML,/&lt;b&gt;Paciente/);
 await get('sidebar-toggle').trigger('click');assert.equal(get('sidebar-toggle').attributes['aria-expanded'],'false');await get('sidebar-toggle').trigger('click');assert.equal(get('sidebar-toggle').attributes['aria-expanded'],'true');
 await get('conversation-resizer').trigger('keydown',{key:'ArrowRight',preventDefault(){}});assert.equal(get('conversation-layout').styles['--conversation-width'],'330px');get('conversation-layout').width=0;await get('sidebar-toggle').trigger('click');assert.equal(get('conversation-layout').styles['--conversation-width'],'330px');get('conversation-layout').width=1000;await get('conversation-resizer').trigger('keydown',{key:'Home',preventDefault(){}});assert.equal(get('conversation-resizer').attributes['aria-valuenow'],'310');
});


import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createContext,Script} from 'node:vm';
import {randomUUID} from 'node:crypto';
import {inboxUIJS} from '../src/inbox-ui.ts';
import {playgroundAsset} from '../src/playground-ui.ts';
import {attachmentInfo,analyzeMedia} from '../src/media.ts';

class Element {
 children:Element[]=[];listeners=new Map<string,(e?:any)=>any>();textContent='';value='';disabled=false;hidden=false;files:File[]=[];className='';scrollTop=0;scrollHeight=1000;clientHeight=500;replacements=0;
 append(...nodes:Element[]){this.children.push(...nodes);}
 replaceChildren(){this.children=[];this.replacements++;}
 addEventListener(name:string,fn:(e?:any)=>any){this.listeners.set(name,fn);}
 setAttribute(){}
 focus(){}
}
function ui(){
 const elements=new Map<string,Element>(),get=(id:string)=>{if(!elements.has(id))elements.set(id,new Element());return elements.get(id)!;};
 const requests:{body:FormData;resolve:(r:Response)=>void;reject:(e:Error)=>void}[]=[],notices:string[]=[],timers:{fn:()=>Promise<void>|void;delay:number}[]=[];
 const context=createContext({$:get,document:{createElement:()=>new Element(),hidden:false},window:{addEventListener(){}},FormData,File,Blob,AbortSignal,crypto:{randomUUID},conversationId:randomUUID(),ambernAgencyID:'primary',paused:false,busy:false,requestPending:0,textarea:get('message'),notice:(s:string)=>notices.push(s),errorText:(s:string)=>s,refresh:async()=>({inbox:[]}),setBusy(){},setTimeout:(fn:()=>Promise<void>|void,delay:number)=>{timers.push({fn,delay});return timers.length;},clearTimeout(){},fetch:(_url:string,opts:{body:FormData})=>new Promise<Response>((resolve,reject)=>requests.push({body:opts.body,resolve,reject})),navigator:{},MediaRecorder:undefined});
 new Script(inboxUIJS).runInContext(context);
 const run=(s:string)=>new Script(s).runInContext(context);
 return {context,get,requests,notices,timers,run};
}
test('composer submits a burst while network responses are pending; uncertain retry retains its request ID',async()=>{
 const f=ui();f.get('message').value='Oi';const first=f.run("sendInbox('Oi')");f.get('message').value='Quero marcar';const second=f.run("sendInbox('Quero marcar')");assert.equal(f.requests.length,2);assert.equal(f.context.requestPending,2);
 f.requests[1]!.resolve(Response.json({accepted:true}));await second;assert.equal(f.context.requestPending,1);
 const id=f.requests[0]!.body.get('request_id');f.requests[0]!.reject(new Error('Connection lost'));await first;assert.equal(f.context.requestPending,0);
 assert.equal(f.run('sendAttempts.size'),1);assert.equal(f.run("[...sendAttempts.values()][0].state"),'failed');
 const retry=f.run('sendInbox([...sendAttempts.values()][0].message,undefined,[...sendAttempts.values()][0])');assert.equal(f.requests[2]!.body.get('request_id'),id);f.requests[2]!.resolve(Response.json({accepted:true,replay:true}));await retry;assert.equal(f.run('sendAttempts.size'),0);
});
test('switching conversation cancels a pending microphone permission and clears attachment drafts',async()=>{
 const f=ui();let allow!:(v:any)=>void,stops=0,recorders=0;
 f.context.navigator={mediaDevices:{getUserMedia:()=>new Promise(r=>{allow=r;})}};
 f.context.MediaRecorder=class {constructor(){recorders++;}static isTypeSupported(){return true;}};
 f.get('attachment').value='selected';f.run("recordingAttachment=new File(['data'],'draft.webm')");const recording=f.get('record-button').listeners.get('click')!();
 f.context.conversationId=randomUUID();f.run('resetInboxComposer()');allow({getTracks:()=>[{stop:()=>stops++}]});await recording;
 assert.equal(stops,1);assert.equal(recorders,0);assert.equal(f.get('attachment').value,'');assert.equal(f.run('recordingAttachment'),null);assert.equal(f.requests.length,0);
});
test('stable history keeps audio DOM intact and changed history preserves a reader’s scroll position',async()=>{
 const f=ui(),script=await playgroundAsset('/playground.js')!.text();let polls=0;
 Object.assign(f.context,{messages:f.get('messages'),renderSignature:'',assistantLabel:'ANA',welcome(){},bubble(){},originalMessage(){},scheduleInboxPoll(){polls++;},refreshVersion:0});
 new Script(script.slice(script.indexOf('function render(snapshot)'),script.indexOf('async function showApp'))).runInContext(f.context);
 f.context.snapshot={state:'active',memory:{},runs:[]};f.get('messages').scrollTop=120;f.run('render(snapshot)');const n=f.get('messages').replacements;
 f.run('render(snapshot)');assert.equal(f.get('messages').replacements,n);assert.equal(polls,2);
 f.context.snapshot={state:'active',memory:{name:'Teste'},runs:[]};f.run('render(snapshot)');assert.equal(f.get('messages').scrollTop,120);
});
test('media provider refusal retains a controlled diagnostic and never rotates around quota or credit errors',async()=>{
 const bytes=Buffer.from('%PDF-1.7 fixture'),file=attachmentInfo(bytes,'document.pdf','application/pdf');
 for(const [status,expected] of [[401,'provider_invalid_key'],[402,'provider_insufficient_credits'],[403,'provider_permission_denied'],[429,'provider_rate_limited']] as const){let calls=0;const result=await analyzeMedia(file,bytes,{OPENROUTER_API_KEY:'fixture'},async()=>{calls++;return Response.json({error:{message:'private upstream text'}},{status});});assert.equal(calls,1);assert.equal(result.error,expected);assert.equal(result.classification,'unknown');assert.ok(!JSON.stringify(result).includes('private upstream text'));}
});

test('history polling survives consecutive network failures and stops callbacks for an old conversation',async()=>{
 const f=ui();let calls=0;
 f.context.refresh=async()=>{calls++;if(calls<=2)throw Error('network unavailable');f.run("scheduleInboxPoll({runs:[{status:'failed'}],inbox:[]})");return {};};
 f.run("scheduleInboxPoll({runs:[{status:'pending'}],inbox:[]})");assert.equal(f.timers.at(-1)!.delay,1500);
 await f.timers.at(-1)!.fn();assert.equal(f.timers.at(-1)!.delay,5000);
 await f.timers.at(-1)!.fn();assert.equal(f.timers.at(-1)!.delay,5000);
 await f.timers.at(-1)!.fn();assert.equal(calls,3);assert.equal(f.get('state-label').textContent,'Pronto para conversar');
 f.context.conversationId=randomUUID();await f.timers.at(-1)!.fn();assert.equal(calls,3);
});

test('a pending execution renders neutral progress instead of a failure requiring manual refresh',async()=>{
 const f=ui(),script=await playgroundAsset('/playground.js')!.text();
 Object.assign(f.context,{messages:f.get('messages'),renderSignature:'',assistantLabel:'ANA',welcome(){},bubble(){},originalMessage(){},refreshVersion:0});
 new Script(script.slice(script.indexOf('function render(snapshot)'),script.indexOf('async function showApp'))).runInContext(f.context);
 f.context.snapshot={state:'active',memory:{},runs:[{id:randomUUID(),request_id:randomUUID(),status:'pending',input:'test',created_at:'2026-10-08T19:01:13Z'}]};
 f.run('render(snapshot)');const progress=f.get('messages').children.find(c=>c.className==='group-state');
 assert.match(progress!.textContent,/atualiza automaticamente/);assert.doesNotMatch(progress!.textContent,/Atualize|pendente/);assert.equal(f.timers.at(-1)!.delay,1500);
});

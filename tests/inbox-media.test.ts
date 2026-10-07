import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHash,randomUUID} from 'node:crypto';
import {Script} from 'node:vm';
import {ConversationInbox,batchDeadline,groupedText,inboxRoute} from '../src/inbox.ts';
import {attachmentInfo,analyzeMedia,attachmentHandoff} from '../src/media.ts';
import {profilePhotoURL} from '../src/clients.ts';
import {orderInboxMessages} from '../src/inbox-order.ts';
import {SupabaseRepository} from '../src/repository.ts';
import {playgroundAsset} from '../src/playground-ui.ts';
import {panelAsset} from '../src/panel-ui.ts';
import type {CalendarStorage} from '../src/google-calendar.ts';
class Storage implements CalendarStorage {
 data=new Map<string,any>();alarm=0;
 async get<T>(k:string){return structuredClone(this.data.get(k)) as T|undefined;}
 async put<T>(k:string,v:T){this.data.set(k,structuredClone(v));}
 async delete(k:string){return this.data.delete(k);}
 async setAlarm(t:number){this.alarm=t;}
 async list({prefix}:{prefix:string}){return new Map([...this.data].filter(([k])=>k.startsWith(prefix)));}
}
function fixture(){
 const contact='web-'+randomUUID()+'-'+randomUUID(),storage=new Storage();
 const env={SUPABASE_URL:'https://db.test',SUPABASE_SECRET_KEY:'fake',ORGANIZATION_ID:'org',AGENT_ID:'agent',LLM_PROVIDER:'openrouter',OPENROUTER_API_KEY:'fake',OPENROUTER_MODEL:'fake',ENABLE_PLAYGROUND_SECRETARY:'true'};
 const rows:any[]=[],runs=new Map<string,any>(),files=new Map<string,Uint8Array>(),begins:string[]=[];
 let revision=0,enabled=true,providerCalls=0,hold:((resolve:()=>void)=>void)|undefined;
 const transport:typeof fetch=async(input,init)=>{
  const u=new URL(String(input)),p=u.pathname,body=init?.body?JSON.parse(typeof init.body==='string'?init.body:'{}'):{};
  if(u.hostname==='openrouter.ai'){providerCalls++;if(hold)await new Promise<void>(resolve=>hold!(resolve));return Response.json({model:'fake',choices:[{message:{content:'{"intent":"greeting","fields":{}}'}}]});}
  if(p.includes('/storage/v1/object/')){const path=p.split('/patient-attachments/')[1]!;if(init?.method==='POST'){files.set(path,new Uint8Array(init.body as ArrayBuffer));return Response.json({saved:true});}return files.has(path)?new Response(files.get(path) as BodyInit):new Response('',{status:404});}
  if(p.endsWith('/inbox_accept')){const old=rows.find(r=>r.id===body.p_id);if(old){if(old.fingerprint!==body.p_fingerprint)return Response.json({message:'request_conflict'},{status:409});return Response.json({revision,replay:true,ai_enabled:enabled});}revision++;rows.push({id:body.p_id,text:body.p_text,attachment:body.p_attachment,fingerprint:body.p_fingerprint,status:'queued',created_at:new Date(Date.now()+rows.length).toISOString()});return Response.json({revision,replay:false,ai_enabled:enabled});}
  if(p.endsWith('/inbox_take')){if(!rows.some(r=>r.batch_id===body.p_batch))for(const r of rows)if(r.status==='queued'){r.status='processing';r.batch_id=body.p_batch;r.batch_revision=revision;}const taken=rows.filter(r=>r.batch_id===body.p_batch);return Response.json({revision:taken[0]?.batch_revision??revision,ai_enabled:enabled,rows:taken});}
  if(p.endsWith('/inbox_begin')){if(revision!==body.p_revision)return Response.json({message:'inbox_superseded'},{status:409});const old=runs.get(body.p_request);if(old?.status==='completed')return Response.json(old);const run={run_id:randomUUID(),status:'pending',ai_enabled:true,memory:{},facts:{},control_version:0};runs.set(body.p_request,run);begins.push(body.p_message);return Response.json(run);}
  if(p.endsWith('/inbox_finish')){if(revision!==body.p_revision)return Response.json({message:'inbox_superseded'},{status:409});const run=[...runs.values()].find(r=>r.run_id===body.p_run);Object.assign(run,{status:'completed',reply:body.p_reply});enabled=body.p_state!=='handoff';return new Response(null,{status:204});}
  if(p.endsWith('/agent_fail')){const run=[...runs.values()].find(r=>r.run_id===body.p_run);if(run)run.status='failed';return new Response(null,{status:204});}
  if(p.endsWith('/contacts'))return Response.json([{id:'contact'}]);
  if(p.endsWith('/conversations'))return Response.json([{id:'conversation',deleting:false}]);
  if(p.endsWith('/conversation_inbox')){if(init?.method==='PATCH'){Object.assign(rows.find(r=>r.id===u.searchParams.get('id')!.slice(3)),body);return new Response(null,{status:204});}return Response.json(rows);}
  throw Error('Unexpected upstream '+p);
 };
 const inbox=new ConversationInbox({storage},env);
 const enqueue=async(text:string,id=randomUUID(),file?:File)=>{const f=new FormData();f.set('contact',contact);f.set('request_id',id);f.set('message',text);if(file)f.set('file',file);return inbox.fetch(new Request('https://inbox.internal/enqueue',{method:'POST',body:f}));};
 const flush=async()=>{const p=await storage.get<any>('inbox:pending');await storage.put('inbox:pending',{...p,first:Date.now()-21000,last:Date.now()-6000});await inbox.alarm();};
 return {storage,env,inbox,enqueue,flush,transport,rows,begins,files,runs,providerCalls:()=>providerCalls,hold:(fn:typeof hold)=>{hold=fn;}};
}
test('quiet deadline has a five-second window and a twenty-second ceiling',()=>{
 assert.equal(batchDeadline(0,2000),7000);assert.equal(batchDeadline(0,19000),20000);
 assert.equal(groupedText([{text:'Oi'},{text:'quero marcar',transcript:'na terça'}]),'Oi\nquero marcar\nna terça');
});
test('parallel delivery preserves UUIDv7 typing order within a batch, including corrections and legacy input',async()=>{
 const first='0199926f-1100-7000-8000-000000000001',last='0199926f-1100-7001-8000-000000000002';
 const legacy={id:randomUUID(),text:'Mensagem legada'},rows=[{id:last,text:'Na verdade quero sexta'},legacy,{id:first,text:'Quero terça'}];assert.deepEqual(orderInboxMessages(rows).map(r=>r.text),['Quero terça','Mensagem legada','Na verdade quero sexta']);assert.equal(rows[0]!.id,last);
 const f=fixture(),originalFetch=globalThis.fetch;globalThis.fetch=f.transport;try{await f.enqueue('Na verdade quero sexta',last);await f.enqueue('Quero terça',first);await f.flush();assert.equal(f.begins[0],'Quero terça\nNa verdade quero sexta');}finally{globalThis.fetch=originalFetch;}
});
test('durable originals are grouped once, replays cannot duplicate and purge cancels timers',async()=>{
 const f=fixture(),originalFetch=globalThis.fetch;globalThis.fetch=f.transport;
 try{const id=randomUUID();assert.equal((await f.enqueue('Oi',id)).status,202);await f.enqueue('quero marcar uma consulta');await f.enqueue('na terça, tem como?');assert.equal(f.begins.length,0);await f.enqueue('Oi',id);assert.equal(f.rows.length,3);assert.equal((await f.enqueue('mudou',id)).status,409);
 await f.flush();assert.equal(f.begins.length,1);assert.equal(f.begins[0],'Oi\nquero marcar uma consulta\nna terça, tem como?');assert.ok(f.rows.every(r=>r.status==='done'));assert.equal(new Set(f.rows.map(r=>r.run_id)).size,1);await f.inbox.alarm();assert.equal(f.begins.length,1);
 assert.equal((await f.inbox.fetch(new Request('https://inbox.internal/purge',{method:'POST'}))).status,200);assert.equal((await f.enqueue('nova mensagem')).status,409);assert.ok(![...f.storage.data.keys()].some(k=>k.startsWith('inbox:')));
 }finally{globalThis.fetch=originalFetch;}
});
test('a message arriving during generation discards stale output and preserves ordered originals',async()=>{
 const f=fixture(),originalFetch=globalThis.fetch;globalThis.fetch=f.transport;
 try{let release!:()=>void,started!:()=>void;const ready=new Promise<void>(r=>{started=r;});f.hold(resolve=>{release=resolve;started();});await f.enqueue('Como organizo uma visita?');const processing=f.flush();await ready;await f.enqueue('Mas quero à tarde');release();await processing;assert.ok(f.rows.every(r=>r.status==='queued'));assert.ok([...f.runs.values()].every(r=>r.status==='failed'));f.hold(undefined);await f.flush();assert.equal(f.begins.at(-1),'Como organizo uma visita?\nMas quero à tarde');assert.ok(f.rows.every(r=>r.status==='done'));
 }finally{globalThis.fetch=originalFetch;}
});
test('attachments remain private and unreadable documents cause one human handoff',async()=>{
 const f=fixture(),originalFetch=globalThis.fetch;globalThis.fetch=f.transport;
 try{await f.enqueue('Segue meu exame',randomUUID(),new File(['%PDF-1.7\nfixture'],'exame.pdf',{type:'application/pdf'}));await f.flush();assert.equal(f.files.size,1);assert.equal(f.rows[0].classification,'unknown');assert.equal(f.rows[0].status,'done');assert.match([...f.runs.values()][0].reply,/equipe/);assert.ok(!f.rows[0].transcript);await f.enqueue('mais uma');await f.flush();assert.equal(f.begins.length,1);
 }finally{globalThis.fetch=originalFetch;}
});
test('media sniffing rejects executables and HTML; audio binding transcribes without a text-model request',async()=>{
 assert.throws(()=>attachmentInfo(Buffer.from('MZexe'),'exame.pdf','application/pdf'),/attachment_unsupported/);
 assert.throws(()=>attachmentInfo(Buffer.from('<script>x</script>'),'x.txt','text/plain'),/attachment_unsupported/);
 const bytes=Buffer.from('OggSfixture'),a=attachmentInfo(bytes,'voice.ogg','application/octet-stream');assert.equal(a.kind,'audio');
 const result=await analyzeMedia(a,bytes,{AI:{async run(model:string,input:any){assert.equal(model,'@cf/openai/whisper');assert.deepEqual(input.audio,Array.from(bytes));return {text:'Quero terça à tarde'};}}} as any,async()=>{throw Error('No LLM for speech');});assert.equal(result.transcript,'Quero terça à tarde');
 assert.match(attachmentHandoff({classification:'receipt'}),/pagamento ainda não foi validado/);assert.match(attachmentHandoff({classification:'medical'}),/profissional/);
 assert.equal(profilePhotoURL('http://127.0.0.1/photo'),null);assert.equal(profilePhotoURL('https://pps.whatsapp.net@evil.test/a'),null);assert.equal(profilePhotoURL('https://pps.whatsapp.net/a')?.hostname,'pps.whatsapp.net');
});
test('private attachment endpoints require a signed session and UI scripts compile',async()=>{
 assert.equal((await inboxRoute(new Request('https://clinic.test/api/panel/attachments/'+randomUUID()),{})).status,401);
 new Script(await playgroundAsset('/playground.js')!.text());new Script(await panelAsset('/painel.js')!.text());
 assert.match(await playgroundAsset('/playground')!.text(),/record-button/);assert.match(await panelAsset('/painel')!.text(),/client-metrics/);
});
test('private Storage deletion precedes removal of the metadata pointer',async()=>{
 const calls:string[]=[],id=randomUUID(),path='org/agent/original',attachment={path,name:'original',mime:'text/plain',size:1,kind:'document',sha256:createHash('sha256').update('a').digest('hex')};let exists=true;
 const repo=new SupabaseRepository({url:'https://db.test',key:'private',organization:'org',agent:'agent'},async(input,init)=>{const u=new URL(String(input));if(init?.method==='DELETE'){calls.push('storage');assert.deepEqual(JSON.parse(String(init.body)).prefixes,[path]);return Response.json([]);}if(init?.method==='PATCH'){calls.push('metadata');exists=false;assert.ok(!JSON.parse(String(init.body)).attachment.path);return new Response(null,{status:204});}if(u.pathname.endsWith('/contacts'))return Response.json([{id:'contact'}]);if(u.pathname.endsWith('/conversations'))return Response.json([{id:'conversation'}]);return Response.json(exists?[{id,attachment}]:[]);});await repo.purgeAttachments('web-test');assert.deepEqual(calls,['storage','metadata']);
});

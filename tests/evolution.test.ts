import {AppError} from '../src/core.ts';
import test from 'node:test';
import assert from 'node:assert/strict';
import {normalizeEvent,normalizeOwnEvent,receiveWebhook,processInbound,sendText} from '../src/evolution.ts';
import type {Repository,Provider} from '../src/core.ts';
const payload=()=>({event:'messages.upsert',instance:'demo',data:{key:{id:'msg1',remoteJid:'5551999999999@s.whatsapp.net',fromMe:false},message:{conversation:'Olá'}}});
const input=()=>normalizeEvent(payload(),'demo','org')!;
function fixture(){const map=new Map<string,unknown>();let sends=0;const storage={get:async<T>(k:string)=>map.get(k) as T|undefined,put:async(k:string,v:unknown)=>{map.set(k,v)}};const repo:Repository={begin:async()=>({status:'pending',run_id:'run',ai_enabled:true}),finish:async()=>{},fail:async()=>{}};const provider:Provider={complete:async()=>({text:'{"intent":"greeting"}',model:'fake',usage:{}})};return {storage,repo,provider,send:async()=>{sends++;return 'outbound'},count:()=>sends};}
test('Evolution normalizes deterministic tenant-scoped IDs and filters loops/groups',()=>{
 assert.equal(input().request_id,input().request_id);
 assert.notEqual(input().request_id,normalizeEvent(payload(),'demo','other')!.request_id);
 const lid:any=payload();lid.data.key.remoteJid='123@lid';lid.data.key.remoteJidAlt='5551999999999@s.whatsapp.net';assert.equal(normalizeEvent(lid,'demo','org')!.contact,input().contact);
 const own=payload();own.data.key.fromMe=true;assert.equal(normalizeEvent(own,'demo','org'),null);
 const group=payload();group.data.key.remoteJid='123@g.us';assert.equal(normalizeEvent(group,'demo','org'),null);
 assert.throws(()=>normalizeEvent(payload(),'other','org'));
});
test('webhook rejects forged requests before routing',async()=>{
 let calls=0;const ns={getByName:()=>({fetch:async()=>{calls++;return Response.json({ok:true})}})};
 const env={EVOLUTION_WEBHOOK_SECRET:'x'.repeat(29),EVOLUTION_INSTANCE:'demo',ORGANIZATION_ID:'org',EVOLUTION_API_URL:'https://evolution.test',EVOLUTION_API_KEY:'fake'};
 const request=(token:string)=>new Request('https://test/webhooks/evolution',{method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify(payload())});
 assert.equal((await receiveWebhook(request('wrong'),env,ns)).status,401);assert.equal(calls,0);
 assert.equal((await receiveWebhook(request('x'.repeat(29)),env,ns)).status,200);assert.equal(calls,1);
});
test('persisted duplicate never sends twice, including after handler recreation',async()=>{
 const f=fixture();assert.equal((await processInbound(input(),f.storage,f.repo,f.provider,f.send)).status,200);
 assert.equal((await processInbound(input(),f.storage,f.repo,f.provider,f.send)).status,200);assert.equal(f.count(),1);
});
test('ambiguous send failure is recorded and never blindly resent',async()=>{
 const f=fixture();let calls=0;const send=async()=>{calls++;throw Error('timeout')};
 assert.equal((await processInbound(input(),f.storage,f.repo,f.provider,send)).status,503);
 const retry=await processInbound(input(),f.storage,f.repo,f.provider,send);
 assert.equal(retry.status,409);assert.equal((await retry.json()).status,'uncertain');assert.equal(calls,1);
});
test('paused conversation produces no WhatsApp send',async()=>{
 const f=fixture();f.repo.begin=async()=>({status:'pending',run_id:'run',ai_enabled:false});
 await processInbound(input(),f.storage,f.repo,f.provider,f.send);assert.equal(f.count(),0);
});
test('sender uses trusted configured URL and requires Evolution message acknowledgement',async()=>{
 const env={EVOLUTION_API_URL:'https://evolution.test',EVOLUTION_API_KEY:'fake',EVOLUTION_INSTANCE:'demo'};
 const transport:typeof fetch=async(url,init)=>{assert.equal(String(url),'https://evolution.test/message/sendText/demo');assert.deepEqual(JSON.parse(String(init?.body)),{number:'5551999999999',text:'olá'});return Response.json({key:{id:'confirmed'}})};
 assert.equal(await sendText(env,'5551999999999','olá',transport),'confirmed');
 await assert.rejects(()=>sendText(env,'5551999999999','olá',async()=>Response.json({})),/evolution_send_unconfirmed/);
});

test('configuration diagnostics require correct authentication and reveal names only',async()=>{
 const env={EVOLUTION_WEBHOOK_SECRET:'test-secret'};
 const request=(token:string)=>new Request('https://test/webhooks/evolution',{method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:'{}'});
 assert.equal((await receiveWebhook(request('wrong'),env)).status,401);
 const response=await receiveWebhook(request('test-secret'),env);
 assert.equal(response.status,503);
 const data=await response.json();assert.ok(data.missing.includes('WHATSAPP_CONVERSATIONS'));assert.ok(data.missing.includes('EVOLUTION_API_KEY'));
 assert.equal(JSON.stringify(data).includes('test-secret'),false);
});

test('provider failure sends one notice and duplicates do not send again',async()=>{
 for(const code of ['provider_invalid_response','provider_rate_limited']){
  const f=fixture();let failed='';f.repo.fail=async(_run,error)=>{failed=error};
  f.provider.complete=async()=>{throw new AppError(code,503)};
  const send=async(number:string,text:string)=>{assert.equal(number,input().number);assert.match(text,/não foram atualizados/);return f.send()};
  const response=await processInbound(input(),f.storage,f.repo,f.provider,send);
  assert.equal(response.status,200);assert.equal((await response.json()).status,'notified');assert.equal(failed,code);
  const duplicate=await processInbound(input(),f.storage,f.repo,f.provider,send);
  assert.equal(duplicate.status,200);assert.equal(f.count(),1);
 }
});
test('ambiguous notification delivery is not retried',async()=>{
 const f=fixture();let attempts=0;f.provider.complete=async()=>{throw new AppError('provider_invalid_response',502)};
 const send=async()=>{attempts++;throw Error('timeout')};
 assert.equal((await processInbound(input(),f.storage,f.repo,f.provider,send)).status,503);
 assert.equal((await processInbound(input(),f.storage,f.repo,f.provider,send)).status,409);assert.equal(attempts,1);
});

test('own event routing supports staff audio, LID and text without accepting groups or imports',async()=>{
 const p:any=payload();p.data.key.fromMe=true;p.data.message={audioMessage:{url:'https://media.test'}};
 const own=normalizeOwnEvent(p,'demo','org')!;
 assert.equal(own.contact,input().contact);assert.notEqual(own.request_id,input().request_id);
 p.data.key.remoteJid='123@lid';p.data.key.remoteJidAlt=input().contact;
 assert.equal(normalizeOwnEvent(p,'demo','org')!.contact,input().contact);
 p.data.type='append';assert.equal(normalizeOwnEvent(p,'demo','org'),null);delete p.data.type;
 p.data.key.remoteJid='123@g.us';assert.equal(normalizeOwnEvent(p,'demo','org'),null);
 p.data.key.remoteJid=input().contact;
 let calls=0;
 const ns={getByName:()=>({fetch:async(req:Request)=>{calls++;assert.equal(new URL(req.url).pathname,'/own');return Response.json({status:'human'})}})};
 const env={EVOLUTION_WEBHOOK_SECRET:'fake-secret',EVOLUTION_INSTANCE:'demo',ORGANIZATION_ID:'org',EVOLUTION_API_URL:'https://evolution.test',EVOLUTION_API_KEY:'fake'};
 const response=await receiveWebhook(new Request('https://worker.test/webhooks/evolution',{method:'POST',headers:{Authorization:'Bearer fake-secret','Content-Type':'application/json'},body:JSON.stringify(p)}),env,ns);
 assert.equal(response.status,200);assert.equal(calls,1);
});
test('cancelled queued reply is terminal and never resent after resume or webhook retry',async()=>{
 const f=fixture();let attempts=0;
 const response=await processInbound(input(),f.storage,f.repo,f.provider,async()=>{attempts++;throw new AppError('delivery_cancelled',409)});
 assert.equal(response.status,200);assert.equal((await response.json()).status,'cancelled');
 const replay=await processInbound(input(),f.storage,f.repo,f.provider,f.send);
 assert.equal(replay.status,200);assert.equal((await replay.json()).status,'cancelled');
 assert.equal(attempts,1);assert.equal(f.count(),0);
});

test('a failure notice cancelled by human intervention is terminal and is not labelled as an uncertain send',async()=>{
 const f=fixture();f.provider.complete=async()=>{throw new AppError('provider_rate_limited',503)};
 const response=await processInbound(input(),f.storage,f.repo,f.provider,async()=>{throw new AppError('delivery_cancelled',409)});
 assert.equal(response.status,200);assert.equal((await response.json()).status,'cancelled');
 const replay=await processInbound(input(),f.storage,f.repo,f.provider,f.send);
 assert.equal(replay.status,200);assert.equal((await replay.json()).status,'cancelled');assert.equal(f.count(),0);
});

test('an interrupted in-flight run cancels WhatsApp delivery without sending a generic failure notice',async()=>{
 const f=fixture();f.repo.finish=async()=>{throw new AppError('conversation_interrupted',409)};
 const response=await processInbound(input(),f.storage,f.repo,f.provider,f.send);
 assert.equal(response.status,200);assert.equal((await response.json()).status,'cancelled');assert.equal(f.count(),0);
});

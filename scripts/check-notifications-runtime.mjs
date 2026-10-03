import assert from 'node:assert/strict';
import {createECDH,randomBytes} from 'node:crypto';
import {build} from 'esbuild';
import {Miniflare,convertV4MiniflareOptions} from 'miniflare';
const bundle=await build({entryPoints:['src/worker.ts'],bundle:true,write:false,format:'esm',platform:'browser',external:['node:crypto']});
const token='t'.repeat(48),origin='https://worker.test';let sends=0;
const mf=new Miniflare(convertV4MiniflareOptions({modules:true,compatibilityDate:'2026-09-29',compatibilityFlags:['nodejs_compat'],script:bundle.outputFiles[0].text,durableObjects:{CLINIC_NOTIFICATIONS:{className:'ClinicNotifications',useSQLite:true}},bindings:{ENABLE_AGENT_TEST_ENDPOINT:'true',AGENT_TEST_TOKEN:token,LLM_PROVIDER:'openrouter',OPENROUTER_MODEL:'fake',OPENROUTER_API_KEY:'fake',SUPABASE_URL:'https://db.test',SUPABASE_SECRET_KEY:'fake',ORGANIZATION_ID:'org',AGENT_ID:'agent',GOOGLE_REDIRECT_URI:origin+'/api/calendar/callback'},outboundService:async req=>{
 assert.equal(new URL(req.url).hostname,'fcm.googleapis.com');assert.match(req.headers.get('Authorization'),/^vapid t=/);assert.equal(req.headers.get('Content-Encoding'),'aes128gcm');assert.ok((await req.arrayBuffer()).byteLength>100);sends++;return new Response('',{status:201});
}}));
let cookie='';
const send=(path,body)=>mf.dispatchFetch(origin+path,{method:body?'POST':'GET',headers:{Origin:origin,'Content-Type':'application/json',Cookie:cookie},...(body?{body:JSON.stringify(body)}:{})});
try{
 assert.equal((await send('/api/notifications/status')).status,401);
 const login=await send('/api/playground/session',{token});assert.equal(login.status,200);cookie=login.headers.get('set-cookie').split(';')[0];
 const status=await send('/api/notifications/status');assert.equal(status.status,200);assert.equal((await status.json()).public_key.length,87);
 const page=await(await send('/playground')).text();assert.match(page,/Ativar neste celular/);
 const sw=await send('/notifications-sw.js');assert.equal(sw.status,200);assert.match(sw.headers.get('Content-Security-Policy'),/worker-src 'self'/);
 const peer=createECDH('prime256v1');peer.generateKeys();
 const subscription={endpoint:'https://fcm.googleapis.com/fcm/send/test-token',keys:{p256dh:peer.getPublicKey().toString('base64url'),auth:randomBytes(16).toString('base64url')}};
 const sub=await send('/api/notifications/subscribe',{subscription});assert.equal(sub.status,200);const {id}=await sub.json();
 assert.equal((await send('/api/notifications/test',{id})).status,202);
 for(let i=0;i<30&&sends===0;i++)await new Promise(r=>setTimeout(r,200));
 assert.equal(sends,1,'durable alarm should deliver via mocked push provider');
 const result=await(await send('/api/notifications/status')).json();assert.equal(result.accepted,1);assert.equal(result.pending,0);
 assert.equal((await send('/api/notifications/unsubscribe',{id})).status,200);
 assert.equal((await(await send('/api/notifications/status')).json()).devices,0);
 console.log('Notifications runtime passed: auth, browser assets, native crypto, durable alarm, provider acceptance, unsubscribe (mock provider only).');
}finally{await mf.dispose();}

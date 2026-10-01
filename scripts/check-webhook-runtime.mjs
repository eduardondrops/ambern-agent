import assert from 'node:assert/strict';
import {build} from 'esbuild';
import {Miniflare,convertV4MiniflareOptions} from 'miniflare';
const bundle=await build({entryPoints:['src/worker.ts'],bundle:true,write:false,format:'esm',platform:'browser',external:['node:crypto']});
let sends=0,active=0,maxActive=0;
const mf=new Miniflare(convertV4MiniflareOptions({modules:true,compatibilityDate:'2026-09-29',compatibilityFlags:['nodejs_compat'],script:bundle.outputFiles[0].text,durableObjects:{GOOGLE_CALENDAR_CONNECTIONS:{className:'GoogleCalendarConnection',useSQLite:true},WHATSAPP_CONVERSATIONS:{className:'WhatsAppConversation',useSQLite:true}},bindings:{LLM_PROVIDER:'openrouter',OPENROUTER_MODEL:'fake',OPENROUTER_API_KEY:'fake',SUPABASE_URL:'https://db.test',SUPABASE_SECRET_KEY:'fake',ORGANIZATION_ID:'org',AGENT_ID:'agent',EVOLUTION_WEBHOOK_SECRET:'x'.repeat(32),EVOLUTION_API_URL:'https://evolution.test',EVOLUTION_API_KEY:'fake',EVOLUTION_INSTANCE:'demo'},outboundService:async request=>{
 const url=new URL(request.url);
 if(url.pathname.endsWith('/agent_begin_v3')){active++;maxActive=Math.max(maxActive,active);return Response.json({status:'pending',run_id:'run',ai_enabled:true,facts:{}})}
 if(url.pathname.endsWith('/agent_finish_v2'))return new Response(null,{status:204});
 if(url.hostname==='openrouter.ai')return Response.json({choices:[{message:{content:'{"intent":"greeting"}'}}]});
 if(url.pathname==='/message/sendText/demo'){sends++;active--;return Response.json({key:{id:'outbound-'+sends}})}
 throw Error('Unexpected outbound request');
}}));
const request=id=>mf.dispatchFetch('https://worker.test/webhooks/evolution',{method:'POST',headers:{Authorization:'Bearer '+'x'.repeat(32),'Content-Type':'application/json'},body:JSON.stringify({event:'messages.upsert',instance:'demo',data:{key:{id,fromMe:false,remoteJid:'5551999999999@s.whatsapp.net'},message:{conversation:'Olá'}}})});
try{
 const results=await Promise.all([request('one'),request('two'),request('one')]);
 for(const response of results)assert.equal(response.status,200,await response.text());
 assert.equal(sends,2);assert.equal(maxActive,1);
 console.log('Worker + Durable Object: authenticated events, serialized processing, duplicate suppression and outbound acknowledgement passed (mock services).');
}finally{await mf.dispose()}

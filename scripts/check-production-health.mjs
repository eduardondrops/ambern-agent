import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {setTimeout as wait} from 'node:timers/promises';
const expected=JSON.parse(await readFile(new URL('../package.json',import.meta.url),'utf8')).version;
const endpoint='https://ambern-agent.eduardonunesdrops.workers.dev/health';
let last='not checked';
// Read-only public health check. Never contacts chat, patients or calendars.
for(let attempt=0;attempt<12;attempt++){
 try{
  const r=await fetch(endpoint+'?release='+encodeURIComponent(expected),{redirect:'error',headers:{'Cache-Control':'no-cache'},signal:AbortSignal.timeout(10000)});
  if(r.ok){
   const health=await r.json();last=String(health.version??'missing version');
   if(health.status==='ok'&&health.service==='ambern-agent'&&health.runtime==='cloudflare-workers'&&health.version===expected){
    console.log('Production health verified: ambern-agent '+expected+' (Cloudflare Workers).');process.exit(0);
   }
  }else last='HTTP '+r.status;
 }catch{last='health unavailable';}
 if(attempt<11)await wait(5000);
}
assert.fail('Production did not report version '+expected+'; last result: '+last);

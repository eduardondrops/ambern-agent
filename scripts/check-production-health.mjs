import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {setTimeout as wait} from 'node:timers/promises';
const expected=JSON.parse(await readFile(new URL('../package.json',import.meta.url),'utf8')).version;
const endpoint='https://ambern-agent.eduardonunesdrops.workers.dev/health';
const publicAssets=[
 ['embed.js','text/javascript',['window.AmbernChat','attachShadow']],
 ['integration.html','text/html',['Ambern · Instalar chat no site','data-widget','/widget/embed.js']],
 ['react.txt','text/plain',['export default function AmbernChat','useEffect','/widget/embed.js']]
];
let last='not checked';
// Read-only public release check. Never contacts chat, patients or calendars.
for(let attempt=0;attempt<12;attempt++){
 try{
  const r=await fetch(endpoint+'?release='+encodeURIComponent(expected),{redirect:'error',headers:{'Cache-Control':'no-cache'},signal:AbortSignal.timeout(10000)});
  if(r.ok){
   const health=await r.json();last=String(health.version??'missing version');
   if(health.status==='ok'&&health.service==='ambern-agent'&&health.runtime==='cloudflare-workers'&&health.version===expected){
    const assets=await Promise.all(publicAssets.map(async([path,type,markers])=>{
     // Static HTML has a canonical extensionless URL. Follow its public redirect,
     // as a browser does; these requests carry no cookie or authorization.
     const asset=await fetch(new URL('/widget/'+path,endpoint),{redirect:'follow',headers:{'Cache-Control':'no-cache'},signal:AbortSignal.timeout(10000)});
     if(new URL(asset.url).origin!==new URL(endpoint).origin||!asset.ok||!asset.headers.get('content-type')?.startsWith(type)){
      console.warn('Public widget asset '+path+': HTTP '+asset.status+'; unexpected origin or content type.');return false;
     }
     const body=await asset.text(),valid=markers.every(marker=>body.includes(marker));
     if(!valid)console.warn('Public widget asset '+path+': content markers missing.');
     return valid;
    }));
    if(assets.every(Boolean)){
     console.log('Production health and public widget installation assets verified: ambern-agent '+expected+' (Cloudflare Workers).');process.exit(0);
    }
    last='public widget installation assets unavailable or invalid';
   }
  }else last='HTTP '+r.status;
 }catch{last='public release unavailable';}
 if(attempt<11)await wait(5000);
}
assert.fail('Production release '+expected+' was not verified; last result: '+last);


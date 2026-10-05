import {test} from 'node:test';
import assert from 'node:assert/strict';
import {Script} from 'node:vm';
import {createPlaygroundHandler} from '../src/playground.ts';
import {panelRoute} from '../src/panel.ts';
import {panelAsset} from '../src/panel-ui.ts';
import {randomUUID} from 'node:crypto';
const key='x'.repeat(48),origin='https://clinic.test';
async function cookie(){const h=createPlaygroundHandler({async begin(){throw Error();},async finish(){},async fail(){},async snapshot(){return {state:'active',memory:{},runs:[]};}},{async complete(){throw Error();}},key);const r=await h(new Request(origin+'/api/playground/session',{method:'POST',headers:{Origin:origin,'Content-Type':'application/json'},body:JSON.stringify({token:key})}));return r.headers.get('Set-Cookie')!.split(';')[0]!;}
test('panel blocks cross-origin writes and cannot select a tenant from submitted data',async()=>{
 const c=await cookie();let calls=0;
 const env={AGENT_TEST_TOKEN:key,SUPABASE_URL:'https://db.test',SUPABASE_SECRET_KEY:'private',ORGANIZATION_ID:'org',AGENT_ID:'agent'};
 const transport:typeof fetch=async input=>{calls++;const u=new URL(String(input));assert.equal(u.searchParams.get('organization_id'),'eq.org');return Response.json([]);};
 const b={conversation_id:randomUUID(),request_id:randomUUID(),action:'pause',content:''};
 const cross=await panelRoute(new Request(origin+'/api/panel/control',{method:'POST',headers:{Cookie:c,Origin:'https://evil.test','Content-Type':'application/json'},body:JSON.stringify(b)}),env,transport);assert.equal(cross.status,403);assert.equal(calls,0);
 const forged=await panelRoute(new Request(origin+'/api/panel/control',{method:'POST',headers:{Cookie:c,Origin:origin,'Content-Type':'application/json'},body:JSON.stringify({...b,organization_id:'other'})}),env,transport);assert.equal(forged.status,400);assert.equal(calls,0);
 const absent=await panelRoute(new Request(origin+'/api/panel/control',{method:'POST',headers:{Cookie:c,Origin:origin,'Content-Type':'application/json'},body:JSON.stringify(b)}),env,transport);assert.equal(absent.status,404);assert.equal(calls,1);
});
test('panel assets contain no embedded patient data, use a restrictive CSP, and script syntax is valid',async()=>{
 const page=panelAsset('/painel')!;assert.equal(page.status,200);assert.match(page.headers.get('Content-Security-Policy')!,/frame-ancestors 'none'/);assert.match(await page.text(),/Painel|painel/);
 const script=await panelAsset('/painel.js')!.text();new Script(script);assert.doesNotMatch(script,/localStorage|innerHTML\s*=\s*.*content/);
 assert.equal(panelAsset('/painel/unknown'),null);
});

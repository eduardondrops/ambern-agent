import {test} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {createPlaygroundHandler} from '../src/playground.ts';
import type {PlaygroundRepository} from '../src/playground.ts';
import {SupabaseRepository} from '../src/repository.ts';
import worker from '../src/worker.ts';
import {playgroundJS,playgroundHTML,playgroundAsset} from '../src/playground-ui.ts';
import {Script} from 'node:vm';
const origin='https://agent.test',key='k'.repeat(48);
function fixture(){
 const contacts:string[]=[];
 const repo:PlaygroundRepository={async begin(input){contacts.push(input.contact);return {run_id:randomUUID(),status:'pending',ai_enabled:true,memory:{},facts:{}};},async finish(){},async fail(){},async snapshot(contact){contacts.push(contact);return {state:'active',memory:{},runs:[]};}};
 const provider={async complete(){return {text:'{"intent":"greeting"}',model:'test',usage:{}};}};
 return {handler:createPlaygroundHandler(repo,provider,key),contacts};
}
function request(path:string,method='GET',data?:unknown,cookie?:string,source=origin){return new Request(origin+path,{method,headers:{Origin:source,'Content-Type':'application/json',...(cookie?{Cookie:cookie}:{})},...(data!==undefined?{body:JSON.stringify(data)}:{})});}
async function login(handler:ReturnType<typeof createPlaygroundHandler>){const r=await handler(request('/api/playground/session','POST',{token:key}));assert.equal(r.status,200);const c=r.headers.get('set-cookie')!;assert.match(c,/HttpOnly; SameSite=Strict/);assert.match(c,/Secure/);return c.split(';')[0]!;}
test('session requires correct credential and exact origin; cookie is protected',async()=>{
 const {handler}=fixture();
 assert.equal((await handler(request('/api/playground/session'))).status,401);
 assert.equal((await handler(request('/api/playground/session','POST',{token:'bad'}))).status,401);
 assert.equal((await handler(request('/api/playground/session','POST',{token:key},undefined,'https://attacker.test'))).status,403);
 const cookie=await login(handler);assert.equal((await handler(request('/api/playground/session','GET',undefined,cookie))).status,200);
 assert.equal((await handler(request('/api/playground/session','GET',undefined,cookie+'x'))).status,401);
 const logout=await handler(request('/api/playground/session','DELETE',undefined,cookie));assert.match(logout.headers.get('set-cookie')??'',/Max-Age=0/);
});
test('web contact namespace is derived from signed session; clients cannot choose tenant or WhatsApp contact',async()=>{
 const {handler,contacts}=fixture();const a=await login(handler),b=await login(handler),id=randomUUID();
 for(const cookie of [a,b])assert.equal((await handler(request('/api/playground/conversations/'+id,'GET',undefined,cookie))).status,200);
 assert.notEqual(contacts[0],contacts[1]);assert.match(contacts[0]!,/^web-/);
 const data={conversation_id:id,request_id:randomUUID(),message:'Olá'};
 assert.equal((await handler(request('/api/playground/messages','POST',{...data,contact:'whatsapp-contact'},a))).status,400);
 assert.equal((await handler(request('/api/playground/messages','POST',{...data,organization_id:randomUUID()},a))).status,400);
 assert.equal((await handler(request('/api/playground/messages','POST',data,a))).status,200);
 assert.equal(contacts[0],contacts.at(-1));
 assert.equal((await handler(request('/api/playground/messages','POST',data,a,'https://evil.test'))).status,403);
});
test('session cannot be reused after signing key rotates',async()=>{
 const f=fixture(),cookie=await login(f.handler),other=createPlaygroundHandler({async begin(){throw Error();},async finish(){},async fail(){},async snapshot(){throw Error();}},{async complete(){throw Error();}},'z'.repeat(48));
 assert.equal((await other(request('/api/playground/session','GET',undefined,cookie))).status,401);
});
test('oversized payloads and repeated login attempts are bounded',async()=>{
 const {handler}=fixture();const c=await login(handler);
 assert.equal((await handler(request('/api/playground/messages','POST',{message:'x'.repeat(17000)},c))).status,413);
 for(let i=0;i<9;i++)await handler(request('/api/playground/session','POST',{token:'wrong'}));
 assert.equal((await handler(request('/api/playground/session','POST',{token:key}))).status,429);
});
test('history queries scope organization, agent and contact without asking Evolution',async()=>{
 let call=0;
 const repo=new SupabaseRepository({url:'https://db.test',key:'secret',organization:'org-A',agent:'agent-A'},async(url)=>{
 const u=new URL(String(url));assert.equal(u.searchParams.get('organization_id'),'eq.org-A');call++;
 if(call===1){assert.match(u.searchParams.get('external_id')??'',/^eq.web-/);return Response.json([{id:'contact-A'}]);}
 if(call===2){assert.equal(u.searchParams.get('contact_id'),'eq.contact-A');assert.equal(u.searchParams.get('agent_id'),'eq.agent-A');return Response.json([{id:'conversation-A',state:'active',memory:{name:'Lia'}}]);}
 assert.equal(u.searchParams.get('conversation_id'),'eq.conversation-A');assert.equal(u.searchParams.get('limit'),u.pathname.endsWith('/conversation_inbox')?'100':'40');return Response.json([]);
 });
 const data=await repo.snapshot('web-'+randomUUID()+'-'+randomUUID());assert.equal(data.memory.name,'Lia');assert.equal(call,4);
 await assert.rejects(repo.snapshot('5511@s.whatsapp.net'),/invalid_contact/);
});
test('playground is opt-in; static shell contains no keys and has restrictive CSP',async()=>{
 assert.equal((await worker.fetch(request('/playground'),{})).status,404);
 const r=await worker.fetch(request('/playground'),{ENABLE_AGENT_TEST_ENDPOINT:'true'});assert.equal(r.status,200);
 assert.match(r.headers.get('content-security-policy')??'',/frame-ancestors 'none'/);
 assert.match(r.headers.get('x-robots-tag')??'',/noindex/);
 assert.ok(!playgroundHTML.includes(key));assert.equal(playgroundAsset('/missing'),null);
 new Script(playgroundJS);assert.ok(!playgroundJS.includes('innerHTML'));assert.ok(!playgroundJS.includes('localStorage'));
});
test('operator controls require session and origin, reject tenant injection and derive contact server-side',async()=>{
 const calls:{contact:string;action:string;content:string}[]=[];
 const repo:PlaygroundRepository={async begin(){throw Error();},async finish(){},async fail(){},async snapshot(){return {state:'active',memory:{},runs:[]};},async control(contact,_request,action,content){calls.push({contact,action,content});return {state:'handoff'};}};
 const handler=createPlaygroundHandler(repo,{async complete(){throw Error();}},key),cookie=await login(handler);
 const data={conversation_id:randomUUID(),request_id:randomUUID(),action:'pause',content:''};
 assert.equal((await handler(request('/api/playground/control','POST',data))).status,401);
 assert.equal((await handler(request('/api/playground/control','POST',data,cookie,'https://evil.test'))).status,403);
 assert.equal((await handler(request('/api/playground/control','POST',{...data,contact:'whatsapp'},cookie))).status,400);
 assert.equal((await handler(request('/api/playground/control','POST',data,cookie))).status,200);
 assert.equal(calls.length,1);assert.match(calls[0]!.contact,/^web-/);assert.ok(calls[0]!.contact.endsWith(data.conversation_id));
});

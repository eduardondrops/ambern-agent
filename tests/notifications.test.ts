import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createECDH,createDecipheriv,hkdfSync,randomBytes,createPublicKey,verify} from 'node:crypto';
import {pushKeys,pushRequest,validSubscription} from '../src/web-push.ts';
import {ClinicNotifications,notificationsRoute} from '../src/notifications.ts';
import type {CalendarStorage} from '../src/google-calendar.ts';
class Storage implements CalendarStorage {
 data=new Map<string,unknown>();alarms:number[]=[];
 async get<T>(k:string){return structuredClone(this.data.get(k)) as T|undefined;}
 async put<T>(k:string,v:T){this.data.set(k,structuredClone(v));}
 async delete(k:string){return this.data.delete(k);}
 async setAlarm(n:number){this.alarms.push(n);}
}
function subscription(){const peer=createECDH('prime256v1');peer.generateKeys();return {peer,sub:{endpoint:'https://fcm.googleapis.com/fcm/send/test-token',keys:{p256dh:peer.getPublicKey().toString('base64url'),auth:randomBytes(16).toString('base64url')}}};}
test('Web Push encrypts an interoperable single record and signs origin-bound VAPID',async()=>{
 const {sub,peer}=subscription(),keys=await pushKeys(),payload={id:'operation',body:'06/10 às 14h30'};
 const init=await pushRequest(sub,keys,payload,'https://clinic.test',1000000);
 const data=Buffer.from(init.body as Uint8Array),salt=data.subarray(0,16),publicKey=data.subarray(21,86),ciphertext=data.subarray(86);
 assert.equal(data.readUInt32BE(16),4096);assert.equal(data[20],65);
 const hkdf=(secret:Buffer|ArrayBuffer,s:Buffer,info:Buffer,n:number)=>Buffer.from(hkdfSync('sha256',secret instanceof ArrayBuffer?Buffer.from(secret):secret,s,info,n));
 const ikm=hkdf(peer.computeSecret(publicKey),Buffer.from(sub.keys.auth,'base64url'),Buffer.concat([Buffer.from('WebPush: info\0'),peer.getPublicKey(),publicKey]),32);
 const cek=hkdf(ikm,salt,Buffer.from('Content-Encoding: aes128gcm\0'),16),iv=hkdf(ikm,salt,Buffer.from('Content-Encoding: nonce\0'),12);
 const decipher=createDecipheriv('aes-128-gcm',cek,iv);decipher.setAuthTag(ciphertext.subarray(-16));
 const clear=Buffer.concat([decipher.update(ciphertext.subarray(0,-16)),decipher.final()]);assert.equal(clear.at(-1),2);assert.deepEqual(JSON.parse(clear.subarray(0,-1).toString()),payload);
 const h=new Headers(init.headers),jwt=h.get('Authorization')!.split('t=')[1]!.split(',')[0]!,[a,b,c]=jwt.split('.');
 assert.deepEqual(JSON.parse(Buffer.from(b!,'base64url').toString()),{aud:'https://fcm.googleapis.com',exp:4600,sub:'https://clinic.test'});
 const raw=Buffer.from(keys.publicKey,'base64url');
 const key=createPublicKey({format:'jwk',key:{kty:'EC',crv:'P-256',x:raw.subarray(1,33).toString('base64url'),y:raw.subarray(33).toString('base64url')}});
 assert.equal(verify('sha256',Buffer.from(a+'.'+b),{key,dsaEncoding:'ieee-p1363'},Buffer.from(c!,'base64url')),true);
 assert.equal(init.redirect,'manual');assert.ok(!data.includes(Buffer.from(payload.body)));
});
test('subscriptions reject arbitrary destinations, redirects and malformed key material',async()=>{
 const {sub}=subscription();assert.deepEqual(await validSubscription(sub),sub);
 for(const endpoint of ['http://fcm.googleapis.com/fcm/send/a','https://localhost/fcm/send/a','https://fcm.googleapis.com.evil.test/fcm/send/a','https://fcm.googleapis.com:444/fcm/send/a','https://user@fcm.googleapis.com/fcm/send/a','https://fcm.googleapis.com/fcm/send/a?redirect=x'])await assert.rejects(validSubscription({...sub,endpoint}));
 await assert.rejects(validSubscription({...sub,keys:{...sub.keys,auth:'bad'}}));
});
test('durable push retries, deduplicates operations, removes expired devices and isolates tenants',async()=>{
 const storage=new Storage();let now=1000000,calls=0,status=503;
 const hub=new ClinicNotifications({storage},{GOOGLE_REDIRECT_URI:'https://clinic.test/api/calendar/callback'},async()=>{calls++;return new Response('',{status});},()=>now);
 const send=(path:string,body?:unknown)=>hub.fetch(new Request('https://internal/'+path,{method:body?'POST':'GET',...(body?{body:JSON.stringify(body)}:{})}));
 const {sub}=subscription(),registration=await(await send('subscribe',{subscription:sub})).json();
 const notice={id:'op-1',title:'Nova consulta',body:'06/10 às 14h30',url:'https://calendar.google.com/calendar/event?eid=demo'};
 await send('enqueue',notice);await send('enqueue',notice);assert.equal((await(await send('status')).json()).pending,1);
 await hub.alarm();assert.equal(calls,1);assert.equal((await(await send('status')).json()).pending,1);
 await hub.alarm();assert.equal(calls,1);now+=60000;status=201;await hub.alarm();assert.equal(calls,2);
 await send('enqueue',notice);await hub.alarm();assert.equal(calls,2);assert.equal((await(await send('status')).json()).accepted,1);
 status=410;await send('enqueue',{...notice,id:'op-2'});await hub.alarm();assert.equal((await(await send('status')).json()).devices,0);
 assert.equal((await send('test',{id:registration.id})).status,404);
 const second=new ClinicNotifications({storage:new Storage()},{GOOGLE_REDIRECT_URI:'https://clinic.test/api/calendar/callback'});
 assert.equal((await(await second.fetch(new Request('https://internal/status'))).json()).devices,0);
 assert.ok(storage.alarms.length);
});
test('public push APIs require admin session and never expose internal enqueue',async()=>{
 const env={AGENT_TEST_TOKEN:'x'.repeat(40),ORGANIZATION_ID:'org'};
 for(const action of ['status','subscribe','test','unsubscribe'])assert.equal((await notificationsRoute(new Request('https://clinic.test/api/notifications/'+action,{method:action==='status'?'GET':'POST'}),env)).status,401);
 assert.equal((await notificationsRoute(new Request('https://clinic.test/api/notifications/enqueue',{method:'POST'}),env)).status,404);
});

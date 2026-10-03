// Web Push single-record encryption (RFC 8291) and VAPID (RFC 8292).
// Uses runtime Web Crypto; no provider credentials or patient data in the browser.
import {AppError} from './core.ts';
export type PushSubscriptionData={endpoint:string;keys:{p256dh:string;auth:string}};
export type PushKeys={privateKey:JsonWebKey;publicKey:string};
const enc=new TextEncoder();
const bytes=(v:string)=>Uint8Array.from(Buffer.from(v,'base64url'));
const b64=(v:ArrayBuffer|Uint8Array)=>Buffer.from(v instanceof Uint8Array?v:new Uint8Array(v)).toString('base64url');
const join=(...parts:Uint8Array[])=>{const r=new Uint8Array(parts.reduce((n,p)=>n+p.length,0));let o=0;for(const p of parts){r.set(p,o);o+=p.length;}return r;};
export async function pushKeys():Promise<PushKeys>{
 const keys=await crypto.subtle.generateKey({name:'ECDSA',namedCurve:'P-256'},true,['sign','verify']);
 return {privateKey:await crypto.subtle.exportKey('jwk',keys.privateKey),publicKey:b64(await crypto.subtle.exportKey('raw',keys.publicKey))};
}
export async function validSubscription(value:unknown):Promise<PushSubscriptionData>{
 const s=value as PushSubscriptionData;
 try{
  if(typeof s?.endpoint!=='string'||s.endpoint.length>2048)throw Error();
  const u=new URL(s.endpoint);
  // Chrome Android only in this initial rollout. Never fetch client-selected arbitrary hosts.
  if(u.protocol!=='https:'||u.hostname!=='fcm.googleapis.com'||u.port||u.username||u.password||u.hash||u.search||!/^\/(?:fcm\/send|wp)\/[A-Za-z0-9_:\-]+$/.test(u.pathname))throw Error();
  if(!/^[A-Za-z0-9_-]{87}$/.test(s.keys?.p256dh)||!/^[A-Za-z0-9_-]{22}$/.test(s.keys?.auth))throw Error();
  await crypto.subtle.importKey('raw',bytes(s.keys.p256dh),{name:'ECDH',namedCurve:'P-256'},false,[]);
  return {endpoint:s.endpoint,keys:{p256dh:s.keys.p256dh,auth:s.keys.auth}};
 }catch{throw new AppError('push_invalid_subscription',400);}
}
async function hkdf(ikm:Uint8Array<ArrayBuffer>,salt:Uint8Array<ArrayBuffer>,info:Uint8Array<ArrayBuffer>,size:number){
 const key=await crypto.subtle.importKey('raw',ikm,'HKDF',false,['deriveBits']);
 return new Uint8Array(await crypto.subtle.deriveBits({name:'HKDF',hash:'SHA-256',salt,info},key,size*8));
}
export async function pushRequest(s:PushSubscriptionData,keys:PushKeys,payload:unknown,subject:string,now=Date.now()):Promise<RequestInit>{
 const ephemeral=await crypto.subtle.generateKey({name:'ECDH',namedCurve:'P-256'},true,['deriveBits']);
 const publicKey=new Uint8Array(await crypto.subtle.exportKey('raw',ephemeral.publicKey));
 const peer=await crypto.subtle.importKey('raw',bytes(s.keys.p256dh),{name:'ECDH',namedCurve:'P-256'},false,[]);
 const shared=new Uint8Array(await crypto.subtle.deriveBits({name:'ECDH',public:peer},ephemeral.privateKey,256));
 const ikm=await hkdf(shared,bytes(s.keys.auth),join(enc.encode('WebPush: info\0'),bytes(s.keys.p256dh),publicKey),32);
 const salt=crypto.getRandomValues(new Uint8Array(16));
 const cek=await hkdf(ikm,salt,enc.encode('Content-Encoding: aes128gcm\0'),16);
 const nonce=await hkdf(ikm,salt,enc.encode('Content-Encoding: nonce\0'),12);
 const text=enc.encode(JSON.stringify(payload));if(text.length>3000)throw Error('push_payload_too_large');
 const aes=await crypto.subtle.importKey('raw',cek,'AES-GCM',false,['encrypt']);
 const encrypted=new Uint8Array(await crypto.subtle.encrypt({name:'AES-GCM',iv:nonce},aes,join(text,new Uint8Array([2]))));
 const header=new Uint8Array(21);header.set(salt);new DataView(header.buffer).setUint32(16,4096);header[20]=65;
 const token=b64(enc.encode(JSON.stringify({typ:'JWT',alg:'ES256'})))+'.'+b64(enc.encode(JSON.stringify({aud:new URL(s.endpoint).origin,exp:Math.floor(now/1000)+3600,sub:subject})));
 const signing=await crypto.subtle.importKey('jwk',keys.privateKey,{name:'ECDSA',namedCurve:'P-256'},false,['sign']);
 const signature=await crypto.subtle.sign({name:'ECDSA',hash:'SHA-256'},signing,enc.encode(token));
 return {method:'POST',redirect:'manual',headers:{Authorization:'vapid t='+token+'.'+b64(signature)+', k='+keys.publicKey,'Content-Encoding':'aes128gcm','Content-Type':'application/octet-stream',TTL:'86400',Urgency:'normal'},body:join(header,publicKey,encrypted),signal:AbortSignal.timeout(10000)};
}

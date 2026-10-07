import {createHmac,randomUUID,timingSafeEqual} from 'node:crypto';
import {AppError,parseInput,respond} from './core.ts';
import type {Provider,Repository} from './core.ts';
import type {Memory} from './memory.ts';
export type PlaygroundSnapshot={state:string;memory:Memory;inbox?:Record<string,any>[];actions?:{id:string;action:string;content:string;created_at:string}[];runs:{id:string;request_id:string;input:string;reply:string|null;status:string;error_code:string|null;model:string|null;created_at:string}[]};
export interface PlaygroundRepository extends Repository {snapshot(contact:string):Promise<PlaygroundSnapshot>;control?(contact:string,request:string,action:string,content:string):Promise<unknown>}
const cookieName='__Host-ambern_playground';
const lifetime=8*60*60;
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const equal=(a:string,b:string)=>{const x=Buffer.from(a),y=Buffer.from(b);return x.length===y.length&&timingSafeEqual(x,y);};
const signature=(value:string,key:string)=>createHmac('sha256',key).update('ambern-playground-v1:'+value).digest('base64url');
export function playgroundSession(req:Request,key:string):string|null {
 const value=req.headers.get('cookie')?.split(';').map(s=>s.trim()).find(s=>s.startsWith(cookieName+'='))?.slice(cookieName.length+1);
 if(!value||value.length>512)return null;
 const parts=value.split('.');if(parts.length!==2||!equal(signature(parts[0]!,key),parts[1]!))return null;
 try{const data=JSON.parse(Buffer.from(parts[0]!,'base64url').toString());return uuid.test(data.id)&&Number.isInteger(data.exp)&&data.exp>Date.now()/1000&&data.exp<=Date.now()/1000+lifetime+30?data.id:null;}catch{return null;}
}
const json=(data:unknown,status=200,headers:Record<string,string>={})=>Response.json(data,{status,headers:{'Cache-Control':'no-store','Content-Type':'application/json; charset=utf-8','X-Content-Type-Options':'nosniff',...headers}});
async function body(req:Request):Promise<Record<string,unknown>> {
 if(!req.headers.get('content-type')?.includes('application/json'))throw new AppError('unsupported_media_type',415);
 const reader=req.body?.getReader();let size=0;const chunks:Uint8Array[]=[];
 if(reader)while(true){const {done,value}=await reader.read();if(done)break;size+=value.length;if(size>16384){await reader.cancel();throw new AppError('payload_too_large',413);}chunks.push(value);}
 try{const data:unknown=JSON.parse(Buffer.concat(chunks).toString());if(!data||typeof data!=='object'||Array.isArray(data))throw Error();return data as Record<string,unknown>;}catch{throw new AppError('invalid_json',400);}
}
export function createPlaygroundHandler(repo:PlaygroundRepository,provider:Provider,key:string){
 if(key.length<32)throw Error('Missing playground credential');
 // Isolate-local limits, matching the existing administrative surface.
 let start=Date.now(),logins=0,sends=0;
 return async(req:Request):Promise<Response>=>{
  const url=new URL(req.url),path=url.pathname;
  if(Date.now()-start>=60000){start=Date.now();logins=0;sends=0;}
  try{
   if(!['GET','POST','DELETE'].includes(req.method))return json({error:'method_not_allowed'},405);
   // Cookie-authenticated writes require an exact same-origin browser request.
   if(req.method!=='GET'&&req.headers.get('origin')!==url.origin)return json({error:'origin_not_allowed'},403);
   if(path==='/api/playground/session'&&req.method==='POST'){
    if(++logins>10)return json({error:'rate_limited'},429);
    const data=await body(req);
    if(Object.keys(data).some(k=>k!=='token')||typeof data.token!=='string'||!equal(data.token,key))return json({error:'unauthorized'},401);
    const id=randomUUID(),payload=Buffer.from(JSON.stringify({id,exp:Math.floor(Date.now()/1000)+lifetime})).toString('base64url');
    return json({authenticated:true},200,{'Set-Cookie':cookieName+'='+payload+'.'+signature(payload,key)+'; Path=/; Secure; HttpOnly; SameSite=Strict; Max-Age='+lifetime});
   }
   const sid=playgroundSession(req,key);
   if(!sid)return json({error:'unauthorized'},401);
   if(path==='/api/playground/session'){
    if(req.method==='GET')return json({authenticated:true});
    if(req.method==='DELETE')return json({authenticated:false},200,{'Set-Cookie':cookieName+'=; Path=/; Secure; HttpOnly; SameSite=Strict; Max-Age=0'});
    return json({error:'method_not_allowed'},405);
   }
   if(path==='/api/playground/messages'&&req.method==='POST'){
    if(++sends>30)return json({error:'rate_limited'},429);
    const data=await body(req);
    if(Object.keys(data).some(k=>!['conversation_id','request_id','message'].includes(k)))throw new AppError('unknown_field',400);
    if(typeof data.conversation_id!=='string'||!uuid.test(data.conversation_id))throw new AppError('invalid_conversation',400);
    const input=parseInput({request_id:data.request_id,message:data.message,contact:'web-'+sid+'-'+data.conversation_id});
    return json(await respond(input,repo,provider));
   }
   if(path==='/api/playground/control'&&req.method==='POST'){
    if(++sends>30)return json({error:'rate_limited'},429);
    const data=await body(req);
    if(Object.keys(data).some(k=>!['conversation_id','request_id','action','content'].includes(k)))throw new AppError('unknown_field',400);
    if(typeof data.conversation_id!=='string'||!uuid.test(data.conversation_id)||typeof data.request_id!=='string'||!uuid.test(data.request_id))throw new AppError('invalid_conversation',400);
    if(!['pause','resume','note'].includes(String(data.action))||typeof data.content!=='string'||data.content.length>2000)throw new AppError('invalid_input',400);
    if(!repo.control)throw new AppError('control_unavailable',503);
    return json(await repo.control('web-'+sid+'-'+data.conversation_id,data.request_id,String(data.action),data.content));
   }
   const match=path.match(/^\/api\/playground\/conversations\/([^/]+)$/);
   if(match&&req.method==='GET'){
    if(!uuid.test(match[1]!))throw new AppError('invalid_conversation',400);
    return json(await repo.snapshot('web-'+sid+'-'+match[1]));
   }
   return json({error:'not_found'},404);
  }catch(error){return json({error:error instanceof AppError?error.code:'internal_error',...(error instanceof AppError&&error.run_id?{run_id:error.run_id}:{})},error instanceof AppError?error.status:500);}
 };
}

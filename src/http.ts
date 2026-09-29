import {timingSafeEqual} from 'node:crypto';
import {AppError,parseInput,respond} from './core.ts';
import type {Provider,Repository} from './core.ts';
export function createHandler(repo:Repository,provider:Provider,token:string){
  if(token.length<32) throw new Error('AGENT_TEST_TOKEN must contain at least 32 characters');
  let windowStart=Date.now(), requests=0;
  return async(req:Request):Promise<Response>=>{
    const json=(data:unknown,status=200)=>Response.json(data,{status,headers:{'Cache-Control':'no-store','Content-Type':'application/json; charset=utf-8'}});
    if(new URL(req.url).pathname==='/health'&&req.method==='GET')return json({status:'ok',service:'ambern-agent',mode:'development'});
    if(new URL(req.url).pathname!=='/api/agent/test')return json({error:'not_found'},404);
    if(req.method!=='POST')return json({error:'method_not_allowed'},405);
    const received=Buffer.from(req.headers.get('authorization')??''),expected=Buffer.from('Bearer '+token);
    if(received.length!==expected.length||!timingSafeEqual(received,expected))return json({error:'unauthorized'},401);
    if(Date.now()-windowStart>60000){windowStart=Date.now();requests=0;}
    if(++requests>30)return json({error:'rate_limited'},429);
    if(!req.headers.get('content-type')?.includes('application/json'))return json({error:'unsupported_media_type'},415);
    try{
      const reader=req.body?.getReader();let size=0;const chunks:Uint8Array[]=[];
      if(reader)while(true){const {done,value}=await reader.read();if(done)break;size+=value.length;if(size>16384){await reader.cancel();throw new AppError('payload_too_large',413);}chunks.push(value);}
      let body:unknown;try{body=JSON.parse(Buffer.concat(chunks).toString());}catch{throw new AppError('invalid_json',400);}
      return json(await respond(parseInput(body),repo,provider));
    }catch(e){return json({error:e instanceof AppError?e.code:'internal_error'},e instanceof AppError?e.status:500);}
  };
}

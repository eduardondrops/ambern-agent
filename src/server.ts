import {readFile} from 'node:fs/promises';
import {createServer} from 'node:http';
import worker from './worker.ts';
const port=Number(process.env.PORT??3000);
const env={...process.env,ENABLE_AGENT_TEST_ENDPOINT:'true'};
const server=createServer(async(req,res)=>{
  try{
    const path=new URL(req.url??'/', 'http://localhost').pathname;
    if(req.method==='GET'&&['/assets/clinic-banner-v1.webp','/assets/studio-banner-v1.webp'].includes(path)){res.writeHead(200,{'Content-Type':'image/webp','Cache-Control':'public, max-age=86400'});res.end(await readFile(new URL('../../public'+path,import.meta.url)));return;}
    const chunks:Buffer[]=[];let size=0;
    for await(const chunk of req){size+=chunk.length;if(size>16384){res.writeHead(413);res.end();return;}chunks.push(chunk);}
    const response=await worker.fetch(new Request('http://'+(req.headers.host??'localhost:'+port)+req.url,{method:req.method,headers:req.headers as Record<string,string>,...(req.method!=='GET'&&req.method!=='HEAD'?{body:Buffer.concat(chunks)}:{})}),env);
    res.writeHead(response.status,Object.fromEntries(response.headers));res.end(await response.text());
  }catch{res.writeHead(500);res.end('{"error":"internal_error"}');}
});
server.requestTimeout=60000;
server.listen(port,'127.0.0.1',()=>console.log('Ambern Agent listening on loopback.'));

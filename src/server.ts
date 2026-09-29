import {createServer} from 'node:http';
import {createHandler} from './http.ts';
import {SupabaseRepository} from './repository.ts';
import {ChatProvider} from './provider.ts';
function required(name:string){const value=process.env[name];if(!value)throw new Error('Missing '+name);return value;}
const provider=required('LLM_PROVIDER');
if(provider!=='openrouter'&&provider!=='openai')throw new Error('Invalid LLM_PROVIDER');
const handler=createHandler(new SupabaseRepository({url:required('SUPABASE_URL'),key:required('SUPABASE_SERVICE_ROLE_KEY'),organization:required('ORGANIZATION_ID'),agent:required('AGENT_ID')}),new ChatProvider({provider,key:required(provider==='openrouter'?'OPENROUTER_API_KEY':'OPENAI_API_KEY'),model:required(provider==='openrouter'?'OPENROUTER_MODEL':'OPENAI_MODEL')}),required('AGENT_TEST_TOKEN'));
const server=createServer(async(req,res)=>{
  try{
    const chunks:Buffer[]=[];let size=0;
    for await(const chunk of req){size+=chunk.length;if(size>16384){res.writeHead(413);res.end();return;}chunks.push(chunk);}
    const response=await handler(new Request('http://localhost'+req.url,{method:req.method,headers:req.headers as Record<string,string>,...(req.method!=='GET'&&req.method!=='HEAD'?{body:Buffer.concat(chunks)}:{})}));
    res.writeHead(response.status,Object.fromEntries(response.headers));res.end(await response.text());
  }catch{res.writeHead(500);res.end('{"error":"internal_error"}');}
});
server.requestTimeout=60000;
server.listen(Number(process.env.PORT??3000),'127.0.0.1',()=>console.log('Ambern Agent listening on loopback.'));

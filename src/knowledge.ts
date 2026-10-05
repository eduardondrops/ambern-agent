import {AppError} from './core.ts';
import type {SupabaseRepository} from './repository.ts';
export function knowledgeDocument(input:unknown){
 const b=input as Record<string,unknown>;
 if(!b||typeof b!=='object'||Array.isArray(b)||Object.keys(b).some(k=>!['id','name','text'].includes(k))||typeof b.id!=='string'||!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(b.id)||typeof b.name!=='string'||!b.name.trim()||b.name.length>150||!/^.*\.(txt|md)$/i.test(b.name)||typeof b.text!=='string'||b.text.length<10||b.text.length>200000||b.text.includes('\0'))throw new AppError('knowledge_invalid_file',400);
 const text=b.text.normalize('NFC').trim();if(text.length<10||Buffer.byteLength(text,'utf8')>200000)throw new AppError('knowledge_invalid_file',400);const chunks:string[]=[];
 // Paragraph-sized retrieval; no original binary or provider-side document upload.
 for(let start=0;start<text.length;){let end=Math.min(start+1000,text.length);if(end<text.length){const boundary=text.lastIndexOf('\n',end);if(boundary>start+400)end=boundary;}chunks.push(text.slice(start,end).trim());start=end;while(text[start]==='\n')start++;}
 return {id:b.id,name:b.name.trim(),text,chunks};
}
export async function knowledgeFacts(repo:SupabaseRepository,org:string,agent:string,message:string){
 if(!/\?|\b(?:qual|quanto|onde|como|aceita|convenio|endereco|preco|valor|funciona|estacionamento)\b/i.test(message.normalize('NFD').replace(/[\u0300-\u036f]/g,'')))return [];
 const rows=await repo.rpc('clinic_knowledge_search',{p_org:org,p_agent:agent,p_query:message.slice(0,500)});
 return (Array.isArray(rows)?rows:[]).slice(0,3).map((r:{name:string;content:string})=>({question:'Base administrativa da clínica: '+r.name,answer:r.content.slice(0,800)}));
}

import {createHash} from 'node:crypto';
import {attachmentInfo} from './media.ts';
import {SupabaseRepository} from './repository.ts';
import type {Env} from './worker.ts';

export function profilePhotoURL(value:unknown):URL|null{
 if(typeof value!=='string')return null;
 try{const u=new URL(value);return u.protocol==='https:'&&!u.username&&!u.password&&!u.port&&/^([a-z0-9-]+\.)*pps\.whatsapp\.net$/.test(u.hostname)?u:null;}catch{return null;}
}
export async function captureWhatsAppProfile(repo:SupabaseRepository,env:Env,contact:string,name?:string,transport:typeof fetch=fetch){
 // Optional enrichment must never block or fail the patient's conversation.
 try{
  await repo.rpc('contact_profile',{p_org:env.ORGANIZATION_ID,p_agent:env.AGENT_ID,p_contact:contact,p_name:name?.slice(0,100)??''});
  const ct=await repo.select('contacts',{select:'id',external_id:'eq.'+contact,limit:'1'});if(!ct[0])return;
  const params={contact_id:'eq.'+ct[0].id,agent_id:'eq.'+env.AGENT_ID};
  const old=(await repo.select('client_profiles',{select:'photo_path,photo_checked_at',...params}))[0];
  if(old?.photo_checked_at&&Date.now()-Date.parse(old.photo_checked_at)<7*86400000)return;
  if(!env.EVOLUTION_API_URL||!env.EVOLUTION_API_KEY||!env.EVOLUTION_INSTANCE)return;
  const host=new URL(env.EVOLUTION_API_URL);if(host.protocol!=='https:'||host.username||host.password)return;
  const r=await transport(host.origin+'/chat/fetchProfilePictureUrl/'+encodeURIComponent(env.EVOLUTION_INSTANCE),{method:'POST',headers:{apikey:env.EVOLUTION_API_KEY,'Content-Type':'application/json'},body:JSON.stringify({number:contact}),signal:AbortSignal.timeout(10000)});
  if(!r.ok)return;const data=await r.json() as any,u=profilePhotoURL(data.profilePictureUrl);
  await repo.update('client_profiles',params,{photo_checked_at:new Date().toISOString()});
  if(!u)return;
  const image=await transport(u,{redirect:'error',signal:AbortSignal.timeout(10000)});if(!image.ok)return;
  const reader=image.body?.getReader();if(!reader)return;let size=0;const chunks:Uint8Array[]=[];
  for(;;){const {done,value}=await reader.read();if(done)break;size+=value.length;if(size>1024*1024){await reader.cancel();return;}chunks.push(value);}
  const bytes=Buffer.concat(chunks),info=attachmentInfo(bytes,'perfil',image.headers.get('content-type')??'');if(info.kind!=='image')return;
  const path=env.ORGANIZATION_ID+'/'+env.AGENT_ID+'/profiles/'+createHash('sha256').update(contact).digest('hex');
  // Recheck erasure after network work; do not upload into a deleted conversation.
  if(!await repo.profileWritable(contact))return;
  await repo.storageRequest(path,{method:'POST',headers:{'Content-Type':info.mime,'x-upsert':'true'},body:bytes});
  if(!await repo.profileWritable(contact)){await repo.removeStoredObjects([path]);return;}
  const saved=await repo.rpc('client_photo_save',{p_org:env.ORGANIZATION_ID,p_agent:env.AGENT_ID,p_contact:contact,p_path:path});if(!saved)await repo.removeStoredObjects([path]);
 }catch{ /* Missing/hidden profile photo is a supported state. */ }
}

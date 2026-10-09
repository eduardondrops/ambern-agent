import {webContact} from './widget-config.ts';
import {providerStatus} from './provider-status.ts';
import {knowledgeDocument} from './knowledge.ts';
import {AppError} from './core.ts';
import {playgroundSession} from './playground.ts';
import {SupabaseRepository} from './repository.ts';
import {calendarRoute,type CalendarNamespace} from './google-calendar.ts';
import {notificationsRoute} from './notifications.ts';
import {createHash} from 'node:crypto';
import type {Env} from './worker.ts';
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const json=(value:unknown,status=200)=>Response.json(value,{status,headers:{'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});
export async function panelRoute(req:Request,env:Env,transport:typeof fetch=(input,init)=>globalThis.fetch(input,init)){
 const url=new URL(req.url),path=url.pathname.slice('/api/panel/'.length);
 const sid=env.AGENT_TEST_TOKEN&&playgroundSession(req,env.AGENT_TEST_TOKEN);
 if(!sid)return json({error:'unauthorized'},401);
 if(req.method!=='GET'&&req.headers.get('origin')!==url.origin)return json({error:'origin_not_allowed'},403);
 const repo=new SupabaseRepository({url:env.SUPABASE_URL!,key:(env.SUPABASE_SECRET_KEY??env.SUPABASE_SERVICE_ROLE_KEY)!,organization:env.ORGANIZATION_ID!,agent:env.AGENT_ID!},transport);
 const ns=(env as unknown as {GOOGLE_CALENDAR_CONNECTIONS?:CalendarNamespace}).GOOGLE_CALENDAR_CONNECTIONS;
 const call=(action:string,body?:unknown)=>{if(!ns)throw new AppError('calendar_not_configured',503);return ns.get(ns.idFromName('google-calendar:'+env.ORGANIZATION_ID)).fetch(new Request('https://calendar.internal/'+action,{method:body===undefined?'GET':'POST',...(body===undefined?{}:{body:JSON.stringify(body)})}));};
 try{
  if(path==='clients'&&req.method==='GET')return json(await repo.rpc('client_directory',{p_org:env.ORGANIZATION_ID,p_agent:env.AGENT_ID,p_channel:['playground','website'].includes(url.searchParams.get('channel')||'')?url.searchParams.get('channel'):'whatsapp',p_offset:Math.max(0,Number(url.searchParams.get('offset'))||0),p_query:(url.searchParams.get('q')||'').slice(0,80),p_due:url.searchParams.get('due')==='true'}));
  const photo=path.match(/^clients\/([a-f0-9-]{36})\/photo$/i);
  if(photo&&req.method==='GET'){
   const row=(await repo.select('client_profiles',{select:'photo_path',contact_id:'eq.'+photo[1],agent_id:'eq.'+env.AGENT_ID,limit:'1'}))[0];if(!row?.photo_path)return json({error:'photo_not_available'},404);
   const r=await repo.storageRequest(row.photo_path);return new Response(r.body,{headers:{'Content-Type':r.headers.get('Content-Type')||'image/jpeg','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});
  }
  if(path==='context'&&req.method==='GET')return json({agency_id:env.AMBERN_AGENCY_ID||'primary',status:env.AMBERN_AGENCY_STATUS||'active'});
  if(path==='overview'&&req.method==='GET'){
   const [conversations,appointments,calendar,push]=await Promise.all([repo.rpc('operations_conversations',{p_org:env.ORGANIZATION_ID,p_agent:env.AGENT_ID,p_offset:Math.max(0,Number(url.searchParams.get('offset'))||0)}),call('operations').then(r=>r.json()),calendarRoute(new Request(url.origin+'/api/calendar/status',{headers:req.headers}),env,ns).then(r=>r.json()),notificationsRoute(new Request(url.origin+'/api/notifications/status',{headers:req.headers}),env).then(r=>r.json())]);
   return json({conversations,...appointments as object,calendar,push,identity:'Ambern · acesso administrativo',channel:'playground',whatsapp:env.EVOLUTION_API_URL&&env.EVOLUTION_INSTANCE?'configured':'missing',model:env.PLAYGROUND_LLM_MODEL??env.OPENROUTER_MODEL});
  }
  if(path==='ai-status'&&req.method==='GET'){const [status,last]=await Promise.all([providerStatus(env,transport),call('llm-status').then(r=>r.ok?r.json():null).catch(()=>null)]);return json({...status,last_model:(last as any)?.model??null,last_model_at:(last as any)?.at??null,last_error:(last as any)?.last_error??null,last_recovery:(last as any)?.last_recovery??null,metrics:(last as any)?.metrics??null});}
  if(path==='onboarding'&&req.method==='GET')return call('onboarding');
  if(path==='configuration'&&req.method==='GET')return call('configuration');
  if(path==='knowledge'&&req.method==='GET')return json({documents:await repo.select('clinic_knowledge_documents',{select:'id,name,created_at',agent_id:'eq.'+env.AGENT_ID,order:'created_at.desc',limit:'30'})});
  const preview=path.match(/^conversations\/([a-f0-9-]+)\/deletion$/i);
  if(preview&&req.method==='GET'){if(!uuid.test(preview[1]!))throw new AppError('invalid_input',400);return call('deletion-preview',{id:preview[1]});}
  const detail=path.match(/^conversations\/([a-f0-9-]+)$/i);
  if(detail&&req.method==='GET'){
   if(!uuid.test(detail[1]!))throw new AppError('invalid_input',400);
   const c=await repo.select('conversations',{select:'id,state,ai_enabled,memory,contact_id,control_version,deleting',id:'eq.'+detail[1],agent_id:'eq.'+env.AGENT_ID,limit:'1'});
   if(!c[0])throw new AppError('conversation_not_found',404);
   const [runs,actions,op,contacts]=await Promise.all([repo.select('agent_runs',{select:'id,request_id,input,reply,status,error_code,model,created_at',conversation_id:'eq.'+detail[1],order:'created_at.desc,id.desc',limit:'60'}),repo.select('playground_actions',{select:'id,action,content,created_at',conversation_id:'eq.'+detail[1],order:'created_at.desc',limit:'40'}),repo.select('operator_messages',{select:'id,kind,content,actor,delivery,created_at',conversation_id:'eq.'+detail[1],order:'created_at.desc',limit:'60'}),repo.select('contacts',{select:'external_id',id:'eq.'+c[0].contact_id,limit:'1'})]);
   return json({inbox:await repo.inboxRows(detail[1]!),conversation:{...c[0],external_id:contacts[0]?.external_id},runs:runs.reverse(),actions:[...actions,...op.map(a=>({...a,action:a.kind}))].sort((a,b)=>a.created_at.localeCompare(b.created_at))});
  }
  if(req.method!=='POST')return json({error:'not_found'},404);
  if(!req.headers.get('content-type')?.includes('application/json'))throw new AppError('unsupported_media_type',415);
  const text=await req.text();if(text.length>(path==='knowledge'?240000:path==='configuration'||path==='onboarding/draft'?240000:16000))throw new AppError('payload_too_large',413);
  let b:any;try{b=JSON.parse(text);}catch{throw new AppError('invalid_json',400);}
  if(!b||typeof b!=='object'||Array.isArray(b))throw new AppError('invalid_input',400);
  if(path==='clients/recall'){
   if(Object.keys(b).some(k=>!['contact_id','enabled','months','contacted'].includes(k))||!uuid.test(b.contact_id)||typeof b.enabled!=='boolean'||!Number.isInteger(b.months)||b.months<1||b.months>24||typeof b.contacted!=='boolean')throw new AppError('invalid_input',400);
   await repo.rpc('client_recall',{p_org:env.ORGANIZATION_ID,p_agent:env.AGENT_ID,p_contact:b.contact_id,p_enabled:b.enabled,p_months:b.months,p_contacted:b.contacted});return json({saved:true});
  }
  if(path==='appointments/complete'){
   if(Object.keys(b).some(k=>!['id','request_id'].includes(k))||typeof b.id!=='string'||b.id.length>200||!uuid.test(b.request_id))throw new AppError('invalid_input',400);
   await repo.rpc('appointment_complete',{p_org:env.ORGANIZATION_ID,p_agent:env.AGENT_ID,p_id:b.id,p_request:b.request_id,p_actor:'admin-session-'+createHash('sha256').update(sid).digest('hex').slice(0,16)});return json({saved:true});
  }
  if(path==='knowledge'){const document=knowledgeDocument(b);await repo.rpc('clinic_knowledge_save',{p_org:env.ORGANIZATION_ID,p_agent:env.AGENT_ID,p_document:document});return json({saved:true});}
  if(path==='knowledge/remove'){if(Object.keys(b).some(k=>k!=='id')||!uuid.test(b.id))throw new AppError('invalid_input',400);await repo.rpc('clinic_knowledge_remove',{p_org:env.ORGANIZATION_ID,p_agent:env.AGENT_ID,p_id:b.id});return json({erased:true});}
  if(path==='delete-conversation'){if(Object.keys(b).some(k=>!['id','confirmation'].includes(k))||!uuid.test(b.id)||typeof b.confirmation!=='string'||!/^[-a-f0-9]{64}$/.test(b.confirmation))throw new AppError('invalid_input',400);return call('delete-conversation',b);}
  if(path==='appointment-action'){if(Object.keys(b).some(k=>!['id','action','request_id','updated'].includes(k))||typeof b.id!=='string'||!b.id||b.id.length>200||!uuid.test(b.request_id)||!['confirm','cancel'].includes(b.action)||!Number.isFinite(b.updated))throw new AppError('invalid_input',400);return call('appointment-action',b);}
  if(path==='control'){
   if(Object.keys(b).some(k=>!['conversation_id','request_id','action','content'].includes(k))||!uuid.test(b.conversation_id)||!uuid.test(b.request_id)||!['pause','resume','note'].includes(b.action)||typeof b.content!=='string'||b.content.length>2000)throw new AppError('invalid_input',400);
   // Existing web sessions may be managed globally only on this authenticated operator surface.
   const rows=await repo.select('conversations',{select:'contact_id',id:'eq.'+b.conversation_id,agent_id:'eq.'+env.AGENT_ID,limit:'1'});
   if(!rows[0])throw new AppError('conversation_not_found',404);
   const ct=await repo.select('contacts',{select:'external_id',id:'eq.'+rows[0].contact_id,limit:'1'});
   if(b.action==='note'&&!webContact(ct[0]?.external_id||''))throw new AppError('operator_whatsapp_delivery_not_active',409);
   return json(await repo.rpc('operations_control',{p_org:env.ORGANIZATION_ID,p_agent:env.AGENT_ID,p_conversation:b.conversation_id,p_request:b.request_id,p_action:b.action,p_content:b.content,p_actor:'admin-session-'+createHash('sha256').update(sid).digest('hex').slice(0,16)}));
  }
  if(path==='simulate-reminder'){if(Object.keys(b).some(k=>k!=='id')||typeof b.id!=='string'||b.id.length>200)throw new AppError('invalid_input',400);return call('simulate-reminder',b);}
  if(['onboarding/draft','onboarding/review','onboarding/publish','onboarding/discard'].includes(path))return call(path,b);
  if(path==='configuration')return call('configuration',b);
  return json({error:'not_found'},404);
 }catch(e){return json({error:e instanceof AppError?e.code:'panel_failed'},e instanceof AppError?e.status:500);}
}


import {timingSafeEqual,createHash} from 'node:crypto';
import {AppError,parseInput,respond} from './core.ts';
import type {Input,Repository,Provider} from './core.ts';

export type Vars=Record<string,string|undefined>;
export interface ConversationNamespace {getByName(name:string):{fetch(request:Request):Promise<Response>}}
export type Inbound=Input & {number:string;profile_name?:string};
const json=(data:unknown,status=200)=>Response.json(data,{status,headers:{'Cache-Control':'no-store','Content-Type':'application/json; charset=utf-8'}});

export function normalizeEvent(value:any,instance:string,organization:string):Inbound|null {
  if(value?.instance!==instance)throw new AppError('wrong_instance',403);
  if(value?.event!=='messages.upsert'&&value?.event!=='MESSAGES_UPSERT')return null;
  const data=value.data,key=data?.key;
  // Never respond to our own messages, groups, broadcasts, or history imports.
  if(!key||key.fromMe!==false||data.type==='append')return null;
  const jid=typeof key.remoteJid==='string'&&key.remoteJid.endsWith('@lid')?key.remoteJidAlt:key.remoteJid;
  if(typeof jid!=='string'||!/^\d{7,16}@s\.whatsapp\.net$/.test(jid))return null;
  if(typeof key.id!=='string'||!key.id||key.id.length>200)throw new AppError('invalid_message_id',400);
  let message=data.message?.conversation??data.message?.extendedTextMessage?.text;
  const media=data.message?.audioMessage?'áudio':data.message?.imageMessage?'imagem':data.message?.documentMessage?'documento':null;
  if((typeof message!=='string'||!message.trim())&&media)message='Recebi '+media+' pelo WhatsApp. Encaminhamento humano para conferir o anexo.';
  if(typeof message!=='string'||!message.trim())return null;
  const hex=createHash('sha256').update(JSON.stringify([organization,instance,jid,key.id])).digest('hex');
  const request_id=hex.slice(0,8)+'-'+hex.slice(8,12)+'-8'+hex.slice(13,16)+'-a'+hex.slice(17,20)+'-'+hex.slice(20,32);
  return {...parseInput({request_id,contact:jid,message}),number:jid.split('@')[0],...(typeof data.pushName==='string'&&data.pushName.trim()?{profile_name:data.pushName.trim().slice(0,100)}:{})};
}

export type OwnMessage={contact:string;request_id:string;message_id:string};
export function normalizeOwnEvent(value:any,instance:string,organization:string):OwnMessage|null{
 if(value?.instance!==instance)throw new AppError('wrong_instance',403);
 if(value?.event!=='messages.upsert'&&value?.event!=='MESSAGES_UPSERT')return null;
 const data=value.data,key=data?.key;
 if(!key||key.fromMe!==true||data.type==='append')return null;
 const jid=typeof key.remoteJid==='string'&&key.remoteJid.endsWith('@lid')?key.remoteJidAlt:key.remoteJid;
 if(typeof jid!=='string'||!/^\d{7,16}@s\.whatsapp\.net$/.test(jid))return null;
 if(typeof key.id!=='string'||!key.id||key.id.length>200)throw new AppError('invalid_message_id',400);
 const hex=createHash('sha256').update(JSON.stringify([organization,instance,jid,'human',key.id])).digest('hex');
 const request_id=hex.slice(0,8)+'-'+hex.slice(8,12)+'-8'+hex.slice(13,16)+'-a'+hex.slice(17,20)+'-'+hex.slice(20,32);
 return {contact:jid,request_id,message_id:key.id};
}

export async function receiveWebhook(request:Request,env:Vars,namespace?:ConversationNamespace):Promise<Response>{
  if(request.method!=='POST')return json({error:'method_not_allowed'},405);
  const secret=env.EVOLUTION_WEBHOOK_SECRET;
  if(!secret)return json({error:'webhook_not_configured'},503);
  const got=Buffer.from(request.headers.get('authorization')??''),expected=Buffer.from('Bearer '+secret);
  if(got.length!==expected.length||!timingSafeEqual(got,expected))return json({error:'unauthorized'},401);
  const missing=['EVOLUTION_INSTANCE','ORGANIZATION_ID','EVOLUTION_API_URL','EVOLUTION_API_KEY'].filter(name=>!env[name]);
  if(!namespace)missing.push('WHATSAPP_CONVERSATIONS');
  if(missing.length)return json({error:'webhook_not_configured',missing},503);
  if(!request.headers.get('content-type')?.includes('application/json'))return json({error:'unsupported_media_type'},415);
  try {
    const reader=request.body?.getReader();let size=0;const chunks:Uint8Array[]=[];
    if(reader)while(true){const {done,value}=await reader.read();if(done)break;size+=value.length;if(size>65536){await reader.cancel();throw new AppError('payload_too_large',413)}chunks.push(value);}
    let payload:unknown;try{payload=JSON.parse(Buffer.concat(chunks).toString('utf8'))}catch{throw new AppError('invalid_json',400)}
    const own=normalizeOwnEvent(payload,env.EVOLUTION_INSTANCE!,env.ORGANIZATION_ID!);
    if(own){
      const name=JSON.stringify([env.ORGANIZATION_ID,env.EVOLUTION_INSTANCE,own.contact]);
      return await namespace!.getByName(name).fetch(new Request('https://conversation/own',{method:'POST',body:JSON.stringify(own)}));
    }
    const input=normalizeEvent(payload,env.EVOLUTION_INSTANCE!,env.ORGANIZATION_ID!);
    if(!input)return json({status:'ignored'});
    const name=JSON.stringify([env.ORGANIZATION_ID,env.EVOLUTION_INSTANCE,input.contact]);
    return await namespace!.getByName(name).fetch(new Request('https://conversation/process',{method:'POST',body:JSON.stringify(input)}));
  }catch(e){return json({error:e instanceof AppError?e.code:'webhook_failed'},e instanceof AppError?e.status:503)}
}

export async function sendText(env:Vars,number:string,text:string,transport:typeof fetch=(input,init)=>globalThis.fetch(input,init)){
  if(!env.EVOLUTION_API_URL||!env.EVOLUTION_API_KEY||!env.EVOLUTION_INSTANCE)throw new AppError('evolution_not_configured',503);
  const url=new URL(env.EVOLUTION_API_URL);
  if(url.protocol!=='https:'||url.username||url.password)throw new AppError('invalid_evolution_url',503);
  const response=await transport(url.origin+'/message/sendText/'+encodeURIComponent(env.EVOLUTION_INSTANCE),{method:'POST',headers:{apikey:env.EVOLUTION_API_KEY,'Content-Type':'application/json'},body:JSON.stringify({number,text}),signal:AbortSignal.timeout(20000)});
  if(!response.ok)throw new AppError('evolution_send_failed',503);
  const result=await response.json() as any;
  if(typeof result?.key?.id!=='string')throw new AppError('evolution_send_unconfirmed',503);
  return result.key.id as string;
}

export interface DeliveryStorage {get<T>(key:string):Promise<T|undefined>;put(key:string,value:unknown):Promise<void>}
type Delivery={status:'processing'|'sending'|'sent'|'silent'|'failed'|'uncertain'|'notified'|'cancelled';run_id?:string;message_id?:string;error?:string};
// The caller serializes every message for this conversation. A persisted sending
// marker intentionally prevents blind retries after a crash/ambiguous timeout.
export async function processInbound(input:Inbound,storage:DeliveryStorage,repo:Repository,provider:Provider,send:(number:string,text:string,options?:{handoff:boolean})=>Promise<string>):Promise<Response>{
  const key='delivery:'+input.request_id;
  const previous=await storage.get<Delivery>(key);
  if(previous)return json({status:previous.status,duplicate:true,run_id:previous.run_id},['sent','silent','notified','cancelled'].includes(previous.status)?200:409);
  await storage.put(key,{status:'processing'});
  let sending=false;let run_id:string|undefined;
  try {
    const result=await respond(input,repo,provider);run_id=result.run_id;
    if(!result.reply){await storage.put(key,{status:'silent',run_id});return json({status:'silent',run_id})}
    await storage.put(key,{status:'sending',run_id});sending=true;
    const message_id=await send(input.number,result.reply,{handoff:'state' in result&&result.state==='handoff'});
    await storage.put(key,{status:'sent',run_id,message_id});
    return json({status:'sent',run_id});
  }catch(e){
    const error=e instanceof AppError?e.code:'processing_failed';
    if(error==='delivery_cancelled'||error==='conversation_interrupted'){
      await storage.put(key,{status:'cancelled',run_id,error});
      return json({status:'cancelled',run_id});
    }
    run_id??=e instanceof AppError?e.run_id:undefined;
    const providerError=error.startsWith('provider_')||error==='invalid_intent';
    const configurationError=['provider_insufficient_credits','provider_key_limit_exceeded','provider_budget_limited','provider_invalid_key','provider_permission_denied','provider_request_invalid','provider_model_unavailable'].includes(error);
    const calendarError=error.startsWith('calendar_')||error.startsWith('booking_');
    if(!sending&&(providerError||calendarError)){
      // Reserve notification before sending: duplicate webhooks cannot send it twice.
      await storage.put(key,{status:'sending',run_id,error});
      try {
        const message_id=await send(input.number,calendarError?'Não foi possível confirmar a operação de agenda. Envie “minha consulta” para conferir o resultado antes de tentar outra alteração. Se persistir, solicite atendimento humano.':configurationError?'O atendimento automático está indisponível e precisa ser conferido pela equipe. Você pode solicitar atendimento humano. Os dados desta mensagem ainda não foram atualizados.':'Não consegui processar esta mensagem agora. Os dados que você informou nela ainda não foram atualizados. Tente enviá-la novamente em alguns instantes.');
        await storage.put(key,{status:'notified',run_id,message_id,error});
        return json({status:'notified',run_id});
      }catch(notificationError){
        if(notificationError instanceof AppError&&notificationError.code==='delivery_cancelled'){
          await storage.put(key,{status:'cancelled',run_id,error:'delivery_cancelled'});
          return json({status:'cancelled',run_id});
        }
        await storage.put(key,{status:'uncertain',run_id,error});
        return json({error:'notification_unconfirmed',status:'uncertain',run_id},503);
      }
    }

    await storage.put(key,{status:sending?'uncertain':'failed',run_id,error});
    return json({error,status:sending?'uncertain':'failed',run_id},503);
  }
}


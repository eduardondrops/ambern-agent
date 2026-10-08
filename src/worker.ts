import {inboxRoute} from './inbox.ts';
import {widgetRoute,widgetAdminRoute} from './widget.ts';
import {captureWhatsAppProfile} from './clients.ts';
export {ConversationInbox} from './inbox.ts';
import {uiAsset} from './ui-design.ts';
import {agenciesRoute} from './agencies.ts';
import {agencyEnvironment,selectedAgency} from './agency-runtime.ts';
import {agencyAsset} from './agency-ui.ts';
export {AgencyDirectory} from './agencies.ts';
import {panelRoute} from './panel.ts';
import {panelAsset} from './panel-ui.ts';
import {notificationsRoute} from './notifications.ts';
export {ClinicNotifications} from './notifications.ts';
import {AppError} from './core.ts';
import {calendarRoute} from './google-calendar.ts';
import type {CalendarNamespace} from './google-calendar.ts';
export {GoogleCalendarConnection} from './google-calendar.ts';
import {createPlaygroundHandler} from './playground.ts';
import {playgroundAsset} from './playground-ui.ts';
import {WhatsAppDelivery} from './whatsapp-delivery.ts';
import type {OwnMessage} from './evolution.ts';
import {receiveWebhook,processInbound,sendText} from './evolution.ts';
import type {ConversationNamespace,DeliveryStorage,Inbound} from './evolution.ts';
import {createHandler} from './http.ts';
import {SupabaseRepository} from './repository.ts';
import {ChatProvider} from './provider.ts';

export type Env = Record<string, string | undefined>;
type Handler = (request: Request) => Promise<Response>;
const handlers = new WeakMap<Env, Handler>();
const playgroundHandlers = new WeakMap<Env, Handler>();

export function configuredServices(env: Env,playground=false) {
  const required = (name: string) => {
    const value = env[name];
    if (!value) throw new Error('Missing configuration');
    return value;
  };
  const provider = required('LLM_PROVIDER');
  if (provider !== 'openrouter' && provider !== 'openai') throw new Error('Invalid provider');
  const services={repo: new SupabaseRepository({
      url: required('SUPABASE_URL'),
      key: env.SUPABASE_SECRET_KEY || required('SUPABASE_SERVICE_ROLE_KEY'),
      organization: required('ORGANIZATION_ID'),
      agent: required('AGENT_ID'),
    }),
    provider: new ChatProvider({
      provider,
      key: required(provider === 'openrouter' ? 'OPENROUTER_API_KEY' : 'OPENAI_API_KEY'),
      model: required(provider === 'openrouter' ? 'OPENROUTER_MODEL' : 'OPENAI_MODEL'),
    }),
  };
  const ns=(env as unknown as {GOOGLE_CALENDAR_CONNECTIONS?:CalendarNamespace}).GOOGLE_CALENDAR_CONNECTIONS;
  services.repo.playgroundSecretary=playground&&env.ENABLE_PLAYGROUND_SECRETARY==='true';
  if(ns&&env.ENABLE_CALENDAR_BOOKING==='true')services.repo.booking=async(input,memory,controlVersion,history)=>{
   const r=await ns.get(ns.idFromName('google-calendar:'+env.ORGANIZATION_ID)).fetch(new Request('https://calendar.internal/chat',{method:'POST',redirect:'manual',body:JSON.stringify({agent:env.AGENT_ID,input:{request_id:input.request_id,contact:input.contact,message:input.message},memory,playground:services.repo.playgroundSecretary,control_version:controlVersion,history,...(services.repo.inboxRevision===undefined?{}:{inbox_revision:services.repo.inboxRevision}),...(services.repo.inboxWebsite?{website:services.repo.inboxWebsite}:{})})}));
   const data=await r.json() as any;if(!r.ok)throw new AppError(data.error??'calendar_failed',r.status);return data;
  };
  return services;
}

export function configuredHandler(env:Env):Handler {
  const {repo,provider}=configuredServices(env);
  return createHandler(repo,provider,env.AGENT_TEST_TOKEN??'');
}

export class WhatsAppConversation {
  private tail:Promise<unknown>=Promise.resolve();
  private delivery?:WhatsAppDelivery;
  constructor(private ctx:{storage:DeliveryStorage;waitUntil?:(promise:Promise<unknown>)=>void},private env:Env){}
  async fetch(request:Request):Promise<Response>{
    const controlRepo=new SupabaseRepository({url:this.env.SUPABASE_URL!,key:(this.env.SUPABASE_SECRET_KEY??this.env.SUPABASE_SERVICE_ROLE_KEY)!,organization:this.env.ORGANIZATION_ID!,agent:this.env.AGENT_ID!});
    this.delivery??=new WhatsAppDelivery(this.ctx.storage,{state:contact=>controlRepo.whatsappState(contact),pause:message=>controlRepo.whatsappPause(message)});
    const delivery=this.delivery;
    if(new URL(request.url).pathname==='/own'){
      // Keep human intervention independent from a pending generation/timer.
      try{return Response.json({status:await delivery.observe(await request.json() as OwnMessage)});}
      catch(e){return Response.json({error:e instanceof AppError?e.code:'control_failed'},{status:503});}
    }
    const task=this.tail.then(async()=>{
      if(new URL(request.url).pathname==='/purge'){
        const storage=this.ctx.storage as DeliveryStorage & {list(options:{prefix:string}):Promise<Map<string,unknown>>;delete(key:string):Promise<boolean>};
        for(const prefix of ['delivery:','whatsapp:'])for(const key of (await storage.list({prefix})).keys())await storage.delete(key);
        return Response.json({erased:true});
      }
      const input=await request.json() as Inbound;
      const {repo,provider}=configuredServices(this.env);
      const checkpoint=delivery.checkpoint(),begin=repo.begin.bind(repo);
      repo.begin=async message=>{const start=await delivery.started(checkpoint,await begin(message),message.contact);if(this.ctx.waitUntil)this.ctx.waitUntil(captureWhatsAppProfile(repo,this.env,input.contact,input.profile_name));return start;};
      const response=await processInbound(input,this.ctx.storage,repo,provider,(number,text,options)=>delivery.send(checkpoint,input.contact,()=>sendText(this.env,number,text),options?.handoff));
      await delivery.reconcile(input.contact);
      return response;
    });
    this.tail=task.catch(()=>undefined);
    return task;
  }
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const path = new URL(request.url).pathname;
    const clean=new Headers(request.headers);clean.delete('x-ambern-context');request=new Request(request,{headers:clean});
    const rootEnv=env;
    if(path.startsWith('/widget/')||path.startsWith('/api/widget/'))return widgetRoute(request,rootEnv);
    if (path === '/health' && request.method === 'GET') {
      return Response.json({status: 'ok', service: 'ambern-agent', runtime: 'cloudflare-workers', version: '0.20.1'}, {headers: {'Cache-Control': 'no-store'}});
    }
    if (path === '/webhooks/evolution') return receiveWebhook(request,env,(env as unknown as {WHATSAPP_CONVERSATIONS?:ConversationNamespace}).WHATSAPP_CONVERSATIONS);
    if (env.ENABLE_AGENT_TEST_ENDPOINT === 'true') {
      const shared=request.method==='GET'?uiAsset(path):null;if(shared)return shared;
      if(path.startsWith('/api/agencies/'))return agenciesRoute(request,rootEnv);
      const macro=request.method==='GET'?agencyAsset(path):null;if(macro)return macro;
      if((env as any).AMBERN_DIRECTORY&&path!=='/api/playground/session'){const id=selectedAgency(request,env.AGENT_TEST_TOKEN??'');if(!id)return Response.json({error:'invalid_agency_selection'},{status:401});try{env=await agencyEnvironment(id,rootEnv);}catch{return Response.json({error:'agency_not_found'},{status:404});}}
      if((rootEnv as any).AMBERN_DIRECTORY&&/^\/api\/(?:panel|playground|calendar|notifications)\//.test(path)&&path!=='/api/playground/session'&&path!=='/api/calendar/callback'){
        const expected=request.headers.get('x-ambern-agency-id'),selected=env.AMBERN_AGENCY_ID;
        if(expected&&expected!==selected||request.method!=='GET'&&!expected)return Response.json({error:'agency_context_changed'},{status:409,headers:{'Cache-Control':'no-store'}});
      }
      if(env.AMBERN_AGENCY_STATUS==='draft'&&['/api/playground/messages','/api/agent/test'].includes(path))return Response.json({error:'agency_not_active'},{status:409});
      if(path==='/api/playground/inbox'||/^\/api\/(?:playground|panel)\/attachments\//.test(path))return inboxRoute(request,env);
      if(path==='/api/panel/widget')return widgetAdminRoute(request,env);
      if(path.startsWith('/api/panel/'))return panelRoute(request,env);
      const panel=request.method==='GET'?panelAsset(path):null;if(panel)return panel;
      if(path.startsWith('/api/notifications/'))return notificationsRoute(request,env);
      if(path.startsWith('/api/calendar/'))return calendarRoute(request,env,(env as unknown as {GOOGLE_CALENDAR_CONNECTIONS?:CalendarNamespace}).GOOGLE_CALENDAR_CONNECTIONS);
      if(path==='/'&&request.method==='GET')return Response.redirect(new URL('/playground',request.url),302);
      const asset=request.method==='GET'?playgroundAsset(path):null;
      if(asset)return asset;
      if(path.startsWith('/api/playground/')){
        let web=playgroundHandlers.get(env);
        if(!web){try{const {repo,provider}=configuredServices(env,true);web=createPlaygroundHandler(repo,provider,env.AGENT_TEST_TOKEN??'');playgroundHandlers.set(env,web);}catch{return Response.json({error:'service_not_configured'},{status:503});}}
        return web(request);
      }
    }
    if (path !== '/api/agent/test') return Response.json({error: 'not_found'}, {status: 404});
    // The development endpoint is opt-in on a publicly reachable Worker.
    if (env.ENABLE_AGENT_TEST_ENDPOINT !== 'true') return Response.json({error: 'not_found'}, {status: 404});
    let handler = handlers.get(env);
    if (!handler) {
      try {handler = configuredHandler(env); handlers.set(env, handler);}
      catch {return Response.json({error: 'service_not_configured'}, {status: 503});}
    }
    return handler(request);
  },
};



import {createHmac,randomUUID,timingSafeEqual} from 'node:crypto';
import {AppError} from './core.ts';
export type WidgetConfig={id:string;enabled:boolean;origins:string[];color:string;position:'right'|'left';revision:number};
export type VisitorSession={widget:string;revision:number;origin:string;visitor:string;conversation:string;exp:number};
export const widgetUUID=/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i;
export const visitorLifetime=86400;
export function websiteOrigin(value:unknown):string {
 if(typeof value!=='string'||value.length>300)throw new AppError('invalid_website_origin',400);
 let url:URL;try{url=new URL(value);}catch{throw new AppError('invalid_website_origin',400);}
 const local=['localhost','127.0.0.1','[::1]'].includes(url.hostname);
 if(!/^(?:[a-z0-9][a-z0-9.-]*|\[[a-f0-9:]+\])$/i.test(url.hostname)||url.username||url.password||url.search||url.hash||url.pathname!=='/'||url.protocol!=='https:'&&!(local&&url.protocol==='http:'))throw new AppError('invalid_website_origin',400);
 return url.origin;
}
export function widgetSettings(body:Record<string,unknown>,old:WidgetConfig):WidgetConfig {
 if(Object.keys(body).some(k=>!['id','revision','enabled','origins','color','position'].includes(k))||body.revision!==old.revision||typeof body.enabled!=='boolean'||!Array.isArray(body.origins)||body.origins.length>20||typeof body.color!=='string'||!/^#[a-f0-9]{6}$/i.test(body.color)||!['left','right'].includes(String(body.position)))throw new AppError('invalid_widget_settings',400);
 const origins=[...new Set(body.origins.map(websiteOrigin))];
 if(body.enabled&&!origins.length)throw new AppError('widget_domain_required',400);
 return {...old,enabled:body.enabled,origins,color:body.color,position:body.position as WidgetConfig['position'],revision:old.revision+1};
}
const signature=(payload:string,key:string)=>createHmac('sha256',key).update('ambern-website-visitor-v1:'+payload).digest('base64url');
export function issueVisitor(widget:WidgetConfig,origin:string,key:string,now=Date.now()):{token:string;session:VisitorSession}{
 if(key.length<32||!widget.enabled||!widget.origins.includes(origin))throw new AppError('widget_not_available',403);
 const session:VisitorSession={widget:widget.id,revision:widget.revision,origin,visitor:randomUUID(),conversation:randomUUID(),exp:Math.floor(now/1000)+visitorLifetime};
 const payload=Buffer.from(JSON.stringify(session)).toString('base64url');return {token:payload+'.'+signature(payload,key),session};
}
export function readVisitor(token:unknown,widget:WidgetConfig,key:string,now=Date.now()):VisitorSession|null {
 if(typeof token!=='string'||token.length>1800||key.length<32||!widget.enabled)return null;
 const parts=token.split('.');if(parts.length!==2)return null;
 const expected=signature(parts[0]!,key),actual=parts[1]!;if(expected.length!==actual.length||!timingSafeEqual(Buffer.from(expected),Buffer.from(actual)))return null;
 try{const s=JSON.parse(Buffer.from(parts[0]!,'base64url').toString()) as VisitorSession;
  return s.widget===widget.id&&s.revision===widget.revision&&widgetUUID.test(s.visitor)&&widgetUUID.test(s.conversation)&&widget.origins.includes(s.origin)&&Number.isInteger(s.exp)&&s.exp>now/1000&&s.exp<=now/1000+visitorLifetime+30?s:null;
 }catch{return null;}
}
export const visitorContact=(s:VisitorSession)=>'site-'+s.visitor+'-'+s.conversation;
export const webContact=(s:string)=>/^(?:web|site)-[a-f0-9-]{36}-[a-f0-9-]{36}$/i.test(s);

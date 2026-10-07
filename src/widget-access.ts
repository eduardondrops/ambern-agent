import {AppError} from './core.ts';
import {directory} from './agency-runtime.ts';
import type {Env} from './worker.ts';
export type WebsiteGuard={id:string;revision:number};
export async function assertWebsiteActive(env:Env,guard:WebsiteGuard){
 const r=await directory(env).fetch(new Request('https://directory.internal/widget-resolve?id='+encodeURIComponent(guard.id))),data=await r.json() as any;
 if(!r.ok||!data.widget?.enabled||data.widget.revision!==guard.revision||data.agency!==(env.AMBERN_AGENCY_ID||'primary'))throw new AppError('widget_session_revoked',403);
}

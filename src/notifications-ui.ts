export const notificationsCard=String.raw`<section id="push-panel"><h3>NOTIFICAÇÕES NO CELULAR</h3><p class="hint">Ative no Chrome do Android da clínica. Receba avisos de novas consultas, cancelamentos e remarcações. Toque no aviso para abrir a agenda.</p><p class="hint">O cadastro deste aparelho é independente do WhatsApp. Consultas de teste no playground podem gerar notificações reais nos aparelhos ativados. Use o botão de teste para conferir a entrega no celular.</p><p id="push-status" class="hint" role="status">Notificações ainda não verificadas neste aparelho.</p><button id="push-enable" class="calendar-button" type="button">Ativar neste celular</button><button id="push-test" class="calendar-button" type="button" hidden>Enviar notificação de teste</button><button id="push-disable" class="calendar-button" type="button" hidden>Desativar neste aparelho</button><p class="hint">Os avisos continuam com a página fechada e após sair da sessão. Desative aqui antes de deixar de usar este aparelho. Nome e motivo não aparecem no aviso.</p></section>`;
export const notificationsJS=String.raw`
(()=>{
 const $=id=>document.getElementById(id);let registration=null;
 const supported='serviceWorker' in navigator&&'PushManager' in window&&'Notification' in window;
 const messages={unauthorized:'Entre no playground para ativar os avisos.',push_not_configured:'Notificações aguardando publicação.',push_invalid_subscription:'Use o Chrome atualizado no Android para ativar este aparelho.',push_device_limit:'Limite de 10 aparelhos atingido. Desative um aparelho antes de continuar.',push_device_missing:'Ative novamente este aparelho antes de testar.',agency_context_changed:'Outra clínica foi aberta. Recarregue esta página antes de alterar os avisos.',rate_limited:'Aguarde um minuto antes de enviar outro teste.'};
 async function api(action,body){const r=await fetch('/api/notifications/'+action,{method:body?'POST':'GET',credentials:'same-origin',headers:{'Content-Type':'application/json',...(globalThis.ambernAgencyID?{'X-Ambern-Agency-ID':globalThis.ambernAgencyID}:{})},...(body?{body:JSON.stringify(body)}:{})});const d=await r.json();if(!r.ok)throw Error(messages[d.error]||'Não foi possível concluir. Tente novamente.');return d;}
 const decode=s=>Uint8Array.from(atob(s.replace(/-/g,'+').replace(/_/g,'/').padEnd(Math.ceil(s.length/4)*4,'=')),c=>c.charCodeAt(0));
 async function deviceId(s){return [...new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(s.endpoint)))].map(x=>x.toString(16).padStart(2,'0')).join('');}
 async function reg(){registration=registration||await navigator.serviceWorker.register('/notifications-sw.js',{scope:'/'});return navigator.serviceWorker.ready;}
 function busy(b){for(const id of ['push-enable','push-test','push-disable'])$(id).disabled=b;}
 async function status(){
  if(!supported){$('push-status').textContent='Este navegador não oferece notificações. Abra no Chrome do Android.';busy(true);return;}
  try{const data=await api('status');const r=await navigator.serviceWorker.getRegistration('/');const sub=r?await r.pushManager.getSubscription():null;const active=sub&&data.device_ids.includes(await deviceId(sub))&&Notification.permission==='granted';$('push-test').hidden=!active;$('push-disable').hidden=!active;$('push-enable').textContent=active?'Atualizar ativação':'Ativar neste celular';$('push-status').textContent=(active?'Este aparelho está cadastrado. ':'Ative as notificações neste aparelho. ')+(data.failed?'Há '+data.failed+' envio(s) com falha; teste este celular.':data.pending?'Há avisos aguardando envio.':'');}catch(e){$('push-status').textContent=e.message;}
 }
 $('push-enable').addEventListener('click',async()=>{
  busy(true);try{
   if(!supported)throw Error('Abra no Chrome atualizado do Android.');
   const permission=await Notification.requestPermission();if(permission!=='granted')throw Error('Permita notificações nas configurações deste site no Chrome e tente novamente.');
   const data=await api('status'),r=await reg();let sub=await r.pushManager.getSubscription();
   if(sub&&sub.options.applicationServerKey){const expected=decode(data.public_key),current=new Uint8Array(sub.options.applicationServerKey);if(expected.length!==current.length||expected.some((b,i)=>b!==current[i])){await sub.unsubscribe();sub=null;}}
   sub=sub||await r.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:decode(data.public_key)});
   await api('subscribe',{subscription:sub.toJSON()});await status();$('push-status').textContent='Ativado neste aparelho. Toque em “Enviar notificação de teste” para conferir a entrega.';
  }catch(e){$('push-status').textContent=e.message;}finally{busy(false);}
 });
 $('push-test').addEventListener('click',async()=>{busy(true);try{const sub=await(await reg()).pushManager.getSubscription();if(!sub)throw Error('Ative este aparelho primeiro.');await api('test',{id:await deviceId(sub)});$('push-status').textContent='Teste colocado na fila. Confira a notificação no Android; o envio não comprova que ela foi exibida.';}catch(e){$('push-status').textContent=e.message;}finally{busy(false);}});
 $('push-disable').addEventListener('click',async()=>{busy(true);try{const sub=await(await reg()).pushManager.getSubscription();if(sub){await api('unsubscribe',{id:await deviceId(sub)});}await status();$('push-status').textContent='Notificações desativadas neste aparelho.';}catch(e){$('push-status').textContent=e.message;}finally{busy(false);}});
 document.addEventListener('ambern-authenticated',status);
})();
`;
export const notificationsSW=String.raw`
self.addEventListener('install',()=>self.skipWaiting());
self.addEventListener('activate',event=>event.waitUntil(self.clients.claim()));
function db(){return new Promise((resolve,reject)=>{const r=indexedDB.open('ambern-push',1);r.onupgradeneeded=()=>r.result.createObjectStore('receipts');r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);});}
async function receipt(id,write){const d=await db();try{return await new Promise((resolve,reject)=>{const tx=d.transaction('receipts',write?'readwrite':'readonly'),s=tx.objectStore('receipts'),r=write?s.put(Date.now(),id):s.get(id);let result;r.onsuccess=()=>{result=r.result;};if(write){const c=s.openCursor();c.onsuccess=()=>{const cursor=c.result;if(cursor){if(cursor.value<Date.now()-7*86400000)cursor.delete();cursor.continue();}};}tx.oncomplete=()=>resolve(result);tx.onerror=()=>reject(tx.error);});}finally{d.close();}}
self.addEventListener('push',event=>event.waitUntil((async()=>{
 let d;try{d=event.data.json();}catch{d={id:'fallback',title:'Ambern',body:'Há uma atualização na agenda.',url:'/playground'};}
 if(!d||typeof d.id!=='string'||typeof d.title!=='string'||typeof d.body!=='string')return;
 let seen=false;try{seen=!!await receipt(d.id,false);}catch{}if(seen)return;
 const url=new URL(d.url||'/playground',self.location.origin);const safe=url.origin===self.location.origin||url.origin==='https://calendar.google.com';
 await self.registration.showNotification(d.title,{body:d.body,tag:'ambern-'+d.id,renotify:false,icon:'/notification-icon.svg',data:{url:safe?url.href:self.location.origin+'/playground'}});
 try{await receipt(d.id,true);}catch{}
})()));
self.addEventListener('message',event=>{if(event.data?.type!=='ambern-purge'||!Array.isArray(event.data.ids))return;event.waitUntil((async()=>{const ids=event.data.ids;for(const n of await self.registration.getNotifications())if(ids.some(id=>n.tag==='ambern-'+id))n.close();const d=await db();try{await new Promise((resolve,reject)=>{const tx=d.transaction('receipts','readwrite');for(const id of ids)tx.objectStore('receipts').delete(id);tx.oncomplete=resolve;tx.onerror=()=>reject(tx.error);});}finally{d.close();}})());});
self.addEventListener('notificationclick',event=>{event.notification.close();event.waitUntil(self.clients.openWindow(event.notification.data.url));});
`;
export const notificationIcon='<svg xmlns="http://www.w3.org/2000/svg" width="192" height="192" viewBox="0 0 192 192"><rect width="192" height="192" rx="40" fill="#d65730"/><text x="96" y="136" text-anchor="middle" font-family="sans-serif" font-size="150" fill="white">a</text></svg>';


import {orderInboxMessages} from './inbox-order.ts';
export const inboxCSS=`.attachment-tools{display:flex;gap:7px;margin:9px 0;flex-wrap:wrap}.attachment-tools button{border:1px solid var(--line);border-radius:8px;background:white;padding:8px 12px;font:inherit;font-size:11px}.attachment-tools button[aria-pressed=true]{color:#a62c23;border-color:#a62c23}.attachment-tools small{align-self:center;color:var(--muted)}.bubble audio{display:block;max-width:100%;height:38px;margin-top:8px}.bubble .attachment-link{display:block;font-size:12px;margin:6px 0}.group-state,.send-state{font-size:11px;color:var(--muted);padding:8px 0}.send-retry{display:flex;align-items:center;gap:8px;padding:8px 0;color:#a62c23}.send-retry span{overflow-wrap:anywhere;flex:1}.send-retry button{font:inherit;white-space:nowrap;border:1px solid var(--line);border-radius:7px;background:white;padding:7px}`;
export const inboxUIJS=String.raw`
const orderInboxMessages=${orderInboxMessages.toString()};
let inboxPoll,recorder,recordStream,recordTimer,recordingAttachment,recordStarting=false,recordGeneration=0,inboxStateLabel='',lastMessageClock=0,messageSequence=0;const sendAttempts=new Map();
const attachmentHint='Textos, áudios, imagens ou PDF · até 6 MB';
function newInboxID(){
 const now=Math.max(Date.now(),lastMessageClock);messageSequence=now===lastMessageClock?messageSequence+1:0;lastMessageClock=now;if(messageSequence>4095){lastMessageClock++;messageSequence=0;}
 const clock=lastMessageClock.toString(16).padStart(12,'0'),random=crypto.randomUUID();return clock.slice(0,8)+'-'+clock.slice(8)+'-7'+messageSequence.toString(16).padStart(3,'0')+'-'+random.slice(19);
}
function resetInboxComposer(){
 recordGeneration++;clearTimeout(recordTimer);if(recorder?.state==='recording')recorder.stop();if(recordStream)recordStream.getTracks().forEach(t=>t.stop());recorder=null;recordStream=null;recordStarting=false;recordingAttachment=null;$('attachment').value='';$('attachment-name').textContent=attachmentHint;$('record-button').setAttribute('aria-pressed','false');$('record-button').textContent='Gravar áudio';$('record-button').disabled=false;clearTimeout(inboxPoll);renderSendState();
}
function renderSendState(){
 const box=$('inbox-send-status');box.replaceChildren();
 const attempts=[...sendAttempts.values()].filter(a=>a.conversation===conversationId&&a.agency===(globalThis.ambernAgencyID||'primary'));
 const pending=attempts.filter(a=>a.state==='sending').length;if(pending){const note=document.createElement('p');note.className='send-state';note.textContent='Enviando '+pending+' mensagem(ns). Você pode continuar escrevendo.';box.append(note);}
 for(const a of attempts.filter(a=>a.state==='failed')){const row=document.createElement('div');row.className='send-retry';const text=document.createElement('span');text.textContent='Envio não confirmado: '+(a.message||a.file?.name||'Áudio').slice(0,100);const retry=document.createElement('button');retry.type='button';retry.textContent='Tentar novamente';retry.disabled=paused||busy||requestPending>=6;retry.addEventListener('click',()=>sendInbox(a.message,a.file,a));row.append(text,retry);box.append(row);}
}
function originalMessage(row){
 const time=new Date(row.created_at).toLocaleTimeString('pt-BR',{hour:'2-digit',minute:'2-digit'});
 bubble('user',row.text||({audio:'Áudio enviado',image:'Imagem enviada',document:'Documento enviado'}[row.attachment?.kind]||'Mensagem'),'VOCÊ · '+time);
 const box=messages.lastElementChild.querySelector('.bubble');
 if(row.attachment){const a=document.createElement('a');a.className='attachment-link';a.textContent=row.attachment.name+' · '+Math.ceil(row.attachment.size/1024)+' KB';a.href='/api/playground/attachments/'+row.id+'?conversation_id='+conversationId;a.target='_blank';a.rel='noopener';box.append(a);
  if(row.attachment.kind==='audio'){const audio=document.createElement('audio');audio.controls=true;audio.preload='none';audio.src=a.href;box.append(audio);}
 }
 if(row.transcript){const t=document.createElement('p');t.textContent='Transcrição: '+row.transcript;box.append(t);}
 if(row.classification){const t=document.createElement('small');t.textContent='Encaminhado à equipe · '+({receipt:'comprovante para conferência',medical:'documento de saúde',administrative:'documento administrativo',unknown:'anexo a identificar'}[row.classification]);box.append(t);}
 if(row.attachment&&row.status==='done'&&row.error_code){const t=document.createElement('small');t.textContent='Identificação automática: '+errorText(row.error_code);box.append(t);}
 if(row.status==='failed'&&!row.run_id)bubble('system',errorText(row.error_code),'MENSAGEM NÃO CONCLUÍDA');
}
async function sendInbox(message,file,retry){
 if(paused||busy||requestPending>=6||retry?.state==='sending')return;
 const attempt=retry||{id:newInboxID(),conversation:conversationId,agency:globalThis.ambernAgencyID||'primary',message,file},requestId=attempt.id,selected=attempt.conversation,form=new FormData();attempt.state='sending';sendAttempts.set(requestId,attempt);
 if(!retry){if(textarea.value.trim()===message)textarea.value='';if($('attachment').files[0]===file)$('attachment').value='';if(recordingAttachment===file)recordingAttachment=null;$('attachment-name').textContent=$('attachment').files[0]?.name||recordingAttachment?.name||attachmentHint;}
 form.set('request_id',requestId);form.set('conversation_id',selected);form.set('message',message);if(file)form.set('file',file);
 requestPending++;setBusy(busy);renderSendState();if(selected===conversationId)notice('');
 try{
  const response=await fetch('/api/playground/inbox',{method:'POST',credentials:'same-origin',headers:{'X-Ambern-Agency-ID':attempt.agency},body:form,signal:AbortSignal.timeout(45000)}),d=await response.json();if(!response.ok)throw new Error(errorText(d.error));
  sendAttempts.delete(requestId);if(selected===conversationId){await refresh();if(d.warning)notice(errorText(d.warning));}
 }catch(e){attempt.state='failed';if(selected===conversationId){try{const snapshot=await refresh();if(snapshot.inbox?.some(r=>r.id===requestId))sendAttempts.delete(requestId);}catch{}if(sendAttempts.has(requestId))notice(e.message);}}
 finally{requestPending--;setBusy(busy);renderSendState();if(selected===conversationId&&!paused)textarea.focus();}
}
function scheduleInboxPoll(snapshot){clearTimeout(inboxPoll);if($('app-view').hidden)return;
 const waiting=(snapshot.inbox||[]).filter(r=>r.status==='queued'||r.status==='processing'),pending=(snapshot.runs||[]).some(r=>r.status==='pending'),selected=conversationId,agency=globalThis.ambernAgencyID||'primary';
 inboxStateLabel=waiting.length||pending?(pending||waiting.some(r=>r.status==='processing')?'Analisando mensagens…':'Agrupando mensagens · pausa de 5 s'):'';if(!busy&&!paused)$('state-label').textContent=inboxStateLabel||'Pronto para conversar';
 const current=()=>!$('app-view').hidden&&selected===conversationId&&agency===(globalThis.ambernAgencyID||'primary');
 const poll=async()=>{if(!current())return;if(document.hidden){inboxPoll=setTimeout(poll,5000);return;}try{await refresh();}catch(e){if(current()){notice(e.message);inboxPoll=setTimeout(poll,5000);}}};
 inboxPoll=setTimeout(poll,waiting.length||pending?1500:5000);
}
$('attach-button').addEventListener('click',()=>$('attachment').click());
$('attachment').addEventListener('change',()=>{const f=$('attachment').files[0];if(f&&f.size>6*1024*1024){$('attachment').value='';notice('O anexo deve ter até 6 MB.');return;}$('attachment-name').textContent=f?f.name:'Textos, áudios, imagens ou PDF · até 6 MB';});
$('record-button').addEventListener('click',async()=>{
 if(recorder?.state==='recording'){recorder.stop();return;}if(paused||busy||recordStarting||requestPending>=6)return;
 if(!navigator.mediaDevices?.getUserMedia||!globalThis.MediaRecorder){notice('Este navegador não permite gravar áudio. Use Anexar para enviar um arquivo.');return;}
 const generation=++recordGeneration,recordingConversation=conversationId;recordStarting=true;$('record-button').disabled=true;
 try{const stream=await navigator.mediaDevices.getUserMedia({audio:true});if(generation!==recordGeneration||recordingConversation!==conversationId||$('app-view').hidden||paused){stream.getTracks().forEach(t=>t.stop());return;}
  recordStream=stream;const mime=['audio/webm;codecs=opus','audio/mp4'].find(t=>MediaRecorder.isTypeSupported(t)),current=new MediaRecorder(stream,mime?{mimeType:mime}:{}),chunks=[];recorder=current;
  current.addEventListener('dataavailable',e=>{if(e.data.size)chunks.push(e.data);});
  current.addEventListener('stop',async()=>{stream.getTracks().forEach(t=>t.stop());if(generation!==recordGeneration)return;clearTimeout(recordTimer);recorder=null;recordStream=null;$('record-button').setAttribute('aria-pressed','false');$('record-button').textContent='Gravar áudio';if(recordingConversation!==conversationId||$('app-view').hidden||paused)return;const blob=new Blob(chunks,{type:current.mimeType});if(blob.size>6*1024*1024){notice('O áudio ultrapassou 6 MB. Grave uma mensagem mais curta.');return;}recordingAttachment=new File([blob],blob.type.startsWith('audio/mp4')?'audio.m4a':'audio.webm',{type:blob.type});$('attachment-name').textContent='Áudio gravado';await sendInbox(textarea.value.trim(),recordingAttachment);});
  current.start();$('record-button').setAttribute('aria-pressed','true');$('record-button').textContent='Parar e enviar';recordTimer=setTimeout(()=>{if(current.state==='recording')current.stop();},90000);
 }catch{if(generation===recordGeneration){if(recordStream)recordStream.getTracks().forEach(t=>t.stop());recordStream=null;recorder=null;notice('Não foi possível acessar o microfone. Autorize o acesso no navegador ou use Anexar.');}}
 finally{if(generation===recordGeneration){recordStarting=false;$('record-button').disabled=paused||busy;}}
});
window.addEventListener('pagehide',resetInboxComposer);
`;

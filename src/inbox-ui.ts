export const inboxCSS=`.attachment-tools{display:flex;gap:7px;margin:9px 0}.attachment-tools button{border:1px solid var(--line);border-radius:8px;background:white;padding:8px 12px;font:inherit;font-size:11px}.attachment-tools button[aria-pressed=true]{color:#a62c23;border-color:#a62c23}.attachment-tools small{align-self:center;color:var(--muted)}.bubble audio{display:block;max-width:100%;height:38px;margin-top:8px}.bubble .attachment-link{display:block;font-size:12px;margin:6px 0}.group-state{font-size:11px;color:var(--muted);padding:8px 0}`;
export const inboxUIJS=String.raw`
let inboxPoll,recorder,recordStream,recordTimer,recordingAttachment;const sendAttempts=new Map();
function originalMessage(row){
 const time=new Date(row.created_at).toLocaleTimeString('pt-BR',{hour:'2-digit',minute:'2-digit'});
 bubble('user',row.text||({audio:'Áudio enviado',image:'Imagem enviada',document:'Documento enviado'}[row.attachment?.kind]||'Mensagem'),'VOCÊ · '+time);
 const box=messages.lastElementChild.querySelector('.bubble');
 if(row.attachment){const a=document.createElement('a');a.className='attachment-link';a.textContent=row.attachment.name+' · '+Math.ceil(row.attachment.size/1024)+' KB';a.href='/api/playground/attachments/'+row.id+'?conversation_id='+conversationId;a.target='_blank';a.rel='noopener';box.append(a);
  if(row.attachment.kind==='audio'){const audio=document.createElement('audio');audio.controls=true;audio.preload='none';audio.src=a.href;box.append(audio);}
 }
 if(row.transcript){const t=document.createElement('p');t.textContent='Transcrição: '+row.transcript;box.append(t);}
 if(row.classification){const t=document.createElement('small');t.textContent='Encaminhado à equipe · '+({receipt:'comprovante para conferência',medical:'documento de saúde',administrative:'documento administrativo',unknown:'anexo a identificar'}[row.classification]);box.append(t);}
 if(row.status==='failed'&&!row.run_id)bubble('system',errorText(row.error_code),'MENSAGEM NÃO CONCLUÍDA');
}
async function sendInbox(message,file){
 const attemptKey=JSON.stringify([conversationId,message,file?.name,file?.size,file?.lastModified]),requestId=sendAttempts.get(attemptKey)||crypto.randomUUID(),selected=conversationId,form=new FormData();sendAttempts.set(attemptKey,requestId);if(textarea.value.trim()===message)textarea.value='';form.set('request_id',requestId);form.set('conversation_id',selected);form.set('message',message);if(file)form.set('file',file);
 requestPending=true;$('send').disabled=true;notice('');
 try{
  const response=await fetch('/api/playground/inbox',{method:'POST',credentials:'same-origin',headers:{'X-Ambern-Agency-ID':globalThis.ambernAgencyID||'primary'},body:form,signal:AbortSignal.timeout(45000)}),d=await response.json();if(!response.ok)throw new Error(errorText(d.error));
  sendAttempts.delete(attemptKey);if(selected===conversationId){if($('attachment').files[0]===file)$('attachment').value='';if(recordingAttachment===file)recordingAttachment=null;if(!$('attachment').files.length)$('attachment-name').textContent='Textos, áudios, imagens ou PDF · até 6 MB';await refresh();if(d.warning)notice(errorText(d.warning));}
 }catch(e){if(selected===conversationId){try{const snapshot=await refresh();if(snapshot.inbox?.some(r=>r.id===requestId)){sendAttempts.delete(attemptKey);if(recordingAttachment===file)recordingAttachment=null;}else if(!textarea.value)textarea.value=message;}catch{if(!textarea.value)textarea.value=message;}}notice(e.message);}finally{requestPending=false;setBusy(false);if(!paused)textarea.focus();}
}
function scheduleInboxPoll(snapshot){clearTimeout(inboxPoll);if($('app-view').hidden)return;
 const waiting=(snapshot.inbox||[]).filter(r=>r.status==='queued'||r.status==='processing');
 if(waiting.length)$('state-label').textContent=waiting.some(r=>r.status==='processing')?'Analisando mensagens…':'Agrupando mensagens · pausa de 5 s';
 inboxPoll=setTimeout(async()=>{if($('app-view').hidden||document.hidden){scheduleInboxPoll({});return;}try{await refresh();}catch(e){notice(e.message);inboxPoll=setTimeout(()=>refresh().catch(()=>{}),5000);}},waiting.length?1500:5000);
}
$('attach-button').addEventListener('click',()=>$('attachment').click());
$('attachment').addEventListener('change',()=>{const f=$('attachment').files[0];if(f&&f.size>6*1024*1024){$('attachment').value='';notice('O anexo deve ter até 6 MB.');return;}$('attachment-name').textContent=f?f.name:'Textos, áudios, imagens ou PDF · até 6 MB';});
$('record-button').addEventListener('click',async()=>{
 if(recorder?.state==='recording'){recorder.stop();return;}if(paused||requestPending)return;
 if(!navigator.mediaDevices?.getUserMedia||!globalThis.MediaRecorder){notice('Este navegador não permite gravar áudio. Use Anexar para enviar um arquivo.');return;}
 try{recordStream=await navigator.mediaDevices.getUserMedia({audio:true});const mime=['audio/webm;codecs=opus','audio/mp4'].find(t=>MediaRecorder.isTypeSupported(t));const recordingConversation=conversationId;recorder=new MediaRecorder(recordStream,mime?{mimeType:mime}:{});const chunks=[];
  recorder.addEventListener('dataavailable',e=>{if(e.data.size)chunks.push(e.data);});
  recorder.addEventListener('stop',async()=>{clearTimeout(recordTimer);recordStream.getTracks().forEach(t=>t.stop());$('record-button').setAttribute('aria-pressed','false');$('record-button').textContent='Gravar áudio';if(recordingConversation!==conversationId||$('app-view').hidden)return;const blob=new Blob(chunks,{type:recorder.mimeType});if(blob.size>6*1024*1024){notice('O áudio ultrapassou 6 MB. Grave uma mensagem mais curta.');return;}recordingAttachment=new File([blob],blob.type.startsWith('audio/mp4')?'audio.m4a':'audio.webm',{type:blob.type});$('attachment-name').textContent='Áudio gravado';await sendInbox(textarea.value.trim(),recordingAttachment);});
  recorder.start();$('record-button').setAttribute('aria-pressed','true');$('record-button').textContent='Parar e enviar';recordTimer=setTimeout(()=>recorder.stop(),90000);
 }catch{notice('Não foi possível acessar o microfone. Autorize o acesso no navegador ou use Anexar.');}
});
window.addEventListener('pagehide',()=>{clearTimeout(inboxPoll);clearTimeout(recordTimer);if(recordStream)recordStream.getTracks().forEach(t=>t.stop());});
`;

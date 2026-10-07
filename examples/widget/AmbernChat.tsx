'use client';
import {useEffect} from 'react';

declare global {
 interface Window {AmbernChat?:{open():void;close():void;destroy():void}}
}
/** Mount once in the site's shared layout. The public ID comes from Ambern → Integrations. */
export default function AmbernChat({widgetId,color='#6654c0',position='right',nonce}:{widgetId:string;color?:string;position?:'left'|'right';nonce?:string}){
 useEffect(()=>{
  if(document.getElementById('ambern-widget-script'))return;
  const script=document.createElement('script');script.id='ambern-widget-script';script.src='https://ambern-agent.eduardonunesdrops.workers.dev/widget/embed.js';script.async=true;script.dataset.widget=widgetId;script.dataset.color=color;script.dataset.position=position;if(nonce)script.nonce=nonce;
  document.body.append(script);
  return ()=>{script.dataset.widget='';script.remove();window.AmbernChat?.destroy();};
 },[widgetId,color,position,nonce]);
 return null;
}

import {readFile,writeFile,mkdir} from 'node:fs/promises';
const base='https://ambern-agent.eduardonunesdrops.workers.dev';
await mkdir('public/widget',{recursive:true});
const source=await readFile('docs/WIDGET_INTEGRATION.md','utf8'),react=await readFile('examples/widget/AmbernChat.tsx','utf8');
const guide=source.replaceAll('../examples/widget/AmbernChat.tsx',base+'/widget/react.txt').replaceAll('INBOX_MEDIA_CLIENTS.md','https://github.com/eduardondrops/ambern-agent/blob/main/docs/INBOX_MEDIA_CLIENTS.md');
const escape=s=>s.replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const inline=s=>escape(s).replace(/\[([^\]]+)\]\((https:\/\/[^)]+)\)/g,'<a href="$2" target="_blank" rel="noopener noreferrer">$1</a>').replace(/`([^`]+)`/g,'<code>$1</code>').replace(/\*\*([^*]+)\*\*/g,'<strong>$1</strong>');
let code=false,table=false,list='',out=[];
const closeList=()=>{if(list){out.push('</'+list+'>');list='';}};
for(const line of guide.split('\n')){
 if(line.startsWith('```')){closeList();if(table){out.push('</pre>');table=false;}out.push(code?'</code></pre>':'<pre class="code"><code>');code=!code;continue;}
 if(code){out.push(escape(line)+'\n');continue;}
 if(line.startsWith('|')){closeList();if(!table){out.push('<pre class="mapping">');table=true;}out.push(escape(line)+'\n');continue;}
 if(table){out.push('</pre>');table=false;}
 if(!line.trim()){closeList();continue;}
 const heading=line.match(/^(#{1,3}) (.*)$/);if(heading){closeList();const tag='h'+heading[1].length;out.push('<'+tag+'>'+inline(heading[2])+'</'+tag+'>');continue;}
 const item=line.match(/^(\d+\. |\- )(.*)$/);if(item){const next=/^\d/.test(item[1])?'ol':'ul';if(list!==next){closeList();out.push('<'+next+'>');list=next;}out.push('<li>'+inline(item[2])+'</li>');continue;}
 closeList();out.push(line.startsWith('> ')?'<blockquote>'+inline(line.slice(2))+'</blockquote>':'<p>'+inline(line)+'</p>');
}
closeList();
const html='<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Ambern · Instalar chat no site</title><style>body{margin:0;background:#faf8fd;color:#302c43;font:15px/1.7 system-ui,sans-serif}main{max-width:890px;margin:auto;padding:50px 24px}nav{color:#6654c0;font-weight:650;letter-spacing:.08em;font-size:12px}h1{font-size:36px;line-height:1.2;letter-spacing:-.04em;margin:28px 0}h2{font-size:23px;margin-top:46px}h3{font-size:18px}a{color:#6654c0}pre{overflow:auto;white-space:pre;padding:20px;border:1px solid #e7e0f0;border-radius:15px;background:white;font-size:12px;line-height:1.7}code{font-family:ui-monospace,monospace;background:#f0ebf7;border-radius:4px;padding:2px 4px}pre code{background:transparent;padding:0}blockquote{margin:16px 0;padding:22px;background:#eeebf6;border-left:3px solid #6654c0;border-radius:10px}li{margin-bottom:10px}.mapping{font-size:11px}footer{margin-top:50px;color:#8d829c;font-size:12px}@media(max-width:500px){main{padding:32px 18px}h1{font-size:29px}}</style></head><body><main><nav>AMBERN / INTEGRAÇÃO PARA SITES</nav>'+out.join('\n')+'<footer>Documentação pública de instalação · v0.20.0</footer></main></body></html>';
await Promise.all([writeFile('public/widget/integration.md',guide),writeFile('public/widget/integration.html',html),writeFile('public/widget/react.txt',react)]);

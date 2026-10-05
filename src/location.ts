import type {ClinicConfig} from './clinic-config.ts';
export function validMapsURL(value:unknown):value is string{
 if(typeof value!=='string'||value.length>1200)return false;
 try{const u=new URL(value);if(u.protocol!=='https:'||u.username||u.password||u.port)return false;return u.hostname==='maps.app.goo.gl'||u.hostname==='maps.google.com'||(['google.com','www.google.com','google.com.br','www.google.com.br','goo.gl'].includes(u.hostname)&&/^\/maps(?:\/|$)/.test(u.pathname))||u.hostname==='maps.apple.com'||(['waze.com','www.waze.com'].includes(u.hostname)&&/^\/ul(?:\/|$)/.test(u.pathname));}catch{return false;}
}
export function locationReply(c:ClinicConfig){return (c.address?'O consultório fica em '+c.address+'. ':'')+(c.location?.maps_url?'Localização do consultório: '+c.location.maps_url:(c.address?'O link exato do mapa ainda precisa ser cadastrado pela equipe.':'O endereço e o link exato do consultório precisam ser confirmados com a equipe.'))+(c.location?.reference?' Referência: '+c.location.reference:'');}

import {test} from 'node:test';
import assert from 'node:assert/strict';
import {validMapsURL,locationReply} from '../src/location.ts';
import {clinicConfig} from '../src/clinic-config.ts';
import {planTurn,speak,type TurnContext} from '../src/conversation.ts';
import {BookingEngine,type Appointment,type BookingCalendar} from '../src/booking.ts';
import {randomUUID} from 'node:crypto';
test('location is an approved exact map URL, never inferred from the address or rewritten by the model',async()=>{
 const c=clinicConfig(undefined,'calendar');c.address='Rua de teste, 123';c.location={maps_url:'https://maps.app.goo.gl/test-location',send_on_confirmation:true,reference:'Sala 2'};
 const roundtrip=clinicConfig(JSON.stringify(c),'calendar');assert.deepEqual(roundtrip.location,c.location);
 const context:TurnContext={history:[],intake:{},request:{},clinic:c};let calls=0;
 const provider={async complete(){calls++;throw Error('must not rewrite location');}};
 for(const text of ['Qual o endereço?','Como chegar?','manda o mapa','Onde fica o consultório?'])assert.equal((await planTurn(text,context,provider)).topic,'location');
 const base=locationReply(c);assert.equal(await speak(base,'info','onde fica?',[],provider,c),base);assert.equal(calls,0);assert.match(base,/Sala 2/);
 assert.doesNotMatch(locationReply(clinicConfig(undefined,'calendar')),/https:/);
 for(const link of ['javascript:alert(1)','https://maps.app.goo.gl.evil.test/x','https://attacker@maps.google.com/x','https://google.com/search?q=x','https://maps.google.com:8443/x'])assert.equal(validMapsURL(link),false);
 assert.throws(()=>clinicConfig(JSON.stringify({...c,location:{...c.location,maps_url:'https://evil.test'}}),'calendar'),/clinic_configuration_invalid/);
});
test('confirmation sends the stored map only after the calendar confirms the reservation',async()=>{
 const data=new Map<string,unknown>(),events=new Map<string,Appointment>(),clinic=clinicConfig(undefined,'calendar');clinic.location={maps_url:'https://maps.app.goo.gl/test-location',send_on_confirmation:true,reference:''};let writes=0;
 const storage={async get<T>(k:string){return structuredClone(data.get(k)) as T|undefined;},async put<T>(k:string,v:T){data.set(k,structuredClone(v));},async delete(k:string){return data.delete(k);},async setAlarm(){}};
 const calendar:BookingCalendar={async ready(){},async occupied(){return [];},async get(id){return events.get(id)??null;},async write(value){writes++;const result={...value,etag:'confirmed'};events.set(result.id,result);return result;}};
 const engine=new BookingEngine(storage,calendar,'scope',()=>Date.parse('2026-10-05T12:00:00-03:00'),{clinic,ownerContact:'lead'}),send=(message:string)=>engine.handle({message,contact:'lead',request_id:randomUUID()},{name:'Eduardo'});
 const proposal=await send('agendar consulta Dermatologia para 2026-10-06 às 14h30');assert.doesNotMatch(proposal!.reply,/maps.app/);assert.equal(writes,0);
 const confirmed=await send('confirmo');assert.equal(writes,1);assert.match(confirmed!.reply,/https:\/\/maps.app.goo.gl\/test-location/);
});

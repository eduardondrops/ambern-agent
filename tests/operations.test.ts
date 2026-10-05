import {test} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {OperationsService,type OperationalEvent} from '../src/operations.ts';
import type {Appointment} from '../src/booking.ts';
import {panelRoute} from '../src/panel.ts';
function fixture(){
 const data=new Map<string,unknown>();let now=Date.parse('2026-10-04T12:00:00-03:00'),deliveries=0,uncertain=false,mirrorFails=false;
 const a:Appointment={id:'event',operation:randomUUID(),name:'Paciente',service:'Avaliação',start:'2026-10-06T16:00:00-03:00',end:'2026-10-06T16:30:00-03:00',etag:'etag',professional:'principal'};
 let actual:Appointment|null=structuredClone(a);const mirrored:OperationalEvent[]=[];
 const storage={async get<T>(k:string){return structuredClone(data.get(k)) as T|undefined;},async put<T>(k:string,v:T){data.set(k,structuredClone(v));},async delete(k:string){return data.delete(k);},async setAlarm(){}};
 const service=new OperationsService(storage,{async verify(){return actual;},async mirror(e){if(mirrorFails)throw Error();mirrored.push(e);},async deliver(){deliveries++;if(uncertain)throw Error();return 'message';}},()=>now);
 const meta={owner:'owner',patient:{id:randomUUID(),name:'Paciente',phone:'5511999990001',insurance:false},contact:'web-'+randomUUID()+'-'+randomUUID(),calendar_id:'calendar'};
 return {service,a,meta,mirrored,deliveries:()=>deliveries,time(t:string){now=Date.parse(t);},change(v:Appointment|null){actual=v;},failDelivery(){uncertain=true;},failMirror(v:boolean){mirrorFails=v;}};
}
test('reminder is scheduled 24h before, mirrors without sending early, and confirms presence separately',async()=>{
 const f=fixture();await f.service.record('create',f.a,f.meta);await f.service.tick();assert.equal(f.deliveries(),0);assert.equal(f.mirrored.length,1);
 assert.equal(await f.service.next(),Date.parse('2026-10-05T16:00:00-03:00'));
 f.time('2026-10-05T16:00:00-03:00');await f.service.tick();await f.service.tick();assert.equal(f.deliveries(),1);
 assert.equal(await f.service.confirmPresence('other'),false);assert.equal(await f.service.confirmPresence(f.meta.contact),true);
 const s=await f.service.snapshot();assert.equal(s.appointments[0]!.presence,'confirmed');assert.equal(s.appointments[0]!.status,'booked');
});
test('move invalidates previous schedule, cancellation removes reminder and duplicate operations do not repeat',async()=>{
 const f=fixture();await f.service.record('create',f.a,f.meta);await f.service.record('create',f.a,f.meta);
 assert.equal((await f.service.snapshot()).mirror_pending,1);
 const moved={...f.a,operation:randomUUID(),start:'2026-10-08T16:00:00-03:00',end:'2026-10-08T16:30:00-03:00'};
 await f.service.record('move',moved,f.meta,f.a);f.change(moved);f.time('2026-10-05T16:00:00-03:00');await f.service.tick();assert.equal(f.deliveries(),0);
 await f.service.record('cancel',{...moved,operation:randomUUID()},f.meta,moved);f.time('2026-10-07T16:00:00-03:00');await f.service.tick();assert.equal(f.deliveries(),0);assert.equal((await f.service.snapshot()).appointments[0]!.reminder_status,'cancelled');
});
test('ambiguous delivery is never retried and external calendar changes suppress old reminders',async()=>{
 const f=fixture();await f.service.record('create',f.a,f.meta);f.failDelivery();f.time('2026-10-05T16:00:00-03:00');await f.service.tick();await f.service.tick();assert.equal(f.deliveries(),1);assert.equal((await f.service.snapshot()).appointments[0]!.reminder_status,'uncertain');
 const g=fixture();await g.service.record('create',g.a,g.meta);g.change({...g.a,start:'2026-10-08T16:00:00-03:00'});g.time('2026-10-05T16:00:00-03:00');await g.service.tick();assert.equal(g.deliveries(),0);assert.equal((await g.service.snapshot()).appointments[0]!.status,'external_change');
});
test('database mirror failures retain durable outbox and simulation never targets a typed phone',async()=>{
 const f=fixture();await f.service.record('create',f.a,f.meta);f.failMirror(true);await f.service.tick();assert.equal((await f.service.snapshot()).mirror_pending,1);f.failMirror(false);f.time('2026-10-04T12:02:00-03:00');await f.service.tick();assert.equal((await f.service.snapshot()).mirror_pending,0);
 await f.service.simulate(f.a.id);assert.equal(f.deliveries(),1);assert.equal((await f.service.snapshot()).appointments[0]!.reminder_status,'simulated');
});
test('operator surface requires a signed session before querying private data',async()=>{
 let calls=0;const r=await panelRoute(new Request('https://clinic.test/api/panel/overview'),{AGENT_TEST_TOKEN:'x'.repeat(32)},async()=>{calls++;throw Error();});assert.equal(r.status,401);assert.equal(calls,0);
});

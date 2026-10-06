import {test} from 'node:test';
import assert from 'node:assert/strict';
import {providerStatus} from '../src/provider-status.ts';
test('OpenRouter separates account balance, key quota and free request quota without a completion or leaking key labels',async()=>{
 const calls:string[]=[];const result=await providerStatus({OPENROUTER_API_KEY:'private-key',OPENROUTER_MODEL:'openrouter/free',PLAYGROUND_LLM_MODEL:'configured/free'},async(input,options)=>{
  const u=String(input);calls.push(u);assert.equal(new Headers(options?.headers).get('Authorization'),'Bearer private-key');
  return Response.json({data:u.endsWith('/key')?{limit:null,limit_remaining:null,usage_daily:0,usage_monthly:0.03,is_free_tier:true,label:'private-key',free_model_daily_requests:{used:4,limit:50,remaining:46}}:{total_credits:10,total_usage:2.4}});
 });
 assert.equal(calls.length,2);assert.equal(result.status,'authenticated');assert.equal((result as any).account_balance_usd,7.6);assert.equal((result as any).key_limit_usd,null);assert.equal((result as any).free_requests.remaining,46);assert.equal(result.configured_model,'configured/free');assert.doesNotMatch(JSON.stringify(result),/private-key|label/);
});
test('credits unavailable is not a zero balance and authentication/rate failures never print upstream text',async()=>{
 const env={OPENROUTER_API_KEY:'private-key'};
 const r=await providerStatus(env,async input=>String(input).endsWith('/key')?Response.json({data:{limit:5,limit_remaining:0,is_free_tier:false}}):Response.json({error:'private-body'},{status:403}));
 assert.equal((r as any).account_balance_usd,null);assert.equal((r as any).key_remaining_usd,0);assert.equal((r as any).free_requests,null);
 for(const code of [401,429,500]){const status=await providerStatus(env,async()=>Response.json({error:'private-body'},{status:code}));assert.notEqual(status.status,'authenticated');assert.doesNotMatch(JSON.stringify(status),/private-body|private-key/);}
 let calls=0;assert.equal((await providerStatus({},async()=>{calls++;throw Error();})).status,'missing_key');assert.equal(calls,0);
});

test('negative account balance is warned even with positive key margin and unused free quota',async()=>{
 let calls=0;
 const r=await providerStatus({OPENROUTER_API_KEY:'private-key',OPENROUTER_MODEL:'openrouter/free'},async input=>{
  calls++;return Response.json({data:String(input).endsWith('/key')?{limit:0.1,limit_remaining:0.1,free_model_daily_requests:{used:0,limit:50,remaining:50}}:{total_credits:0,total_usage:0.200563}});
 });
 assert.equal(calls,2);assert.equal(r.status,'authenticated');
 assert.equal((r as any).account_balance_usd,-0.200563);assert.equal((r as any).key_remaining_usd,0.1);assert.equal((r as any).credit_state,'negative_balance');
 assert.match(r.message,/Saldo da conta negativo/);assert.match(r.message,/modelos gratuitos/);assert.doesNotMatch(JSON.stringify(r),/private-key/);
});
test('zero balance alone does not diagnose a negative balance or block free models',async()=>{
 const r=await providerStatus({OPENROUTER_API_KEY:'private-key'},async input=>Response.json({data:String(input).endsWith('/key')?{limit:null,limit_remaining:null}:{total_credits:0,total_usage:0}}));
 assert.equal((r as any).credit_state,'not_confirmed');assert.doesNotMatch(r.message,/negativo/);
});

test('the status exposes the free recovery chain without sending an inference or sharing credentials',async()=>{
 let calls=0;
 const status=await providerStatus({LLM_PROVIDER:'openrouter',PLAYGROUND_LLM_MODEL:'primary:free',OPENROUTER_API_KEY:'private-key'},async input=>{calls++;assert.doesNotMatch(String(input),/completions/);return Response.json({data:{limit:null}});});
 assert.deepEqual(status.recovery_models,['google/gemma-4-31b-it:free','google/gemma-4-26b-a4b-it:free']);assert.equal(status.recovery_timeout_ms,30000);assert.equal(calls,2);assert.doesNotMatch(JSON.stringify(status),/private-key/);
 const paid=await providerStatus({LLM_PROVIDER:'openrouter',PLAYGROUND_LLM_MODEL:'paid/model'});assert.deepEqual(paid.recovery_models,[]);
});

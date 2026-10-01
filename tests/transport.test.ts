import test from 'node:test';
import assert from 'node:assert/strict';
import {SupabaseRepository} from '../src/repository.ts';
import {ChatProvider} from '../src/provider.ts';

test('default transports preserve the global fetch receiver required by Workers', async () => {
  const original=globalThis.fetch;
  let calls=0;
  globalThis.fetch=async function(this:unknown) {
    assert.equal(this,globalThis);
    calls++;
    return Response.json({choices:[{message:{content:'ok'}}]});
  };
  try {
    await new SupabaseRepository({url:'https://database.test',key:'test',organization:'test',agent:'test'}).rpc('test',{});
    assert.equal((await new ChatProvider({provider:'openrouter',key:'test',model:'test'}).complete([])).text,'ok');
    assert.equal(calls,2);
  } finally {globalThis.fetch=original;}
});

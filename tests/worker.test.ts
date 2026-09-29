import {test} from 'node:test';
import assert from 'node:assert/strict';
import worker from '../src/worker.ts';

test('Worker health does not require secrets', async () => {
  const response = await worker.fetch(new Request('https://example.com/health'), {});
  assert.equal(response.status, 200);
  assert.equal((await response.json()).runtime, 'cloudflare-workers');
});
test('Worker test endpoint is disabled by default', async () => {
  const response = await worker.fetch(new Request('https://example.com/api/agent/test', {method:'POST'}), {});
  assert.equal(response.status, 404);
});
test('Worker reports missing config without exposing secrets', async () => {
  const response = await worker.fetch(new Request('https://example.com/api/agent/test', {method:'POST'}), {ENABLE_AGENT_TEST_ENDPOINT:'true'});
  assert.equal(response.status, 503);
  assert.deepEqual(await response.json(), {error:'service_not_configured'});
});
test('Worker configured endpoint still enforces authentication', async () => {
  const env = {ENABLE_AGENT_TEST_ENDPOINT:'true', LLM_PROVIDER:'openrouter', OPENROUTER_MODEL:'test', OPENROUTER_API_KEY:'fake', SUPABASE_URL:'https://example.com', SUPABASE_SECRET_KEY:'fake', ORGANIZATION_ID:'org', AGENT_ID:'agent', AGENT_TEST_TOKEN:'x'.repeat(32)};
  const response = await worker.fetch(new Request('https://example.com/api/agent/test', {method:'POST'}), env);
  assert.equal(response.status, 401);
});

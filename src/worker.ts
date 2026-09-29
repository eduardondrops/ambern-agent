import {createHandler} from './http.ts';
import {SupabaseRepository} from './repository.ts';
import {ChatProvider} from './provider.ts';

export type Env = Record<string, string | undefined>;
type Handler = (request: Request) => Promise<Response>;
const handlers = new WeakMap<Env, Handler>();

export function configuredHandler(env: Env): Handler {
  const required = (name: string) => {
    const value = env[name];
    if (!value) throw new Error('Missing configuration');
    return value;
  };
  const provider = required('LLM_PROVIDER');
  if (provider !== 'openrouter' && provider !== 'openai') throw new Error('Invalid provider');
  return createHandler(
    new SupabaseRepository({
      url: required('SUPABASE_URL'),
      key: env.SUPABASE_SECRET_KEY || required('SUPABASE_SERVICE_ROLE_KEY'),
      organization: required('ORGANIZATION_ID'),
      agent: required('AGENT_ID'),
    }),
    new ChatProvider({
      provider,
      key: required(provider === 'openrouter' ? 'OPENROUTER_API_KEY' : 'OPENAI_API_KEY'),
      model: required(provider === 'openrouter' ? 'OPENROUTER_MODEL' : 'OPENAI_MODEL'),
    }),
    required('AGENT_TEST_TOKEN'),
  );
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const path = new URL(request.url).pathname;
    if (path === '/health' && request.method === 'GET') {
      return Response.json({status: 'ok', service: 'ambern-agent', runtime: 'cloudflare-workers'}, {headers: {'Cache-Control': 'no-store'}});
    }
    if (path !== '/api/agent/test') return Response.json({error: 'not_found'}, {status: 404});
    // The development endpoint is opt-in on a publicly reachable Worker.
    if (env.ENABLE_AGENT_TEST_ENDPOINT !== 'true') return Response.json({error: 'not_found'}, {status: 404});
    let handler = handlers.get(env);
    if (!handler) {
      try {handler = configuredHandler(env); handlers.set(env, handler);}
      catch {return Response.json({error: 'service_not_configured'}, {status: 503});}
    }
    return handler(request);
  },
};

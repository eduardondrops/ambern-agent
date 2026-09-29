# Ambern Agent

Fundação TypeScript para recepcionistas multi-tenant. Primeiro tenant: Clínica Aurora fictícia.

## Estado atual

Implementados: API local protegida, gateway OpenRouter/OpenAI, classificação de intenção com saída validada, respostas administrativas derivadas de dados cadastrados, pausa para humano, Supabase com RLS, RPCs transacionais, deduplicação e exclusão mútua por conversa.

O milestone M1 foi validado via HTTP → Supabase → OpenRouter em 29/09/2026: resposta persistida, replay sem duplicação e conflito de request_id verificados. Não há webhook WhatsApp, Google Calendar, painel ou deploy público nesta entrega.

## Executar

Requer Node.js 24 e npm.

1. `npm ci`
2. Copiar `.env.example` para `.env`.
3. Preencher chave OpenRouter, chave de backend Supabase, IDs do tenant/agente e `AGENT_TEST_TOKEN` aleatório (mínimo 32 caracteres).
4. `npm run check`
5. `npm start`

O servidor escuta exclusivamente em `127.0.0.1:3000`. O endpoint é administrativo, vinculado ao tenant/agente do ambiente; não aceita IDs arbitrários no corpo. Não o exponha publicamente nesta etapa.

```bash
curl http://127.0.0.1:3000/health
curl http://127.0.0.1:3000/api/agent/test \
  -H 'Authorization: Bearer SEU_TOKEN_LOCAL' \
  -H 'Content-Type: application/json' \
  -d '{"request_id":"0bb08f9e-63cd-4622-b37b-22b9b36bf039","contact":"demo-eduardo","message":"Vocês têm dermatologista?"}'
```

Use um UUID novo por mensagem. Repetir o mesmo UUID e conteúdo devolve a resposta armazenada. Reutilizar o UUID com conteúdo diferente retorna conflito. Uma execução falha não é repetida automaticamente; envie novo UUID após resolver a causa.

## Banco

Projeto existente: `idndhjhqfnwdavqzpxjx` (Ambern Agent). Migration `20260929022406_agent_foundation.sql` já aplicada e seed instalado. Não reaplicar manualmente nesse projeto.

Em outro banco Supabase, aplique migrations e depois `supabase/seed.sql`. Consulte os IDs:

```sql
select a.id as agent_id, a.organization_id, a.name
from public.agents a join public.organizations o on o.id=a.organization_id
where o.slug='clinica-aurora-demo';
```

Seed é idempotente e não altera configuração existente. Usuários autenticados têm leitura somente dos tenants de que são membros. Mutações e RPCs são exclusivas do backend service role. Chaves privilegiadas não vão para cliente web. FKs compostas impedem associação de entidades de tenants diferentes.

`supabase/tests/isolation.sql` executa verificações dentro de uma transação com rollback. Rodar pelo SQL Editor/MCP em ambiente autorizado. O arquivo não é uma suíte pgTAP.

## Limites conhecidos

- O classificador gratuito pode retornar formato inválido ou rate limit; resposta inválida é rejeitada e registrada, sem conteúdo inventado ao usuário.
- Respostas controladas são intencionais nesta fase. Conversação livre, memória estruturada avançada e ferramentas de agenda pertencem aos próximos marcos.
- Reconhecimento local de urgência é um conjunto inicial de palavras, não triagem clínica validada. Nenhuma operação clínica real está habilitada.
- Histórico limita-se a 12 mensagens de execuções concluídas. Resumo e extração de campos ainda não existem.
- Handoff pausa a conversa no banco; não notifica atendente externamente nem oferece painel ainda.
- Concorrência retorna HTTP 409: não há fila ainda. Lease de execução vence após 2 minutos e é recuperado na próxima mensagem.
- Rate limit é local ao processo e compartilhado por token: 30 chamadas/minuto.
- Sem retries automáticos do LLM. Provider OpenAI implementado, mas não testado com conta real.
- Health indica processo vivo, não disponibilidade das integrações.

Consulte `STATUS.md`, `PIPELINE.md`, `ROADMAP.md` e `DECISIONS.md`.

## Cloudflare Workers

O entrypoint é `src/worker.ts`, configurado em `wrangler.jsonc`. `src/server.ts` permanece exclusivo do desenvolvimento Node local.

Configuração em Workers Builds:

- Repositório: eduardondrops/ambern-agent; branch: main; diretório raiz: `/`.
- Build command: `npm run check`.
- Deploy command: `npm run deploy` (ou `npx wrangler deploy`).
- Node: 24 (`NODE_VERSION=24` no ambiente de build, se necessário).

Validação local: `npm run cf:check` empacota sem publicar. Em produção, `/health` funciona sem secrets. O endpoint `/api/agent/test` fica desativado por padrão. Para habilitá-lo, configurar `ENABLE_AGENT_TEST_ENDPOINT=true` e cadastrar como secrets de runtime `SUPABASE_SECRET_KEY` (ou `SUPABASE_SERVICE_ROLE_KEY`), `OPENROUTER_API_KEY` e `AGENT_TEST_TOKEN` (32+ caracteres). Não colocar esses valores em variáveis de build nem no repositório.

O rate limit atual é por isolate, não global. O webhook Evolution ainda não foi implementado; não configurar a Evolution para uma rota inexistente. Deploy do Worker não equivale a WhatsApp funcional.

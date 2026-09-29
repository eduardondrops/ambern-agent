# Status — 29/09/2026

## Implementado

- Fundação TypeScript e API local autenticada.
- Gateway OpenRouter/OpenAI, timeout e falhas sanitizadas.
- Classificação de intenção com schema validado e respostas factuais controladas.
- Handoff com pausa persistida; conversa pausada não responde.
- 7 tabelas Supabase: organizations, memberships, agents, contacts, conversations, agent_runs e messages.
- Migration aplicada, RPCs transacionais, RLS e seed da Clínica Aurora.
- Testes de idempotência, concorrência, autorização e cross-tenant FK no banco real, com rollback.
- Documentação e CI preparada para GitHub.

## Evidências

- 15 testes automatizados locais passaram.
- Lint, typecheck e build passaram.
- Advisors de segurança do Supabase: nenhuma ocorrência.
- E2E real HTTP → Supabase → OpenRouter validado em 29/09/2026, com dados fictícios e autorização do usuário.
- POST retornou HTTP 200; run b995099b-82f0-4620-91c1-14a393649bae concluído.
- Modelo utilizado: dots-studio/dots-3-note-preview:free, roteado por openrouter/free.
- Banco confirmou exatamente 2 mensagens (user e assistant).
- Replay retornou HTTP 200, mesmo run_id e replay=true, sem duplicação.
- Mesmo request_id com conteúdo diferente retornou HTTP 409 request_conflict.
- Chave de backend configurada apenas no ambiente privado; não versionada.

## Marco atual

M1 validado: endpoint administrativo responde usando modelo real e persiste entrada, saída e execução. Isso não significa que todas as fases 0–3 ou o produto completo estejam concluídos.

## Próximo passo

Evoluir estados e tools da clínica demonstrativa (M2), depois integrar Evolution/WhatsApp (M3). O canal real precisará de endpoint HTTPS acessível pela VPS, autenticação do webhook e uma instância de teste isolada.

## Ainda não implementado

Evolution/webhook, agenda, providers/serviços em tabelas próprias, tools de agendamento, extração de campos, resumo de memória, filas, notificações de handoff, Auth/Resend/dashboard e deploy Cloudflare. Fases 0–3 estão parcialmente realizadas; não foram declaradas integralmente concluídas.

## Adaptação Cloudflare — 29/09/2026

- Adicionado entrypoint fetch de Worker, configuração Wrangler e scripts de deploy.
- 19 testes, lint, typecheck e build passaram.
- Endpoint administrativo desativado por padrão no Worker e autenticado quando habilitado.
- Painel Cloudflare bloqueou o navegador do agente na verificação contra bots; log original e resultado remoto do deploy ainda não confirmados.
- Wrangler 4.143.0 dry-run passou: bundle 11.55 KiB (gzip 3.96 KiB), sem autenticação ou publicação remota.

## Correção de transporte Cloudflare — 29/09/2026

- Usuário confirmou deploy e health remoto; teste autenticado retornou database_unreachable.
- Reproduzido em workerd: fetch armazenado e chamado como método da classe lança Illegal invocation antes da requisição externa.
- Corrigidos adapters Supabase e LLM para chamar globalThis.fetch com receiver correto.
- 20 testes, lint e typecheck passaram. Teste no runtime workerd confirmou ambos os adapters com HTTP 200 e duas chamadas externas simuladas; não é validação das credenciais remotas.
- Validação ponta a ponta no Worker publicado permanece pendente após novo deploy.

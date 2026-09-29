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
- OpenRouter real: classificação e resposta controlada testadas com sucesso. Persistência simulada nesse smoke.
- Banco real: ciclo begin/finish/replay e isolamento testados via SQL. Não equivale ao E2E HTTP com REST.

## Próximo bloqueio concreto

Configurar SUPABASE_SERVICE_ROLE_KEY (ou chave secreta de backend compatível) no ambiente local. O conector permite SQL mas só oferece obtenção de chaves públicas. Não reduzir RLS nem publicar RPC anônima para contornar isso.

Depois: iniciar servidor com configuração real; chamar POST /api/agent/test; conferir mensagens e run no Supabase; repetir request_id para provar replay; registrar evidência e só então marcar M1 completo.

## Ainda não implementado

Evolution/webhook, agenda, providers/serviços em tabelas próprias, tools de agendamento, extração de campos, resumo de memória, filas, notificações de handoff, Auth/Resend/dashboard e deploy Cloudflare. Fases 0–3 estão parcialmente realizadas; não foram declaradas integralmente concluídas.

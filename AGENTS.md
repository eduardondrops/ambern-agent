# Orientações de implementação

- Ler README, STATUS, ROADMAP e DECISIONS antes de alterar comportamento.
- Stack: TypeScript, Supabase, Evolution e OpenRouter/OpenAI. Cloudflare Workers hospeda a demo atual; não introduzir Vercel ou n8n no core.
- Usar organizações e FKs compostas em todas as novas entidades multi-tenant; testar RLS com roles reais, não apenas postgres.
- Tenant de endpoints de teste vem da configuração confiável, nunca do corpo do pedido.
- Não confirmar agendamento antes da integração retornar sucesso. Não liberar texto arbitrário de LLM nesta fase.
- Não versionar .env ou chaves. Não imprimir conteúdo clínico, tokens ou prompts nos logs.
- Manter lockfile e versões exatas. Executar npm run check antes de entregar.
- Novas migrations via CLI Supabase; sincronizar versão local com o histórico remoto aplicado.
- Não marcar marco completo sem E2E real. Registrar bloqueios e o que foi testado em STATUS.md.

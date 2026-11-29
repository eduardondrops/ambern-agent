# Ambern Agent

**Recepcionista de IA multi-tenant para clínicas.** Atende pacientes pelo WhatsApp e pelo site, tira dúvidas com base no que a clínica cadastrou, agenda e remarca consultas no Google Calendar e passa a conversa para um humano quando a equipe precisa intervir.

> Projeto autoral de [Eduardo Nunes](https://www.linkedin.com/in/eduardo-nunes-ambern/) (AMBERN). Versão atual: 0.20.x. Os dados de demonstração são fictícios ("Clínica Aurora").

## O que ele faz

- **Atendimento em vários canais:** WhatsApp (Evolution API), widget de chat pra sites e playground de testes, todos usando o mesmo agente.
- **Agenda de verdade:** consulta horários livres, agenda, remarca e cancela no Google Calendar (OAuth por clínica), respeitando duração, expediente, profissionais, convênios e prazos de cada clínica.
- **Respostas baseadas nos dados da clínica:** base de conhecimento (RAG) com TXT/Markdown, catálogo de procedimentos com aliases, valores e regras aprovadas. O agente não inventa o que a clínica não cadastrou.
- **Handoff para humano:** a conversa é pausada quando a equipe assume pelo painel e só volta pra IA com "Retomar IA".
- **Multi-tenant:** uma central (`/agencias`) cria clínicas isoladas, cada uma com suas configurações, credenciais de IA e dados próprios.
- **Painel operacional:** caixa de entrada, clientes, consultas, lembretes, notificações, cadastro guiado da clínica em cinco etapas e mapa interativo de atendimentos.
- **Mídia:** transcrição de áudio e anexos privados.

## Engenharia

- **Arquitetura edge:** Cloudflare Workers, com Durable Objects serializando as mensagens por conversa e guardando o registro das clínicas.
- **Banco:** Supabase (Postgres) com RLS por tenant, RPCs transacionais exclusivas do backend, FKs compostas que impedem cruzar dados entre clínicas, além de idempotência e deduplicação de mensagens.
- **Camada de LLM:** OpenRouter ou OpenAI com saída validada por JSON Schema, interpretação local para pedidos simples (economiza chamadas), recuperação entre modelos com orçamento de tempo e diagnóstico de erros (saldo, credencial, modelo, limite).
- **Confiabilidade:** escrita de agenda nunca é repetida às cegas. Se o resultado não puder ser verificado, o atendimento passa para um humano. Detalhes em [docs/RELIABILITY_AUDIT.md](docs/RELIABILITY_AUDIT.md).
- **Qualidade:** TypeScript estrito, ESLint, cerca de 300 testes automatizados (Node test runner), regressões em Workerd/Miniflare e testes SQL de isolamento com rollback.

## Stack

TypeScript · Node.js 24 · Cloudflare Workers e Durable Objects · Supabase (Postgres, RLS, RPC) · OpenRouter/OpenAI · Evolution API (WhatsApp) · Google Calendar API · Wrangler · ESLint

## Rodar localmente

```bash
npm ci
cp .env.example .env   # preencha com suas próprias chaves
npm run check          # lint + typecheck + testes
npm start              # http://127.0.0.1:3000
```

Deploy: `npm run cf:check` (dry-run) e `npm run deploy`. Os segredos ficam só como secrets de runtime do Worker, nunca no repositório.

## Documentação

- [Documentação técnica completa](docs/TECHNICAL.md): estado atual, execução, banco, limites conhecidos, Workers e webhook
- [Central de clínicas](docs/AGENCIES.md) · [Agenda](docs/BOOKING.md) · [Google Calendar](docs/GOOGLE_CALENDAR.md) · [Widget para sites](docs/WIDGET_INTEGRATION.md)
- [Base de conhecimento](docs/KNOWLEDGE_BASE.md) · [Handoff no WhatsApp](docs/WHATSAPP_HANDOFF.md) · [Operação do painel](docs/OPERATIONS.md)
- [STATUS.md](STATUS.md) · [ROADMAP.md](ROADMAP.md) · [DECISIONS.md](DECISIONS.md) · [CHANGELOG.md](CHANGELOG.md)

# Ambern Agent — Roadmap do Produto

Versão 1.0 · 29 de setembro de 2026  
Repositório previsto: eduardondrops/ambern-agent  
Projeto Supabase: Ambern Agent (organização Jean Aparecido; ref idndhjhqfnwdavqzpxjx)  
Primeira vertical: clínica fictícia · Idioma inicial: português do Brasil

## 1. Visão

Ambern Agent será o motor multi-tenant de atendimento conversacional da Ambern. A clínica fictícia é o primeiro caso de validação; a arquitetura deve permitir atender oficinas, empresas de serviços, imobiliárias, salões e outras verticais sem duplicar a aplicação.

O primeiro marco: enviar uma mensagem de teste, receber uma resposta do Agent Engine usando OpenRouter e persistir entrada, saída e execução no Supabase. Em seguida, conectar a Evolution API para operar pelo WhatsApp. Depois entram Google Calendar, painel operacional e implantação em Cloudflare.

## 2. Princípios de arquitetura

- Multi-tenant desde o primeiro schema. Todas as entidades de cliente pertencem a uma organização e têm isolamento validado.
- Regras, autorização e ações de negócio ficam no backend. O modelo pode propor uma tool; o servidor valida e executa.
- A IA nunca inventa profissionais, preços, disponibilidade ou confirmações. Esses dados vêm do banco ou de integrações.
- O Agent Engine não depende de um provedor: OpenRouter atende desenvolvimento/demo; OpenAI pode ser selecionado depois por configuração.
- Memória combina campos estruturados, janela curta de mensagens e resumo compacto. Não enviamos todo o histórico sem limite.
- Cloudflare é o destino de produção, mas não bloqueia a primeira etapa. O core deve ser TypeScript e separar lógica de negócio dos adapters de runtime.
- n8n não será dependência do fluxo principal. Pode ser avaliado depois para automações periféricas.
- Dados de negócio estruturados ficam no Postgres. RAG/pgvector fica reservado a FAQs e documentos textuais que se beneficiem de busca semântica.
- Segredos reais ficam em variáveis locais ou secret stores; nunca em commits, exemplos, logs ou documentação.

## 3. Arquitetura alvo

WhatsApp ↔ Evolution API ↔ Inbound Gateway/Webhook ↔ Agent Engine TypeScript  
Agent Engine ↔ LLM Gateway (OpenRouter / OpenAI)  
Agent Engine ↔ Supabase (Postgres, RLS, CRM, estado e memória)  
Agent Engine ↔ tools de negócio (clínica, agenda, handoff e conhecimento)  
Google Calendar entra em fase posterior. Cloudflare Workers hospedará o runtime de produção; Queues e, se os testes justificarem, Durable Objects coordenarão processamento assíncrono ordenado por conversa.

Observabilidade: logs estruturados desde o início; Langfuse para traces de modelo e tools quando houver fluxo real para inspecionar; Sentry para erros de runtime quando operação e estágio justificarem. Nenhum deles é requisito para o primeiro endpoint.

## 4. Escopo do agente de demonstração

A clínica fictícia deve ter organização, agente, especialidades, profissionais, serviços, horários, expediente, perguntas frequentes e política de agendamento de teste, identificados como dados demonstrativos.

O agente poderá responder perguntas administrativas, identificar intenção, coletar informações que faltam, consultar profissionais e disponibilidade por tools, registrar leads, preparar e confirmar agendamentos, e encaminhar para atendente humano.

O agente não diagnostica nem recomenda tratamentos. Emergências, reclamações, cobranças, pedidos de humano, baixa confiança e exceções devem seguir política explícita de handoff. Quando o humano assume, a automação para até ser devolvida.

Fora do primeiro marco: dashboard, Supabase Auth, Resend, Google Calendar real, pagamentos, mídia, áudio, follow-ups automáticos e produção com tráfego real.

## 5. Fases

### Fase 0 — Fundação e ambiente

Entregas:
- Confirmar/criar repositório privado eduardondrops/ambern-agent e branch principal.
- Preparar projeto TypeScript, scripts de desenvolvimento, lint, typecheck e testes.
- Criar README, AGENTS, ROADMAP, PIPELINE e registro de decisões.
- Criar .env.example somente com nomes de variáveis.
- Configurar CI para instalar dependências e executar lint, typecheck e testes.

Concluída quando um clone limpo executa conforme instruções e CI passa sem segredos no Git.

### Fase 1 — Banco e isolamento multi-tenant

Entidades iniciais:
- organizations, profiles, agents, agent_configs, whatsapp_instances;
- contacts, conversations, messages, conversation_memory, agent_runs, handoffs;
- specialties, providers, services, business_hours, appointments, knowledge_documents;
- audit_logs e integration_status quando necessários.

Entregas:
- Migrations versionadas, índices, chaves estrangeiras, constraints e timestamps.
- organization_id nas entidades tenant-scoped.
- RLS habilitada e políticas de isolamento entre organizações.
- Acesso privilegiado somente no servidor.
- Seed idempotente para organização e clínica demonstrativa.

Concluída quando migrations aplicam do zero e testes comprovam que tenants não leem nem alteram dados uns dos outros.

### Fase 2 — Agent Engine e gateway LLM

Entregas:
- Interfaces TypeScript para AgentEngine, LLMProvider, tools e repositórios.
- Provider OpenRouter para a demo e estrutura de provider OpenAI intercambiável.
- Configuração por ambiente/organização com lista permitida de modelos.
- Contexto limitado e construído com instruções, configuração, memória e mensagens recentes.
- Saída estruturada validada por schema.
- Tratamento de timeout, rate limit, resposta inválida e indisponibilidade.
- Retries limitados; nunca repetir ação de negócio não idempotente sem proteção.
- Logs sem segredos e dados pessoais desnecessários.

Concluída quando testes isolados passam e a troca de provider não altera regras de negócio do Agent Engine.

### Fase 3 — Teste isolado via API

Entregas:
- GET /health e POST /api/agent/test protegidos para ambiente de desenvolvimento.
- Validação de organização/agente, tamanho de payload e rate limit básico.
- Persistência da entrada, resposta, estado e agent_run.
- Script ou CLI com cenários reproduzíveis.
- Resposta com texto, estado resumido, tools executadas e ID da execução; sem expor prompt interno ou secrets.

Concluída quando uma mensagem de teste recebe resposta via OpenRouter e todo o ciclo fica persistido no Supabase, sem WhatsApp ou dashboard.

### Fase 4 — Clínica demo, estado, tools e guardrails

Entregas:
- Máquina de estados flexível: intenção, coleta do que falta, disponibilidade, escolha, confirmação e conclusão.
- Extração de vários dados de uma mensagem para evitar perguntas redundantes.
- Tools autorizadas: getClinicInformation, getSpecialties, getDoctors, getDoctorAvailability, createLead, updateLead, createAppointment, getAppointment, rescheduleAppointment, cancelAppointment, searchKnowledgeBase e handoffToHuman.
- Confirmação explícita antes de criar, remarcar ou cancelar.
- Memória curta, estruturada e resumo.
- Validação de toda ação no servidor.
- Política para baixa confiança, reclamações, cobrança, urgências e solicitação de atendente.

Concluída quando cenários cobrem perguntas, dados faltantes, disponibilidade, confirmação, cancelamento e handoff; nenhum profissional ou horário é inventado.

### Fase 5 — Evolution API e WhatsApp

Entregas:
- Adapter Evolution desacoplado do Agent Engine.
- Webhook validado e normalizado; deduplicação por ID de mensagem.
- Mapeamento explícito e seguro da instância para organização.
- Persistência de contato, conversa e mensagem; execução do agente e envio da resposta.
- Status de envio, erros e retries idempotentes; proteção contra loops.
- Diagnóstico sem revelar token.
- Ordem de processamento por conversa; começar com solução verificável e adotar Queues/coordenação Cloudflare quando hospedar lá.
- Opt-in e forma clara de parar automações.

Concluída quando uma conversa real de teste percorre Evolution → webhook → Agent Engine → Supabase → Evolution; duplicatas não repetem ações e mensagens rápidas mantêm ordem.

### Fase 6 — Google Calendar e agenda real

Entregas:
- Modelo de autorização de calendário por organização.
- Disponibilidade com fuso horário, duração, buffers, expediente, feriados e bloqueios.
- Criar, remarcar e cancelar com idempotência e tratamento de falha parcial.
- Persistência consistente e reconciliação.
- Confirmar ao paciente somente após sucesso da fonte de agenda.

Concluída quando testes cobrem fuso, conflito, concorrência, indisponibilidade da API e consistência entre calendário e banco.

### Fase 7 — Observabilidade e avaliação

Entregas:
- Logs JSON correlacionados por organização, conversa, mensagem e execução.
- Métricas de latência, erros, retries, tools e consumo.
- Traces Langfuse com política definida para dados pessoais e retenção.
- Dataset versionado de avaliação: factualidade, seleção de tools, coleta, tom, segurança e handoff.
- Sentry para exceções de runtime quando fizer sentido operacional.
- Política de retenção, exportação e remoção de dados.

Concluída quando uma execução ruim pode ser seguida da entrada até tool e resposta e mudanças relevantes passam pela avaliação.

### Fase 8 — Dashboard, Auth e Resend

Entregas:
- Aplicação web responsiva e multi-tenant.
- Supabase Auth, recuperação de senha e e-mails transacionais via Resend.
- Papéis/permissões e RLS testada com usuários.
- Áreas: visão geral, conversas, contatos, agenda, agente IA, base de conhecimento, profissionais/serviços, handoffs, WhatsApp, integrações e configurações.
- Assumir/devolver conversa, pausar IA, notas e auditoria.
- Playground para testar o agente e inspecionar tools, resultado, latência e estado.
- Configuração white-label de identidade, tom, regras e canais.

Concluída quando usuários de tenants distintos veem somente seus dados e o agente respeita pausa e handoff.

### Fase 9 — Cloudflare e produção

Entregas:
- Worker e adapter de runtime; manter core independente do hosting.
- Secrets de produção no secret store.
- Queues para picos/retries e serialização por conversa; Durable Objects somente se necessário.
- Domínio, TLS, health checks, limites, CORS e segurança de webhook.
- CI/CD com preview/staging/produção, migrations controladas e rollback.
- Backups, restauração testada, alertas e runbook.

Concluída quando staging passa por carga e falhas simuladas, deploy é reproduzível e rollback foi exercitado.

### Fase 10 — Piloto, segurança e expansão white-label

Entregas:
- Piloto limitado com organização real, consentimento e métricas de qualidade.
- Revisão de privacidade, LGPD, retenção, exportação e exclusão de dados.
- Testes de isolamento, autorização, abuso de webhook, rate limits, prompt injection e vazamento.
- Runbooks de incidentes e indisponibilidade de LLM, Evolution e Calendar.
- Onboarding configurável por vertical sem forks por cliente.
- Definição de limites de uso, suporte e custo por organização.

Concluída quando o piloto tem metas mensuráveis, controles operacionais, revisão de segurança e onboarding de um segundo tenant sem duplicar a aplicação.

## 6. Modelo de dados de referência

| Domínio | Entidades |
|---|---|
| Tenant/configuração | organizations, profiles, agents, agent_configs, whatsapp_instances |
| Conversa | contacts, conversations, messages, conversation_memory, agent_runs, handoffs |
| Clínica demo | specialties, providers, services, business_hours, appointments, knowledge_documents |
| Operação | audit_logs, integration_status, automation_jobs quando necessário |

Nomes podem evoluir por migration. Tabelas tenant-scoped sempre têm organization_id e políticas próprias. Médicos, serviços, preços e horários são estruturados no Postgres; RAG fica para documentos e FAQs textuais.

## 7. Plano de testes

- Unitários: estados, validação, políticas, adapters, idempotência e formatação.
- Integração: migrations, RLS, persistência e tools.
- Contrato: payloads Evolution, Calendar e providers LLM.
- E2E: endpoint de teste; depois WhatsApp e agendamento.
- Segurança: isolamento tenant, webhook, tools, secrets e handoff.
- Avaliação de agente: entradas versionadas, tools esperadas e critérios de resposta.
- Testes com serviços reais são opt-in, usam ambiente de teste e evitam ações destrutivas.

## 8. Variáveis de ambiente previstas

Somente nomes ficam em .env.example; valores reais ficam fora do Git. Ativar cada integração apenas na fase correspondente.

- NODE_ENV, PORT
- SUPABASE_URL, SUPABASE_ANON_KEY, SUPABASE_SERVICE_ROLE_KEY
- LLM_PROVIDER, OPENROUTER_API_KEY, OPENROUTER_MODEL
- OPENAI_API_KEY, OPENAI_MODEL
- EVOLUTION_API_URL, EVOLUTION_API_KEY, EVOLUTION_WEBHOOK_SECRET
- GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET, GOOGLE_REDIRECT_URI
- LANGFUSE_PUBLIC_KEY, LANGFUSE_SECRET_KEY, LANGFUSE_BASE_URL

## 9. Decisões já tomadas

1. Produto multi-tenant da Ambern; clínica é a primeira demo.
2. Supabase existente Ambern Agent é o banco pretendido.
3. Começar sem Cloudflare; Cloudflare é destino posterior de produção.
4. OpenRouter para demo e OpenAI depois via gateway.
5. Evolution API será ligada após endpoint de teste e fluxo básico validados.
6. Google Calendar vem depois da agenda simulada.
7. Auth + Resend entram com o dashboard.
8. n8n não é dependência do core; LangGraph não é necessário no fluxo inicial.
9. Dashboard começa depois que operações e dados reais estiverem definidos.
10. Segredos reais nunca são versionados.

## 10. Marcos verificáveis

| Marco | Resultado |
|---|---|
| M1 — Núcleo | POST /api/agent/test responde via OpenRouter e persiste mensagens e execução |
| M2 — Clínica demo | Estado e tools usam dados reais de teste sem inventar informações |
| M3 — WhatsApp | Entrada e saída via Evolution com histórico e ordenação |
| M4 — Agenda | Google Calendar integrado com consistência e idempotência |
| M5 — Operação | Dashboard, Auth, handoff e configuração por tenant |
| M6 — Produção | Cloudflare, filas, observabilidade, deploy e runbooks |
| M7 — Piloto | Cliente real com consentimento, isolamento e métricas |

## 11. Definition of Done geral

Uma fase termina quando:
- critérios de conclusão foram demonstrados;
- código, migrations e documentação estão versionados sem segredos;
- lint, typecheck, testes relevantes e CI passam;
- logs e documentação permitem operar e diagnosticar;
- autorização e isolamento tenant foram testados;
- nenhuma resposta afirma ação concluída sem confirmação da tool ou fonte real;
- decisões arquiteturais importantes foram registradas em DECISIONS.md.

## Prioridade acordada — 02/10/2026

1. Validar secretária administrativa no playground: cadastro mínimo, retorno, agenda e intervenção humana (v0.8 implementa o fluxo; Google real ainda requer validação).
2. Adicionar base administrativa da clínica com fontes e isolamento; ver docs/KNOWLEDGE_BASE.md.
3. Levar o fluxo aprovado ao Evolution, com identificação pelo canal e pausa/retomada humana verificadas.

Ambern presta configuração e manutenção. O médico acompanha o WhatsApp/agenda; não precisa cadastrar leads ou administrar banco/painel. Áudio permanece extensão futura.

## Próximas regras administrativas — 03/10/2026

- Configurar convênios aceitos por clínica, com nomes e aliases (exemplos a confirmar pelo operador: Unimed e IPÊ). Guardar o nome informado; recusar convênio fora da lista e oferecer particular ou outro convênio, sem prometer cobertura.
- Push Android próprio para novas confirmações: v0.11 implementa ativação e fila; a validação final exige recebimento em aparelho físico. Remarcação, cancelamento e handoff são próximos tipos de aviso, não ativos nesta entrega.

## Incremento v0.17 — manutenção de múltiplas clínicas

- [x] Central administrativa com provisionamento, preparação e ativação por clínica.
- [x] Separação de configuração, credenciais de IA, RAG, conversa, Google OAuth e notificações.
- [x] Localização exata e consulta de saldo/modelo OpenRouter.
- [ ] Ativar novo fluxo Evolution por clínica com webhook próprio e validação real.
- [ ] Contas de operadores com permissões individuais antes de disponibilizar a central a terceiros.


## Incremento v0.17.1 — janela de intervenção no WhatsApp

- [x] Espera mínima de 5 segundos antes de cada resposta, com nova verificação de pausa/versão.
- [x] Interrupção por mensagem própria da instância, deduplicação de ecos e retomada explícita.
- [ ] Validar pausa/retomada em WhatsApp físico com a Evolution instalada, sem automações concorrentes.
- [ ] Levar a secretária completa aprovada no playground ao Evolution por clínica.


## Incremento v0.17.2 — handoff em processamento

- [x] Pausa automática atômica mesmo durante execução pendente; rejeição de conclusão/memória antiga.
- [x] Intervenção antes da primeira mensagem da IA cria somente a conversa pausada.
- [x] Painel com origem WhatsApp, retomada explícita e distinção de interrupções.
- [x] Revalidar controle antes das mutações Google na rota WhatsApp.
- [ ] Demonstrar intervenção/retomada em aparelho físico na Evolution instalada.


## Incremento v0.18 — experiência visual

- [x] Identidade compartilhada para central, operação e playground, com banners e fotos da clínica.
- [x] Interações/foco/redução de movimento e responsividade verificados em navegador.
- [ ] Validar a apresentação do MVP com a clínica piloto usando seus dados aprovados.


## Extensão autorizada: chat incorporado ao site (07/10/2026)

- v0.20: loader/bolinha, iframe público, instalação por script, configuração de domínios/identidade por clínica; mesma secretária, RAG e agenda com sessão isolada.
- Validar no domínio final quando ele estiver disponível. Identidade verificada para retomar consultas de outro canal e notificações offline a visitantes seguem evoluções separadas.

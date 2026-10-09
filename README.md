# Ambern Agent — v0.20.1

Fundação TypeScript para recepcionistas multi-tenant. Primeiro tenant: Clínica Aurora fictícia.

## Estado atual

Pedidos administrativos claros, inclusive saudação junto com agendamento, cadastro, serviço/data e remarcação simples, têm interpretação local. A IA segue disponível para mensagens ambíguas. Uma recusa real de limite pausa chamadas por um minuto, sem troca de modelo; redação opcional usa a resposta-base aprovada. O playground atualiza o histórico automaticamente mesmo após falhas de rede consecutivas e mostra processamento como progresso.

Widget para sites: bolinha e chat incorporado, mesmo agente/RAG/agenda, instalação por script e configuração por clínica no painel. Sessões de visitantes isoladas, sem login administrativo ou acesso a cadastros por telefone não verificado. Guia para copiar à IA do site: [docs/WIDGET_INTEGRATION.md](docs/WIDGET_INTEGRATION.md).

Playground com agrupamento durável de mensagens, transcrição de áudio e anexos privados. A revisão 0.19.1 libera envios em sequência enquanto aguarda a rede, preserva a ordem de digitação e mantém retries pelo mesmo identificador. Painel com clientes, consultas realizadas e retornos para revisão. Guia: [docs/INBOX_MEDIA_CLIENTS.md](docs/INBOX_MEDIA_CLIENTS.md).

Recuperação de inferência no playground: respostas truncadas/vazias/JSON inválido, indisponibilidade, timeout ou endpoint ausente admitem alternativas gratuitas verificadas (Gemma 4 31B e 26B A4B) para um modelo principal gratuito. Até quatro chamadas HTTP contando uma negociação de compatibilidade, duas alternativas concretas e 30 segundos totais por completion. Cada alternativa tem até 12 segundos e recebe o mesmo contexto, com as credenciais da própria clínica. Uma cadeia já executada não é repetida pelo retry externo. Integrações exibe modelos de recuperação e a última recuperação. Não resolver saldo/quota/chave/política trocando modelos; manter validação, consentimento e idempotência das ferramentas.

Telefones com DDD e número narrados são coletados na mesma mensagem do nome. Perguntas sobre manhã/tarde mantêm a data e filtram disponibilidade real antes do limite de seis opções; sem preferência, a lista inclui ambos os períodos quando houver vagas. Repetir uma consulta válida de horários não é motivo de handoff. Uma conversa já pausada continua exigindo Retomar IA no painel.

Declarações explícitas de convênio são coletadas mesmo com regras de aceitação em preparação. No OpenRouter, uma recusa identificada do JSON Schema admite uma única negociação para objeto JSON, com as mesmas credenciais e validação do servidor, compartilhando o orçamento com a recuperação entre modelos. Uma recusa explícita de reasoning/temperature também admite um ajuste único apenas desse parâmetro opcional. Integrações apresenta metadados seguros da última recusa, sem corpo upstream nem conteúdo da conversa.

Erros de IA distinguem saldo/limite financeiro, credencial, parâmetros, modelo e indisponibilidade. O diagnóstico em Integrações alerta saldo negativo e explica que o limite da chave não constitui saldo. Chamadas de interpretação só repetem falhas temporárias; operações de agenda não são repetidas por esse mecanismo.

Central, painel e playground com identidade visual compartilhada, banners próprios, fotos de clínicas e interações acessíveis. Guia: [docs/UI_DESIGN.md](docs/UI_DESIGN.md).


Central **/agencias** para criar e abrir clínicas isoladas, com configurações e credenciais de IA próprias. Localização exata cadastrada na identidade e diagnóstico de saldo/modelo em Integrações. Guia: [docs/AGENCIES.md](docs/AGENCIES.md).

Catálogo de procedimentos com aliases, vínculo ao atendimento de avaliação, profissionais e convênios por vínculo. Mapa interativo na etapa Atendimentos, com busca, zoom, arraste e detalhes; diálogo e ferramenta de agenda usam os vínculos aprovados. Agenda geral compartilhada ou agendas próprias. Guia: [docs/PROCEDURES.md](docs/PROCEDURES.md).

Cadastro guiado em **Clínica e regras**: cinco etapas, rascunho durável, revisão final e aplicação explícita. Regras estruturadas alimentam duração, intervalo, expediente por profissional, convênios/aliases, valores aprovados, prazos de alteração e lembretes. A configuração existente só muda quando o operador aplica a revisão. Guia: [docs/ONBOARDING.md](docs/ONBOARDING.md).


Painel operacional com exclusão de conversas e dados vinculados, ações de agenda de hoje, identidade da clínica, formulários de regras/expediente/equipe e base de conhecimento TXT/Markdown com busca de trechos. Consulte [docs/OPERATIONS.md](docs/OPERATIONS.md) para uso e alcance da exclusão.

Implementados: API local protegida, gateway OpenRouter/OpenAI, classificação de intenção com saída validada, respostas administrativas derivadas de dados cadastrados, pausa para humano, Supabase com RLS, RPCs transacionais, deduplicação e exclusão mútua por conversa.

M1 validado localmente e no Cloudflare. Webhook Evolution implantado e resposta real no WhatsApp confirmada pelo usuário em 29/09/2026. A versão 0.2.0 registra essa base funcional de texto. Playground e Google Calendar foram adicionados em versões posteriores; áudio e ativação do novo fluxo operacional no Evolution permanecem pendentes. Consulte STATUS.md para o estado atual e os limites da validação.

## Confiabilidade e diagnóstico

Auditoria e correções v0.20.2: [RELIABILITY_AUDIT.md](docs/RELIABILITY_AUDIT.md).
Integrações mostra chamadas do diálogo por clínica, origem disponível do limite
e horário de nova tentativa. Franquia diária não garante capacidade por minuto
nem substitui saldo. Resultado incerto da agenda é conferido sem repetir escrita;
se não puder ser verificado, o atendimento é encaminhado e pausado.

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
- O playground usa diálogo contextual com ferramentas de agenda. O fluxo legado do WhatsApp continua com respostas controladas até a fase de ativação do novo agente.
- Reconhecimento local de urgência é um conjunto inicial de palavras, não triagem clínica validada. Nenhuma operação clínica real está habilitada.
- Histórico limita-se a 12 mensagens de execuções concluídas. Nome, especialidade e preferência ficam em memória estruturada; resumo livre ainda não existe.
- Handoff pausa a conversa no banco e permite intervenção pelo painel. O novo fluxo completo de agrupamento/mídia permanece no playground até a validação do Evolution.
- A API administrativa retorna HTTP 409 em conflito. O canal WhatsApp serializa mensagens por conversa com Durable Objects; ainda não há recuperação automática de execuções interrompidas.
- Rate limit é local ao processo e compartilhado por token: 30 chamadas/minuto.
- No playground, recuperação limitada no gateway para modelos gratuitos; provedores sem cadeia gerenciada mantêm retry único de interpretação para falha transitória. Sem repetir limites de uso ou mutações. Provider OpenAI implementado, mas não testado com conta real.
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

O rate limit do endpoint administrativo é por isolate, não global. O webhook Evolution está implantado conforme configuração abaixo.

## Webhook Evolution (demo)

Rota: `POST /webhooks/evolution`. Configurar na instância `ambern-agent`:

- URL: `https://ambern-agent.eduardonunesdrops.workers.dev/webhooks/evolution`
- enabled: true; byEvents: false; base64: false.
- Evento: apenas `MESSAGES_UPSERT`.
- Header personalizado: `Authorization: Bearer <EVOLUTION_WEBHOOK_SECRET>`.

Antes de ativar, cadastrar dois secrets de runtime no Worker:
`EVOLUTION_API_KEY` (chave da instância Evolution) e `EVOLUTION_WEBHOOK_SECRET`
(valor não vazio, exatamente igual ao header da Evolution; recomenda-se aleatório).
`EVOLUTION_API_URL` e `EVOLUTION_INSTANCE` estão no Wrangler; o deploy cria
`WHATSAPP_CONVERSATIONS` automaticamente como Durable Object SQLite.

A rota retorna 503 enquanto o secret/binding não está configurado, 401 para
credencial inválida, 200 para mensagens ignoradas/enviadas e 409 para duplicatas
cujo processamento ficou incompleto. Nunca use o token do endpoint de teste como
URL pública. O payload externo não define tenant nem endereço da Evolution.

Somente texto em conversa individual é suportado. Grupos, mensagens próprias,
mídia e importações append são ignorados. JIDs LID exigem remoteJidAlt numérico.
Persistência e processamento sequencial por conversa usam Durable Objects;
mensagens e runs continuam no Supabase. A deduplicação inclui tenant, instância,
contato e ID da mensagem. Não há garantia de exatamente uma entrega externa:
se houver timeout após tentativa de envio, marca uncertain e não reenvia
automaticamente. Execuções failed/processing/sending remanescentes precisam de
inspeção manual; não há recuperação automática nem painel de reenvio nesta versão.
Retenção dos marcadores ainda precisa ser definida antes de uso comercial.

Validar com outro número de WhatsApp após ativar: texto, resposta, run completed,
duas mensagens no Supabase; depois duplicata do mesmo evento sem novo envio.
Não declarar M3 completo antes desse teste real.

`node scripts/check-webhook-runtime.mjs` verifica Worker + Durable Object com
serviços externos simulados usando dependências transitivas do Wrangler fixado
no lockfile. Não usa credenciais nem envia mensagens reais.

## Memória estruturada (v0.3.0)

A conversa lembra nome, especialidade cadastrada e preferência de dia/período.
Cada valor novo precisa de evidência literal na mensagem atual. Preferência é
texto informado pelo usuário, sem conversão de “amanhã” em data nem reserva.
O classificador pode falhar em extrair um campo; nesse caso não se inventa valor.

Ao pedir consulta, o agente pergunta nome, especialidade ou preferência apenas
quando faltarem. Correções explícitas substituem campos e mantêm os demais.
“Qual é meu nome?” consulta o resumo. Uma pergunta sobre catálogo não registra
automaticamente uma preferência de consulta. Handoff e falhas preservam memória.

Memória é por organização + agente + contato/conversa, não global por telefone.
Ela não é reconstruída retroativamente de conversas antigas. O banco registra
memory_updated_at; texto relativo não representa disponibilidade atual.
RPCs v2 persistem resposta e memória atomicamente; RPCs v1 ficam para rollback.
Testes SQL: supabase/tests/memory.sql, com roles reais e rollback.

Áudio continua no backlog; docs/INPUT_CHANNELS.md descreve a extensão por
transcrição sem duplicar memória ou lógica do agente.

## Coleta resiliente (v0.3.1)

Com coleta em andamento, especialidades exatas do catálogo e preferências simples
(ex.: “Prefiro sexta à tarde”, “Na verdade, prefiro segunda de manhã”) são
processadas localmente. Consultas explícitas à memória também dispensam LLM.
Frases ambíguas, negações ou múltiplas escolhas continuam pelo classificador.
A precedência de pausa/handoff e a validação de evidência permanecem.

Falhas do provedor (inclusive limite e saída inválida) geram um aviso de que a
mensagem não atualizou os dados, solicitando novo envio depois. O run permanece
failed no Supabase. O marcador de envio do aviso fica no Durable Object como
notified, com run_id; o aviso não vira uma resposta bem-sucedida no histórico LLM.
Duplicatas não reenviam o aviso. Timeout de envio mantém uncertain sem retry cego.
Isso não recupera automaticamente mensagens que falharam antes da atualização.
Falhas do banco ou da própria Evolution não têm garantia de aviso ao usuário.

## Catálogo estruturado (v0.4.0)

Tabelas `clinic_profiles`, `specialties`, `providers`, `services`,
`provider_services` e `business_hours` pertencem à organização. RLS permite
leitura apenas a membros; escrita e RPCs continuam exclusivas do backend.
FKs compostas impedem vincular profissionais e serviços de organizações distintas.

A RPC `agent_begin_v3` entrega o catálogo e a memória junto ao início do run.
Perfis não configurados mantêm os fatos legados; um catálogo configurado vazio
não recupera especialidades antigas. Itens inativos são excluídos das respostas.
RPCs anteriores permanecem disponíveis para rollback do Worker.

A seed inclui profissionais explicitamente fictícios, dois serviços de 30 minutos,
expediente de segunda a sexta e políticas da demo. A carga só cria o catálogo
quando não existe perfil da clínica; não sobrescreve configurações existentes.
Preços e horários livres não estão cadastrados. Expediente não é disponibilidade.
Um intervalo por dia da semana é suportado nesta versão; feriados, turnos partidos,
agenda por profissional e buffers ficam para a integração de agenda.

Perguntas exatas como “Quais médicos atendem?”, “Quais serviços vocês têm?”,
“Qual o horário de funcionamento?” e “Quais as regras de agendamento?” usam
respostas controladas sem LLM. Variações seguem pelo classificador. Respostas de
catálogo listam os itens ativos; ainda não filtram por profissional/especialidade
pedidos em linguagem natural. A consulta informativa preserva a memória de coleta.

O catálogo é editado pelo backend/SQL nesta fase; painel de cadastro vem depois.
Teste de isolamento: `supabase/tests/catalog.sql`, transacional com rollback.

## Playground próprio (v0.5.0)

Abra `/playground` no mesmo Worker. Habilitado por `ENABLE_AGENT_TEST_ENDPOINT=true`.
Entre com o código administrativo `AGENT_TEST_TOKEN` já cadastrado; nenhuma chave
de provedor ou do banco é inserida no navegador. Login troca o código por cookie
assinado, Secure, HttpOnly e SameSite=Strict, com expiração em 8 horas. O código
não fica em localStorage/sessionStorage. Mutações exigem Origin igual ao Worker.
Limites por isolate: 10 tentativas de login e 30 mensagens por minuto.

O canal web chama o mesmo `respond` e o mesmo repositório do WhatsApp, sem chamar
a Evolution. Contatos têm namespace `web-<sessão>-<conversa>` gerado no servidor.
Não é possível escolher organização, agente ou contato do WhatsApp no payload.
Cada leitura de histórico filtra organização, agente e contato da sessão.

Interface responsiva: chat, atalhos para catálogo, memória, estado, modelo/regra e
ID da execução, avisos de falha, atualização do histórico e nova conversa.
O histórico recupera as 40 execuções mais recentes da conversa atual no Supabase.
Recarregar a mesma aba mantém a conversa; nova conversa cria contexto vazio sem
apagar os registros anteriores. Sair/expirar e entrar novamente cria outra sessão;
a interface desta primeira versão não lista sessões/conversas antigas.
Logout remove o cookie deste navegador; não há lista de revogação de cookies
copiados. Rotacionar o código invalida todas as sessões. Supabase Auth por operador
continua reservado ao painel operacional; este acesso compartilhado é para demo.

Após handoff, o chat indica pausa e permite iniciar novo teste. Não envia notificação
para atendentes e não modifica o estado de conversas WhatsApp. A interface não muda
os guardrails do core: sem agenda real, áudio ou texto arbitrário de LLM nesta fase.
Falhas e pendências são visíveis; use atualizar histórico antes de reenviar após
timeout. Dados ficam no banco, mesmo após sair. Use dados fictícios.

`npm start` serve também o playground em loopback após build. Para testar no runtime
Workers: `node scripts/check-playground-runtime.mjs` (upstreams simulados, sem secrets).

## Coleta de consulta e correções (v0.5.1)

Pedidos simples de marcar/agendar consulta agora iniciam a coleta sem LLM,
incluindo a especialidade adjetivada “dermatológica” e dia com horário.
Com coleta ativa, “15h” e “15:30” corrigem o horário; um dia já registrado em
formato reconhecido é preservado. Não resolvemos “amanhã” em data de calendário.
“Meu nome é ...” e “Me chamo ...” completam o nome localmente durante a coleta.
Frases fora da gramática, negações, alternativas e texto clínico adicional continuam
pelo classificador. Nenhuma disponibilidade/reserva é inferida.

Gateway OpenRouter solicita JSON e reasoning desabilitado quando suportado,
com orçamento máximo de 1200 tokens. Isso reduz causas evitáveis de saída inválida,
mas não garante disponibilidade ou compatibilidade de todo modelo gratuito.
Truncamento agora é distinguido como provider_truncated_response. Falhas antigas
registradas como provider_invalid_response não permitem determinar o subtipo.

## Google Calendar (v0.6.0)

Conexão OAuth e consulta administrativa de bloqueios da Agenda Dr Elon Musk.
Configuração: [docs/GOOGLE_CALENDAR.md](docs/GOOGLE_CALENDAR.md). Ainda sem criação de consultas ou consulta de disponibilidade pelo chat.

## Agenda conversacional v0.7.0

Criação, alteração de motivo e remarcação na mesma conversa, com confirmação e evento estável. Consulte [docs/BOOKING.md](docs/BOOKING.md) para autorização, roteiro e limites. Google Calendar e o Durable Object guardam o estado da consulta; Supabase guarda histórico e memória conversacional.

## Secretária no playground (v0.8.1)

Cadastro fictício persistente, várias consultas por paciente, cancelamento confirmado, seleção de profissional/agenda e controles de atendimento humano. Restrito ao canal web; RAG e ativação Evolution são as próximas fases. Roteiro e limites: [docs/SECRETARY.md](docs/SECRETARY.md).

## Conversa contextual (v0.9.0)

O playground interpreta linguagem informal com o gateway de IA e o contexto da pergunta anterior. Campos e intenções são validados antes de chegar às ferramentas. Datas relativas são resolvidas no servidor, no fuso São Paulo. Pedidos ambíguos pedem esclarecimento; aprovação nunca vem apenas do classificador. Consulte docs/SECRETARY.md.

## Diálogo com contexto e ferramentas — v0.10.0

O playground preserva as últimas 12 mensagens originais, coleta vários dados na mesma fala e responde a dúvidas durante o cadastro. A agenda recebe ações e campos tipados diretamente: a IA já não precisa transformar uma conversa em comandos de texto. Redação de saudações, coleta e perguntas administrativas usa fatos controlados; horários, propostas e confirmações permanecem resultados das ferramentas. Datas são calculadas em São Paulo a partir de expressões da mensagem.

`PLAYGROUND_LLM_MODEL` seleciona o modelo OpenRouter só deste canal. A versão fixa `dots-studio/dots-3-note-preview:free`, sem modificar o modelo legado do WhatsApp. Continua sujeito à disponibilidade e aos limites do serviço gratuito. Não há migração de banco nem necessidade de reconectar uma autorização Google válida.

No playground, o modelo fixo é prioritário; o `OPENROUTER_MODEL` já configurado serve como fallback nativo do OpenRouter na mesma requisição. A configuração versionada usa apenas modelos gratuitos. Não há repetição local de 429 nem troca automática para modelo pago.

## Push para a clínica — v0.11.0

No Chrome do Android da clínica, abra `/playground`, entre com o acesso administrativo e use **Notificações no celular → Ativar neste celular → Enviar notificação de teste**. Permita notificações no Chrome/Android. Não é preciso instalar outro serviço ou cadastrar uma chave de push: VAPID é gerada e guardada no Durable Object privado da organização.

Novas consultas confirmadas pelo playground geram aviso com data/hora e link para o evento. Não há nome, telefone, motivo ou convênio no aviso. O Google Calendar continua sendo a agenda; quem envia o push é a Ambern. Detalhes e limitações: [docs/NOTIFICATIONS.md](docs/NOTIFICATIONS.md).

## Correção de remarcação — v0.11.1

Respostas como “Sim confirma” aprovam a proposta atual. “09” após horários oferecidos mantém o dia escolhido. Em “de quinta para sexta”, datas/horas de origem não podem substituir o destino; datas negadas são excluídas e alternativas ambíguas pedem esclarecimento. Pedidos de cancelar toda a agenda recebem limite de escopo e invalidam propostas anteriores, sem apagar consultas.

## Continuidade e correções de data — v0.11.2

Saudações de retorno preservam a etapa e o cadastro, sem reapresentação. Datas com ponto (12.10) são aceitas; “na outra segunda” usa o dia discutido e “sem ser essa, na próxima” avança uma semana. Horário escrito pelo paciente prevalece sobre uma opção inferida pelo modelo. Respostas simples de convênio/particular são coletadas sem depender da interpretação do provedor.

## Painel e acompanhamento — v0.12.0

Abra `/painel` com o acesso administrativo existente. Conversas, intervenção humana, agenda, presença, lembretes de 24h simulados, configuração da clínica e avisos push de remarcação/cancelamento. Detalhes e limites: [docs/OPERATIONS.md](docs/OPERATIONS.md).


## Espera e intervenção WhatsApp — v0.17.1

Cada envio do agente pela Evolution aguarda pelo menos 5 segundos após a resposta ficar pronta. Responder pelo WhatsApp da clínica pausa aquela conversa e cancela respostas pendentes; a retomada é explícita no painel. Ecos das mensagens confirmadas do agente são ignorados. Avisos de erro seguem a mesma espera e verificação de pausa. Configuração, automações concorrentes e limites: [docs/WHATSAPP_HANDOFF.md](docs/WHATSAPP_HANDOFF.md).


## Intervenção automática completa — v0.17.2

Responder pelo WhatsApp da clínica pausa imediatamente a conversa no Supabase, inclusive durante uma execução da IA. Uma resposta antiga não pode reativar a conversa nem substituir sua memória. O painel identifica a intervenção e oferece **Retomar IA**; os 5 segundos de espera e o filtro de ecos continuam ativos. Agenda WhatsApp revalida controle antes das mutações. Detalhes e teste físico: [docs/WHATSAPP_HANDOFF.md](docs/WHATSAPP_HANDOFF.md).



## Entrada multimodal e base de clientes (v0.19.0)

O playground agrupa mensagens por uma pausa de 5 segundos (teto inicial de 20 segundos), recebe áudio, imagens e documentos e mantém originais separados. Áudio usa o binding Workers AI; documentos de pacientes são privados e encaminhados à equipe, sem interpretação clínica ou entrada no RAG. O painel inclui a base de clientes, indicadores e retorno revisado pelo operador após atendimento registrado. Consulte [INBOX_MEDIA_CLIENTS.md](docs/INBOX_MEDIA_CLIENTS.md).

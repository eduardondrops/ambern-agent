# Status — v0.2.0 — 29/09/2026

## Base funcional versionada

- Worker público no Cloudflare; API administrativa autenticada e webhook Evolution.
- Supabase multi-tenant: 7 tabelas, RLS, FKs compostas, RPCs transacionais e histórico.
- OpenRouter classifica intenções; respostas administrativas usam fatos cadastrados.
- WhatsApp de texto: autenticação, instância vinculada a tenant, filtro de grupos/fromMe, suporte a LID com remoteJidAlt.
- Durable Object SQLite serializa cada conversa e persiste marcadores de envio/deduplicação.
- Handoff pausa a automação no banco. Agenda, áudio e painel ainda não existem.

## Evidências

- 27 testes automatizados, lint, typecheck e build passaram.
- Smoke workerd: Worker + Durable Object, duas mensagens serializadas, duplicata sem novo envio, upstreams simulados.
- M1 local: run b995099b-82f0-4620-91c1-14a393649bae, persistência e replay sem duplicação; conflito de request_id bloqueado.
- M1 Cloudflare: run 1c436fc1-ddf7-4996-91e4-e6bebc07ca5a completed, duas mensagens no banco.
- Webhook publicado aceitou autenticação: HTTP 200 no evento sem efeito diagnóstico.
- Reprocessamento de uma pergunta real de teste recebida pela Evolution: run 67755aa8-4a03-4584-9377-65c3bb33d450 completed, duas mensagens; Worker retornou sent após confirmação de envio da Evolution.
- Usuário confirmou recebimento da resposta no WhatsApp em 29/09/2026 às 18:58 (America/Sao_Paulo).
- Ainda não se atribui essa confirmação a um novo evento automático específico: o reprocessamento foi iniciado pelo agente. Duplicatas e mensagens rápidas foram verificadas com upstreams simulados, não como teste completo do canal real.

## Correções incorporadas

- Fetch com receiver global correto para o runtime Cloudflare.
- JSON com charset UTF-8 para clientes Windows PowerShell.
- Header Authorization configurado na Evolution e valor sincronizado com a escolha do usuário.
- Segredo de webhook não vazio aceito sem mínimo de 32 caracteres; comparação exata mantida. Valor real não versionado.
- Diagnóstico de variáveis/binding ausentes revela somente nomes, após autenticação.

## Limites e marcos

M1 validado. M3 tem entrada armazenada na Evolution e saída real validada por reprocessamento; falta fechar os testes automáticos de entrega, duplicatas e ordenação no canal real. M2 permanece parcial. Isso não é declaração de produto completo ou de prontidão comercial.

- Sem transcrição de áudio, mídia, Google Calendar, agendamentos ou dashboard.
- Sem extração estruturada de nome/serviço/data e sem resumo de memória; histórico limitado a 12 mensagens.
- Sem retries automáticos de LLM nem reconciliação de envios incertos. Não reenviar cegamente uma entrega uncertain.
- Estados failed/processing/sending interrompidos exigem inspeção manual.
- Sem política de retenção dos marcadores de Durable Objects ou notificação externa de handoff.
- Modelo gratuito pode retornar rate limit/formato inválido. Respostas livres continuam desabilitadas.

## Próximo ciclo

1. Fechar evidência de uma nova mensagem entregue automaticamente pela Evolution; validar duplicatas e sequência no canal real.
2. M2: dados estruturados da clínica e memória de nome/serviço/preferência, com testes de isolamento e sem prometer agendamento.
3. Áudio: escolher serviço de transcrição e limites antes de ativar; Base64 por si só não transcreve.
4. M4: conectar Google Calendar após estado e tools estarem validados.

ROADMAP.md mantém o escopo completo. A prioridade entre memória e áudio pode ser ajustada pelo usuário.

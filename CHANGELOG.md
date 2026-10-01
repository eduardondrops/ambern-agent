# v0.7.0 — Agendamento conversacional de demonstração

- Criar, alterar motivo e remarcar o mesmo evento com confirmação explícita.
- Consulta de horários, validação de expediente e fuso, proposta expira em 10 minutos.
- Journal durável, reconciliação de resultado incerto, controle por ETag e isolamento por contato.
- Novo consentimento Google para edição de eventos.

# v0.6.2 — Diagnóstico de autorização Google

- Exibe erros específicos da agenda em vez de instruções incorretas sobre histórico.
- Distingue Calendar API desativada de permissão recusada; conserva último erro sanitizado para diagnóstico autenticado.

# v0.6.1 — Correção do retorno Google — 01/10/2026

- Preserva redirecionamento OAuth do Durable Object até o navegador, corrigindo not_found no callback.
- Regressão do fluxo OAuth no runtime workerd com Google simulado.

# v0.6.0 — Conexão de agenda — 01/10/2026

- OAuth Google Calendar por organização, estado de autorização de uso único e renovação de tokens no servidor.
- Painel de conexão e consulta de horários ocupados por data; agenda Dr Elon Musk selecionada.
- Sem criação de eventos ou promessa de disponibilidade clínica. Credenciais OAuth e consentimento pendentes.

# v0.5.1 — Coleta de consulta resiliente — 01/10/2026

- Início de coleta com pedido simples de consulta, especialidade e dia/horário sem LLM.
- Correção de horário preserva dia já registrado; coleta explícita de nome.
- Gateway OpenRouter solicita JSON, aumenta limite de saída e distingue truncamento.
- Regressão das frases reportadas no playground com modelo indisponível.

# v0.5.0 — Playground web — 30/09/2026

- Chat próprio em /playground, independente da Evolution, usando o mesmo núcleo.
- Acesso administrativo por cookie assinado, isolamento entre sessões e checagem de Origin.
- Histórico persistido, memória e diagnóstico visíveis; nova conversa e pausa por handoff.
- Interface responsiva com CSP, noindex e saída renderizada como texto.

# v0.4.0 — Catálogo estruturado — 30/09/2026

- Especialidades, profissionais, serviços/durações, expediente e políticas no Postgres, com RLS e vínculos por organização.
- Snapshot de catálogo na RPC agent_begin_v3, mantendo memória e compatibilidade das RPCs anteriores.
- Respostas controladas de profissionais, serviços, regras, preços ausentes e expediente. Perguntas simples dispensam LLM.
- Seed fictícia e testes de isolamento, permissões, campos inválidos e itens inativos.

# Changelog

## 0.3.1 — 2026-09-30

- Coleta simples e consulta da memória dispensam LLM, evitando falhas observadas no WhatsApp.
- Aviso ao usuário quando o provedor falha, sem fingir atualização de dados.
- Deduplicação de avisos e proteção contra reenvio após timeout ambíguo.
- 37 testes, incluindo a sequência reportada pelo usuário.


## 0.3.0 — 2026-09-29

- Memória persistente de nome, especialidade e preferência, com coleta dos campos faltantes.
- Evidência literal por campo, correções e consulta do resumo, sem confirmar agendamentos.
- RPCs v2 atômicas e isolamento reutilizando RLS de conversas; migration aditiva.
- Contrato de entrada para futura transcrição de áudio documentado, sem habilitar mídia.


## 0.2.0 — 2026-09-29

Base funcional de atendimento por texto com resposta real confirmada no WhatsApp.

- Cloudflare Worker, webhook Evolution autenticado e envio de texto.
- Coordenação por conversa e deduplicação persistida em Durable Objects SQLite.
- Gateway OpenRouter/OpenAI, classificação validada e respostas administrativas controladas.
- Persistência Supabase, isolamento por tenant e pausa para humano.
- Correções de fetch no Cloudflare, charset UTF-8 e compatibilidade com segredo configurado.
- 27 testes e smoke de runtime com integrações simuladas.

Limites: não inclui áudio, agenda, dashboard ou recuperação automática de envios incertos. Confirmação de envio real obtida por reprocessamento; automação completa do canal ainda precisa de evidência específica. Ver STATUS.md.

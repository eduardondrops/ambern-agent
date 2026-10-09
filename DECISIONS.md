# Decisões

- 2026-09-29: core separado de transporte HTTP e persistência; Node 24 local, Cloudflare posterior.
- REST/RPC Supabase via fetch, sem SDK de runtime; transações residem no Postgres.
- Primeira superfície é endpoint administrativo vinculado a tenant/agente configurados.
- RLS de leitura por memberships; alterações via backend. Sem signup/dashboard nesta fase.
- Idempotência por organization_id + request_id; transação begin/finish e índice único para uma execução pendente por conversa.
- LLM inicialmente classifica intenção em JSON; backend renderiza respostas com fatos. Um smoke com modelo gratuito inventou qualificação de profissionais e possibilidade de agendamento; geração livre foi removida deste marco.
- OpenRouter free pode variar o modelo por chamada. Avaliação futura deve fixar modelo para comparações reprodutíveis.
- TypeScript 5.9.3 escolhido para compatibilidade com typescript-eslint 8; não forçar peer dependencies incompatíveis.
- 2026-09-29: Durable Object SQLite por tenant/instância/contato coordena o webhook no Cloudflare. Estado de envio persistido antes da chamada externa evita reenvio cego após timeout; casos ambíguos exigem reconciliação manual nesta demo. Supabase segue como histórico de conversas.

- 2026-09-29: memória estruturada na conversa existente, protegida por RLS; RPCs v2 aditivas para compatibilidade com rollback. Extração exige evidência da mensagem atual; preferência mantém texto original, sem resolver datas/horários.
- 2026-09-29: por escolha do usuário, memória precede áudio. A futura transcrição será adapter para Input.message, mantendo request_id e contato originais; áudio permanece pendente.

- 2026-09-30: decisões locais restritas para coleta inequívoca e leitura de memória reduzem dependência do modelo gratuito. Não fazer parsing heurístico de negações ou frases ambíguas. Avisos de indisponibilidade são eventos de transporte; run falho não é promovido a completed.

- 2026-09-30: catálogo estruturado por organização; serviços vinculam uma especialidade e profissionais vinculam múltiplos serviços por tabela associativa. RPC v3 adiciona snapshot ao início da execução sem segunda chamada de banco nem substituição das RPCs anteriores.
- 2026-09-30: expediente administrativo é separado de disponibilidade real. Demo usa nomes explicitamente fictícios e não informa preços. Consultas locais ao catálogo são regras limitadas a perguntas completas; demais variações usam classificação, com renderização sempre pelo servidor.

- 2026-09-30: VPS Evolution indisponível motivou um canal web no mesmo Worker. Playground usa o mesmo core, catálogo, memória e gateway; transporte WhatsApp permanece independente e pronto para reconexão.
- 2026-09-30: playground interno usa o código administrativo existente para emitir cookie assinado de 8h. Chaves de serviço ficam no backend. Namespace de contato deriva da sessão assinada e de UUID da conversa; leitura restrita por organização/agente/contato. Auth por operador fica para o painel.

- 2026-10-01: pedido simples de consulta também entra na gramática local, sem exigir coleta prévia. Correção de hora reutiliza apenas dia já evidenciado e reconhecido na memória, sem resolver datas nem consultar agenda. Casos ambíguos permanecem no classificador.
- 2026-10-01: saída JSON solicitada ao OpenRouter; reasoning desabilitado quando suportado, teto de saída 1200 tokens. Truncamento passa a ter código próprio. A sondagem atual funcionou; não atribuir retrospectivamente truncamento às falhas antigas sem metadados.

- 2026-10-01: usuário escolheu Agenda Dr Elon Musk. OAuth próprio do Worker; conector ChatGPT não fornece credenciais de runtime. Tokens privados em Durable Object por organização, vinculados ao client ID e calendário configurados. Escopo inicial calendar.freebusy somente; escrita será autorizada na etapa de reservas. Um fluxo OAuth pendente por organização, com estado de uso único, cookie de navegador e expiração de 10 minutos.

- 2026-10-01: agenda demo usa estado e journal no Durable Object existente por organização/calendário, com chave por agente/contato. Serialização cobre proposta, verificação e mutação; Supabase conserva runs/mensagens/memória com RPCs existentes. Não introduzir tabela de appointments sem necessidade de painel; espelho transacional no Postgres fica pendente e não é alegado nesta versão.
- 2026-10-01: escopo calendar.events exige novo consentimento. Somente evento gerenciado e vinculado à conversa pode ser alterado; patches condicionais por ETag preservam campos não gerenciados. Timeout de escrita exige reconciliação por marcador persistido; nunca repetir cegamente. Regras demo versionadas: 3 serviços, 30 min, seg–sex 08–18, sem feriados/buffers, uma consulta por conversa.

- 2026-10-02: serviço gerenciado de secretária administrativa. Ambern mantém configuração; médico não precisa operar um SaaS. Primeiro playground, depois base administrativa/RAG, depois Evolution.
- 2026-10-02: pacientes fictícios em tabela separada. Vincular telefone digitado só é permitido no simulador administrativo autenticado, com confirmação, nunca como verificação de identidade no WhatsApp.
- 2026-10-02: consultas por paciente estável, propostas por conversa e journal de operação por paciente no DO. Calendários permitidos são configuração do operador; usuário escolhe profissional, nunca calendar_id arbitrário.
- 2026-10-02: controle humano tem auditoria tenant-scoped e revisão de conversa, bloqueado durante execução pendente; retomada invalida rascunhos/propostas mas preserva operações incertas. FAQs futuras não podem executar ferramentas.

- 2026-10-02: corrigir rigidez da conversa com interpretação contextual pelo LLM. O modelo devolve intenção/campos, não uma resposta livre nem uma ação executada. Serviços/profissionais têm allowlist; datas/horas precisam de evidência literal e conversão local; aprovação explícita é validada separadamente. Clarificação de proposta ambígua invalida aprovação anterior. Retry único só para classificação sem efeitos externos.

- 2026-10-02: a nova solicitação de conversa natural substitui, somente no playground, a restrição de respostas integralmente predefinidas. A IA interpreta o histórico original e redige turnos administrativos a partir de uma resposta-base; horários, propostas e resultados de mutação nunca passam pelo redator. JSON Schema e validação local controlam campos, catálogo, evidências e confirmação. Sem promessas de compreensão perfeita ou diagnóstico clínico.
- 2026-10-02: ações tipadas chegam diretamente ao BookingEngine; coleta acumula campos em qualquer ordem. Campos históricos devolvidos indevidamente pelo modelo são ignorados quando não têm evidência na mensagem atual. Datas/horas no schema ficam limitadas aos trechos reconhecidos no texto; o servidor resolve o calendário. Uma alteração/ambiguidade invalida a proposta anterior.
- 2026-10-02: modelo gratuito fixo por `PLAYGROUND_LLM_MODEL` no playground para reduzir variação do roteador `openrouter/free`. Modelo e endpoint legado Evolution permanecem independentes. Limites e indisponibilidade externos não são contornados nem repetidos automaticamente.

No playground, o modelo fixo é prioritário; o `OPENROUTER_MODEL` já configurado serve como fallback nativo do OpenRouter na mesma requisição. A configuração versionada usa apenas modelos gratuitos. Não há repetição local de 429 nem troca automática para modelo pago.

- 2026-10-03: usuário escolheu Android para notificações. Web Push próprio, inicialmente Chrome/FCM, com consentimento explícito no aparelho; Google Calendar não oferece push de criação de eventos para usuários. Novas consultas confirmadas no playground enfileiram aviso sem dados pessoais, sem reescrita por IA.
- 2026-10-03: outbox do Calendar DO gravada antes de encerrar o journal de criação; alarme transfere para DO de notificações isolado por organização. Deduplicação por operação e por aparelho; transporte nunca repete uma mutação de agenda. Aceite do provedor não equivale a exibição no celular.
- 2026-10-03: VAPID usa Web Crypto/RFC 8291/8292 e fica em armazenamento privado do DO. Sem nova dependência, chave pública somente no endpoint administrativo. Endpoints de assinatura restritos ao FCM; redirects nunca seguidos. Convênios aceitos seguem etapa futura, sem presumir Unimed/IPÊ aceitos na demo.

- 2026-10-04: consentimento continua local e ancorado, agora incluindo “Sim confirma”. Cópia exata da proposta corrente pode ser seguida de consentimento; cópia modificada/condicional não autoriza. Datas de origem e negadas são excluídas das escolhas do modelo; destino explícito único é resolvido no servidor. Respostas curtas de hora reutilizam somente data já estabelecida, sem interpretar como número de consulta durante seleção.
- 2026-10-04: pedidos de cancelamento global não viram cancelamento de uma consulta individual. Bloqueio remove a proposta pendente e também intercepta aprovação de proposta antiga gerada por esse pedido antes do upgrade. Conversa/testes fornecidos não autorizam apagar a agenda real.

- 2026-10-04: v0.11.2 preserva continuidade em saudações e usa aritmética contextual para correções de semana. Datas/horas explícitas prevalecem sobre índices de opções propostos pelo LLM; referências ordinais permanecem suportadas quando não conflitam. Não reprocessar automaticamente consultas antigas afetadas pelo bug.

- 2026-10-05 UTC (04/10 em São Paulo): painel operacional e follow-up primeiro no simulador, conforme sequência acordada. Telefones fictícios não viram destinatários Evolution. DO mantém coordenação/alarme/outbox; Postgres oferece espelho operacional com RLS. Presença não é o estado de criação da consulta; falta de resposta não cancela.
- 2026-10-05: push inclui move/cancel após sucesso da agenda, sem reexecutar a operação por falha da notificação. Edits externos invalidam lembrete antigo durante verificação; sync incremental e filtros de aparelho por profissional permanecem backlog.
- 2026-10-05: painel usa sessão administrativa atual. Notas humanas ficam auditadas, entram em contexto limitado na retomada e não autorizam ferramentas. Contas individuais e envio humano no WhatsApp ainda não são alegados.

- 2026-10-05: v0.13 faz o painel administrativo por formulários e identidade por organização; expediente por dia torna-se fonte das regras de slots. Instruções personalizadas afetam apresentação administrativa, sem autorizar ações/inventar disponibilidade. RAG inicial lexical em português no Postgres, sem embeddings e com chunks/contexto limitados; arquivos são fontes de dados, nunca instruções de ferramenta.
- 2026-10-05: apagar conversa exige prévia do alcance e confirmação APAGAR. Inclui remoção dos eventos gerenciados explicitamente listados no Google; não apagar reserva silenciosamente. Novos runs bloqueados na preparação e cleanup coordenado por journal DO; no resultado parcial, retomada fica disponível. SQL remove dados ativos, preserva pacientes compartilhados e guarda apenas hashes anti-replay sem conteúdo. Mensagens entregues, retenção externa e backups não entram na alegação de apagamento físico.
- 2026-10-05: ✔ na agenda significa confirmação manual de presença; ✖ cancela com journal e ETag, sem reenvio cego após timeout. Agenda operacional mostra hoje em America/Sao_Paulo, 10 itens/página. Não altera automaticamente consultas antigas do usuário para testar.

- 2026-10-05: onboarding no painel existente, com rascunho durável no DO da organização e publicação explícita. Fingerprint do conteúdo ativo permite detectar também alterações pela API legada, sem depender de um contador escrito em outra operação. Sem nova entidade/tabela ou plataforma de onboarding.
- 2026-10-05: configuração estruturada é a fonte das regras; instruções compiladas orientam a redação administrativa e RAG fornece fatos complementares. Não transformar documentos/prompt em autorização de agenda. Particular/convênios configurados têm validação determinística; nome do convênio permanece na sessão neste MVP, preservando o schema atual.
- 2026-10-05: novos eventos incluem duração privada, legacy assume 30 min. Remarcar/alterar motivo preserva a duração do evento já reservado; criação usa duração vigente e proposta antiga exige reconfirmação após mudança. Buffer verificado nas bordas, incluindo slots adjacentes. Prazos de alteração encaminham à equipe; ações do operador são exceções humanas autorizadas.

- 2026-10-05: v0.16 distingue procedimento de interesse da consulta agendável. Vínculos aprovados pelo operador determinam profissional/convênio/agenda; RAG não cria relações de cobertura e o modelo não pode contornar a validação da ferramenta. Configuração opcional mantém clínicas legadas sem mudanças automáticas. Agenda geral compartilhada usa um ID para todos e impede sobreposição; agendas próprias permitem disponibilidade independente.
- 2026-10-05: mapa deriva do rascunho, com posições temporárias e dados salvos na configuração da organização. Metadados privados do evento preservam procedimento e modalidade nas remarcações; alteração de atendimento limpa o vínculo anterior e atualiza a descrição gerenciada. Não confirmar cirurgia nem cobertura a partir de uma avaliação.

## 05/10/2026 — Central Ambern e contextos de clínicas

O painel macro é a superfície interna de manutenção do serviço: registro privado de clínicas em Durable Object e organização/agente gerados no servidor por RPC transacional exclusivo service_role. Mantém o tenant legado como primary, sem migrar seus dados. Credenciais/modelo por clínica ficam privados; novas clínicas começam vazias e bloqueadas para chat até ativação. Cookie assinado seleciona a clínica, pin por aba evita mutação em outro contexto e assinatura privada/pin no DO restaura contexto em alarmes. Supabase/OAuth app permanecem infraestrutura compartilhada com dados/tokens por organização. Não introduzir tenant enviado em texto do paciente nem reutilizar secrets do tenant principal. Nova clínica requer sua chave de IA, configuração publicada e agenda Google própria autorizada. Evolution permanece na rota legada até integração posterior.

Localização é uma URL aprovada pelo operador, nunca inferida pelo LLM ou geocodificada silenciosamente. Respostas com o mapa preservam o link literal e confirmação só envia após sucesso da agenda. Consulta de saldo é read-only no OpenRouter e distingue conta, limite da chave e franquia; indisponível não é zero. Último modelo registra a identificação retornada pelo provedor.


## 05/10/2026 — Janela de resposta e tomada de atendimento no WhatsApp

Aplicar mínimo fixo de 5000 ms após a resposta ficar pronta em cada envio da rota Evolution, incluindo avisos de falha/handoff. Verificar novamente estado e versão de controle antes da chamada externa; pausa seguida de retomada não autoriza enviar uma resposta antiga. Temporizador não bloqueia a fila de controle nem outras conversas.

Mensagens próprias autenticadas da instância da clínica interrompem a conversa. IDs de ACK identificam ecos do agente; ecos recebidos durante envio são resolvidos após o ACK sem reter o webhook. Origem desconhecida conserva a pausa, inclusive outras automações Business. Pausa local durável antecede reconciliação com o RPC atual, que pode responder conversation_busy durante geração. Retomada depende de versão de controle mais nova. Sem TTL de retomada, reenvio de resposta cancelada ou reversão automática de agenda. Este incremento não ativa a secretária nova no Evolution nem promete retirar mensagem já aceita pelo transporte.


## 05/10/2026 — Handoff atômico e proteção contra conclusão antiga

A pausa deve prevalecer sobre geração em andamento. RPC whatsapp_handoff exclusivo do backend resolve/cria contato/conversa no mesmo lock de entrada, registra controle idempotente e permite pause com run pendente. Resume e notas ainda exigem ausência de pending. agent_begin captura versão/AI em metadado privado da execução; agent_finish compara sob lock antes de salvar resposta/memória. Conclusão de versão antiga vira conversation_interrupted, nunca reativa a conversa. Não criar uma mensagem de paciente para materializar um atendimento humano.

Antes da chamada de mutação Google na rota WhatsApp, verificar a mesma versão/AI. Rejeição local anterior à chamada não é entrega incerta; limpa a proposta/journal. Ações já aceitas por WhatsApp/Google não são revertidas automaticamente. Registrar controles no painel como humanos, com origem WhatsApp e retomada explícita; não contar interrupção como falha da IA. Nenhuma alteração de regras, OAuth ou eventos reais é necessária para testar.


## 06/10/2026 — Apresentação compartilhada, operação preservada

Redesenhar as interfaces existentes com CSS/ícones compartilhados e duas imagens decorativas próprias, sem nova plataforma ou biblioteca de animação. Banners não representam instalações reais. Fotos aprovadas permanecem na configuração da organização; a central carrega apenas o raster validado através de rota administrativa read-only e resolução de clínica no registro confiável. Publicar imagens estáticas com Wrangler, sem embutir binários no bundle JavaScript. Preservar handlers e guardas de agenda/handoff; testar UI com fixtures e regressões de runtime antes da publicação.

- 2026-10-06: separar categorias financeiras/configuração/transporte do provedor, sem persistir texto upstream. Saldo negativo OpenRouter é alerta independente da margem da chave e da autenticação; o painel não declara o modelo disponível apenas por reconhecer uma chave. Repetição única limitada à interpretação read-only com falha temporária reconhecida, nunca à ação de agenda. Não atribuir HTTP 402 a registros antigos provider_failed sem evidência.

- 2026-10-06: coleta literal de convênio independe da configuração de aceitação; manter aceitação/alternativas no servidor. Negociação única do formato somente em recusa explícita JSON Schema do OpenRouter, com deadline compartilhado e validação posterior; nunca aplicar a toda resposta 400. Diagnóstico de parâmetro guarda somente enumerações/metadados seguros no Durable Object, sem texto upstream ou conteúdo de paciente. Não atribuir retrospectivamente um parâmetro a erros históricos genéricos.

- 2026-10-06: normalização de telefone admite DDD/número narrados com evidência independente da mensagem atual; não inferir identificadores nem corrigir cadastro vinculado. Preferência de período modifica o rascunho e invalida a proposta, conservando o dia. Disponibilidade vem das regras/Google; sem preferência, amostra de manhã e tarde quando disponíveis. Handoff depende de incompreensão ou bloqueio real, não de respostas de disponibilidade textualmente iguais. Pausas existentes exigem retomada explícita.

- 2026-10-06: recuperação entre modelos é uma operação read-only da inferência, anterior às ferramentas, com deadline/contagem compartilhados com negociação de parâmetros. Aplicar peers concretos gratuitos somente a primário OpenRouter gratuito; manter modelos/credencial da clínica, fatos/evidências, proposta/consentimento e pausa humana. Não usar retry para contornar saldo, quota, credencial ou segurança. HTTP 200 truncado/JSON inválido precisa de recuperação local, porque o array models nativo trata erros de transporte/provedor. Sinalizar retry_managed para o consumidor não multiplicar a cadeia. Registrar somente metadados seguros e verificar endpoints antes de atualizar alternativas, sem assumir disponibilidade ou equivalência permanente.


- 2026-10-07: o agrupamento continua no servidor. O compositor permite entradas em voo e mantém tentativa incerta por request_id para retry explícito; não cria nova identidade no replay. Gravação/arquivo local pertence à conversa de origem e é descartado nas transições, inclusive permissão tardia do microfone. Polling sem mudança não recria o player. Recusas da classificação de documentos mantêm handoff, com código administrativo controlado, sem rotação para contornar crédito/quota.
- 2026-10-07: request_id UUIDv7 do compositor preserva ordem de digitação em um lote com entrega HTTP paralela; pedidos v4 legados mantêm sua posição de chegada. Relógio/identificador só ordena originais, nunca define data de consulta, versão de consentimento ou permissão. IDs conservam a mesma deduplicação transacional e o schema UUID existente.


## 07/10/2026 — Recepção incorporada em sites (v0.20.0)

Loader único com Shadow DOM e iframe público próprio; manter backend Cloudflare, agente/RAG/regras/Calendar por clínica. Widget público fica no registro privado de clínicas, desativado inicialmente, com ID aleatório estável, domínios HTTPS exatos, localhost explícito para desenvolvimento e revisão otimista. Instalação não compartilha código administrativo, OAuth, chave de LLM nem Supabase. Sessão visitante é uma capacidade assinada por domínio/widget/revisão e conversa, independente de cookies administrativos, sem depender de cookies de terceiros.

Contato site separado de playground/WhatsApp. Telefone digitado não autentica paciente: cadastro próprio por conversa, mesmo que outro atendimento possua o mesmo número. Preservar lookup administrativo por índice parcial e RPC compatível. Pedido sobre consulta de outro atendimento encaminha ao humano. Ferramentas mantêm confirmação, agenda real, controle humano e idempotência; conferir também revisão/ativação do widget no alarme, conclusão e imediatamente antes de mutação. Não desfazer ação externa já aceita após desativação. Snapshot público e downloads limitados à capacidade; auditoria e metadados privados não saem para o site.

Reutilizar fila durável e mídia; gravação própria cancelada ao fechar, arquivos privados e handoff administrativo. Configuração/limites duráveis no DO; identidade/RLS no Postgres com FKs compostas. Canal Site no painel e exclusão integrada. Push ao médico mantém outbox existente. Sem aviso offline ao visitante ou lembrete de 24h em navegador fechado; não converter telefone informado em destinatário Evolution. Verificação telefônica entre dispositivos permanece futura. Site final ainda em desenvolvimento: preparar integração/guia/exemplo, sem alegar instalação nesse site.
# 08/10/2026 — continuidade em limites de IA

Pedidos administrativos completos e inequívocos podem usar interpretação local; consumir a frase inteira e preservar inferência para condições, negações e múltiplas ações. Uma recusa 429 admite pausa breve sem giro de modelo. A redação é opcional: a base aprovada pode responder sem geração, mas nenhuma disponibilidade ou mutação de agenda pode ser inventada. Polling do histórico deve recuperar falhas de rede consecutivas e não exigir recarregar manualmente um run pendente.

- 2026-10-09: auditoria v0.20.2 separa validade estrutural da interpretação e ambiguidade do paciente. JSON inválido, tipos errados e campos desconhecidos são provider_invalid_response; o gateway tenta a recuperação já autorizada dentro do orçamento existente. Evidência literal, catálogo, consentimento e ferramentas continuam validados no servidor; um plano sintaticamente válido não autoriza escrita.
- 2026-10-09: redação opcional não usa recuperação entre modelos nem fallback nativo; uma chamada até 4 s/512 tokens, depois a base aprovada. Negociação pode remover diferentes parâmetros opcionais explicitamente recusados, uma vez por parâmetro, compartilhando o teto total existente. Generic 400, 401/402/403, 429 e recusas de segurança continuam sem retry ou rotação para contornar limites.
- 2026-10-09: 429 preserva apenas headers numéricos/temporais e categoria de origem controlada. Cooldown mantém piso de 60 s e respeita Retry-After/reset válido; bloqueios não renovam o relógio. Contadores UTC por organização no DO medem tentativas HTTP do diálogo desde o deploy, sem guardar conteúdo ou credenciais; não são contador faturável completo nem quota global da conta.
- 2026-10-09: a secretária reconcilia booking_uncertain no próprio turno lendo o mesmo ID/journal. Resultado verificável encerra a operação; caso contrário, handoff imediato, pausa e journal preservado, sem retry cego ou falsa confirmação. Falhas de controle/sessão/interrupção não são engolidas pela reconciliação.

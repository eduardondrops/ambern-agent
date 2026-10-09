# v0.20.2 — auditoria de confiabilidade (09/10/2026)

- Auditoria read-only do histórico retido: 18 runs, 15 completed, duas falhas booking_uncertain e uma provider_rate_limited. Nenhum run pendente nem original preso na fila. Os metadados antigos não permitem atribuir o subtipo das falhas de agenda ou a origem do 429; nenhuma consulta real foi alterada. Relatório: docs/RELIABILITY_AUDIT.md.
- Credencial local reconhecida pelo OpenRouter: 0/1.000 requisições gratuitas usadas, saldo −US$ 0,200563. Roteiro LLM real com pacientes/agenda somente em memória terminou em 429 com origem não informada; não validado como conversa completa. Health público respondeu 0.20.1 antes da publicação, mas acesso administrativo local retornou 401: não afirmar que a chave do ambiente local é a mesma configurada em produção.
- Redação opcional limitada a uma chamada, 4 segundos e 512 tokens; falha retorna a base administrativa aprovada. Interpretação malformada é falha do provedor, com recuperação limitada antes de afetar a conversa, sem consumir clarificações do paciente. Recusas distintas de formato/reasoning podem ser ajustadas dentro do teto de tentativas existente.
- Resultado incerto do Google é conferido pelo mesmo ID no próprio turno, sem repetir a escrita. Se não for verificável, handoff imediato e journal preservado. Replay não faz nova mutação. Diagnóstico registra fase/status/campos controlados, nunca valores de pacientes ou IDs de eventos.
- Origem do 429 platform/upstream/unknown e Retry-After/reset sanitizados; cooldown durável respeita o prazo sem renová-lo em tentativas bloqueadas. Integrações mostra contadores UTC de chamadas do diálogo, separados por interpretação/redação e bloqueios; não representam todas as chamadas faturáveis do OpenRouter.
- Validação: 303 testes, lint/typecheck/build, bundle Wrangler e regressões Workerd da fila, widget e secretária com onboarding/procedimentos/agenda operacional aprovados com upstreams simulados. npm audit de dependências de produção sem vulnerabilidades; advisor de segurança Supabase sem alertas. Sete FKs sem índice têm aviso informativo de desempenho, sem evidência de relação com esses erros e sem alteração de schema neste patch.
- Publicação será conferida pelo CI e health público. Atendimento natural com credencial/modelo efetivos de produção, agenda Google de teste e aparelhos reais ainda exige validação; não declarar prontidão comercial com base no health ou nos mocks.

# v0.20.1 — início de conversa e atualização do histórico (08/10/2026)

- Diagnóstico real read-only: tentativa das 16:01 em São Paulo terminou em 13 segundos com provider_rate_limited; o run e o original estavam failed, sem linha queued/processing. O aviso da captura era um estado intermediário. Histórico, memória, configurações, chave e modelo existentes preservados.
- Pedidos claros, inclusive “Boa tarde gostaria de marcar uma consulta”, saudação + mensagens agrupadas, nome/cadastro, serviço, data/hora, remarcação e cancelamento simples seguem interpretação local com a frase inteira validada. Condições, negações, pedidos compostos e ambiguidade continuam com inferência; não descartar detalhes nem adivinhar horários. Agenda mantém consulta real de disponibilidade, escopo do paciente e confirmação explícita por operação.
- Uma recusa real 429 pausa novas chamadas de linguagem por um minuto por clínica, incluindo reinício do wrapper. Não prolongar o prazo em tentativas bloqueadas nem trocar modelos para contornar limite. Redação opcional usa a base aprovada quando o provedor recusa; interpretação ambígua conserva o erro específico. Isso não aumenta a quota do OpenRouter.
- Playground mostra execução pendente como progresso neutro com atualização automática. Poll inclui runs pendentes mesmo sem inbox e sobrevive a falhas de rede consecutivas; callbacks de outra clínica/conversa não continuam. Histórico concluído/falho substitui o estado de processamento.
- Validação: 292 testes, lint/typecheck/build e bundle Wrangler aprovados. Testes com todas as chamadas recusadas por limite cobrem cadastro → proposta → confirmação → remarcação → confirmação → cancelamento → confirmação, sem mutação antes do consentimento. Workerd reproduz a frase da captura pela fila real até a secretária, resposta concluída e cooldown compartilhado no canal site, com provedores externos simulados. Não houve alteração de consulta real nem envio WhatsApp; inferência complexa real continua sujeita ao limite identificado.

# v0.20.0 — widget de recepção para sites (07/10/2026)

- Publicado na main pelo PR #10, commit 83f54e2a3ea003f4fed65159d52340865b4e3b06. CI, Workers Builds e smoke público /health aprovados. A conferência de produção também verifica, apenas por GET, o loader, guia público e exemplo React. Prévia com conversa/agenda reais não foi ativada; integração permanece desativada até cadastrar o domínio e habilitar no painel.
- Smoke de arquivos públicos segue redirecionamento canônico de HTML, como o navegador; exige resposta final no mesmo Worker, MIME e conteúdo previstos. Esse teste usa somente GET sem cookie/credencial, nunca ativa o widget nem testa uma consulta real.
- Loader por script com bolinha, janela responsiva/isolada, foco/Escape, fechamento sem perder a conversa e montagem única. Mesmo agente, configuração clínica, RAG e ferramentas Google. Texto sequencial, áudio e anexos pela fila existente; microfone exige consentimento/delegação e cancela ao fechar.
- Painel → Integrações → Chat no seu site: domínios HTTPS exatos/localhost explícito, ativação, cor/lado, código copiável e prévia. Integração nova começa desativada. Guia pronto para outra IA, cópia pública em /widget/integration.html (repositório privado) e exemplo React em docs/WIDGET_INTEGRATION.md e examples/widget/AmbernChat.tsx.
- Sessão de visitante assinada, independente do acesso administrativo e de cookies de terceiros; 24h, por domínio/clínica/conversa. Namespace Site no painel/clientes. Telefone não verificado não permite recuperar dados/consultas de outro canal. Cadastro próprio por conversa; agendamento, motivo, remarcação e cancelamento das próprias consultas preservam confirmação e resultado real. Pedidos externos ao vínculo encaminham à equipe.
- Proteções: rate limit durável por integração/IP; origem e frame-ancestors; postMessage com source/origin exatos; nenhuma chave no site; snapshot reduzido e download privado por visitante. Revisão/ativação verificadas na fila, conclusão e antes da mutação; desativação interrompe trabalho ainda não despachado, sem reverter operação externa já aceita. Pausa humana e exclusão operacional preservadas.
- Migration aplicada e sincronizada como 20261007224116_website_widget. Teste transacional real com service_role/authenticated/anon aprovado: telefones repetidos não unem visitantes nem cadastro administrativo, replay, tenant/agent, RLS, diretório Site, exclusão e tombstone. Advisor de segurança sem alertas. Nenhum dado persistiu desse teste.
- Validação local: 287 testes da suíte completa, lint/typecheck/build, Wrangler e onze regressões Workerd existentes aprovados. Novo Workerd cobre sessão/configuração, fila real até a secretária, histórico independente, PDF privado/handoff e revogação de sessão/fila, com provedores simulados. Fluxo de marcação, remarcação, motivo e cancelamento próprio testado com calendário simulado. Não alegar criação de evento real ou reconhecimento real de documento nessa validação.
- Site final ainda em desenvolvimento, conforme resposta do usuário. Integração preparada; instalação e confirmação em seu domínio dependerão do endereço e do código copiado do painel. Push ao médico reutiliza a configuração existente. Notificação offline/lembrete de 24h ao visitante do site permanecem desativados. WhatsApp/Evolution não foi alterado para ativar a secretária nova.

# v0.19.1 — validação multimodal e estabilidade do compositor (07/10/2026)

- Validação autenticada na versão publicada: três originais → um run; áudio WAV sintético → transcrição real no Workers AI e resposta administrativa em português. Download de áudio, PDF e PNG autenticado, privado e com o MIME esperado. Os quatro contatos fictícios apareceram na página de clientes. Não houve criação/alteração de consulta nem envio WhatsApp.
- PDFs/imagens de teste foram salvos e encaminhados ao humano. A classificação OpenRouter foi recusada (`media_unavailable`); a categoria não foi validada como reconhecimento real. Esta revisão conserva o código controlado de 401/402/403/429 para o operador distinguir credencial, saldo, acesso e limite, sem persistir texto upstream e sem girar modelos para contornar quota.
- Compositor permite até seis envios em voo; UUIDv7 ordena o texto pela digitação quando HTTP chega fora de ordem, com compatibilidade v4 e sem alteração de schema. Identificadores não autorizam ações nem definem datas da consulta. texto/arquivo capturados por tentativa. Resposta incerta oferece retry explícito com o mesmo request_id, preservando o original e deduplicação. Mudança de conversa não permite que retorno antigo sobrescreva a mensagem nova.
- Troca de conversa, saída e pausa cancelam gravações/anexos locais. Permissão de microfone resolvida depois da troca encerra o stream sem enviar à conversa nova. Cada callback captura seu próprio recorder/stream.
- Histórico idêntico não recria bolhas/player nem força scroll a cada consulta; histórico novo preserva posição de quem está lendo. Respostas de consultas antigas da interface não substituem um snapshot mais recente.
- Validação: 273 testes aprovados, incluindo burst com respostas fora de ordem, retry de envio incerto, cancelamento de permissão de microfone, preservação do DOM/scroll e recusa financeira/quota de mídia. Verificação do bundle e regressão Workerd de fila privada. UI autenticada do navegador desta sessão não foi utilizada; validação real foi pela API autorizada, com fixtures descartáveis.
- Limpeza real concluída: os quatro contatos de teste foram removidos pelo fluxo operacional, sem pacientes/consultas associadas. Supabase Storage confirmou zero arquivos restantes desses testes; a base voltou aos seis contatos anteriores.
- O fluxo completo segue no playground. Fotos dependem de nova mensagem WhatsApp/Evolution e ainda não têm validação física. Não alterar regras, chave, OAuth, atendimentos reais ou ativação do novo fluxo Evolution neste incremento.

# v0.19.0 — entrada multimodal, clientes e acompanhamento (07/10/2026)

- Implementado no playground: fila durável por conversa, pausa de 5 s e teto de 20 s, originais ordenados, transcrição de áudio por Workers AI, gravador de até 90 s, anexos de até 6 MB, reconhecimento restrito de categoria e encaminhamento humano. Correções durante geração invalidam a resposta antes da alteração da agenda. A escrita iniciada após verificação de consentimento é reconciliada, sem repetir POST.
- Documentos/recibos não validam pagamento nem geram interpretação médica. Originais e transcrições aparecem no painel. Arquivos privados no Supabase Storage e exclusão integrada com fila, memória e banco. Anexos de pacientes não entram no RAG da clínica.
- Base de clientes por clínica/canal, telefone, nome disponível, foto opcional obtida em novas mensagens WhatsApp, contagem total/ativos no mês/7 dias e histórico de presença/consultas. Registro explícito de atendimento realizado; regra de retorno de 1–24 meses, padrão 6, ativada por cliente. Fila para revisão, copiar convite e registrar contato. Sem disparo automático de retorno.
- Calendar: distinguir autenticação, recusa 400/422 e resultado incerto; diagnóstico seguro no painel; propriedades ausentes omitidas em INSERT e mantidas como null em PATCH para limpeza. Timeout após escrita consulta o mesmo ID; não repete a mutação. CREATE antigo, ausente da agenda primária inalterada e expirado, exige nova proposta e consentimento.
- Migrações aplicadas: 20261007185410_conversation_inbox_media e 20261007185608_client_directory_recall. Teste transacional real com service_role/authenticated/anon passou; isolamento, versão, ponto de gravação, retorno, exclusão e tombstone. Advisor de segurança sem alertas em 07/10/2026.
- Validação: testes de TypeScript/Node, lint, bundle Workers e fluxos Workerd com provedores simulados. Áudio real, foto de perfil real e OCR de documentos reais ainda precisam de validação após publicar; não são marcos E2E reais concluídos.
- Limite de canal: este novo fluxo multimodal/agrupamento é do playground. Evolution conserva o atendimento existente e a janela de intervenção de 5 s; recebimentos de mídia sem transcrição ativa encaminham ao humano e capturam o contato. A ativação da secretária completa/mídia agrupada no WhatsApp permanece para a fase de validação do canal.
- A captura de Denise mostrou booking_uncertain; não havia evento na agenda consultada nem registro operacional. O código antigo não guardava o status HTTP dessa escrita; a causa exata passada não pôde ser comprovada. Não foi recriada consulta de paciente em produção para investigar.

# Status — v0.18.4 — 06/10/2026 UTC

## Recuperação entre modelos no playground

- Inspeção read-only em agent_runs confirmou provider_request_invalid às 22:45:13 UTC e provider_truncated_response às 22:45:32 UTC, depois do smoke da v0.18.3. O primeiro código não identifica retrospectivamente qual parâmetro foi recusado. Capturas indisponíveis e ambiente local offline; diagnóstico feito por metadados/código, sem ler dados clínicos nem alterar conversa/agenda.
- OpenRouter já recebia models com o modelo principal e openrouter/free. Uma resposta HTTP 200 cortada (finish_reason length), vazia ou com JSON inválido chegava como falha sem recuperação. A nova cadeia preserva esse roteamento inicial e tenta modelos concretos gratuitos antes de devolver falha ao paciente, sem replay do modelo que já falhou, inclusive quando foi selecionado pelo roteador.
- Para primários OpenRouter gratuitos: Gemma 4 31B e Gemma 4 26B A4B; endpoints públicos verificados em 06/10, ambos gratuitos e com response_format (sem structured_outputs listado). Alternativas usam json_object com instrução do esquema e permanecem sujeitas à interpretação/evidências no servidor. Não prometer equivalência de qualidade sem avaliação real. Modelo pago/OpenAI não ganha essa cadeia automaticamente. Credencial usada em todas as tentativas é a da clínica resolvida pelo backend.
- Até quatro HTTP por completion, incluindo no máximo um ajuste de compatibilidade, duas alternativas e deadline total de 30s/per-attempt de 12s. Primário conserva 1200 max_tokens; alternativas usam 2048. Recuperar truncamento/JSON sintaticamente inválido, transporte/timeout, endpoint indisponível e falha temporária. Compatibilidade restrita a recusa explícita 400/422 de formato ou reasoning/temperature opcional. Não repetir crédito, saldo, quota 429, chave, acesso, bloqueio de segurança, input inválido genérico ou parâmetro sem ajuste controlado.
- retry_managed impede multiplicar a cadeia no retry externo de interpretação. Troca acontece antes das ferramentas. Consentimento/evidências, isolamento, agenda/OAuth, idempotência e pausa humana continuam no servidor. Redação administrativa pode retornar a base existente se falhar; propostas e resultados da agenda não passam por reescrita generativa.
- Última recuperação salva somente tentativas, modelo, categoria anterior, data e flags controladas no Durable Object da clínica. Permanece disponível após sucesso ordinário posterior. Integrações exibe cadeia e registro, além da última recusa. Não salvar corpo upstream, prompt, resposta ou chave em diagnóstico.
- Validação aprovada: 259 testes, lint/typecheck, bundle Wrangler e todas as regressões Workerd em GitHub Actions no head 2dedcdef55dce4f3a7f99ab32299ef2c4415a4b9. Workerd injetou truncamento no fluxo natural autenticado, recuperou pelo modelo concreto e percorreu cadastro, criação, mudança de motivo, remarcação e cancelamento sem duplicar mutações. Serviços externos simulados. PR #7 integrado em fbf67d8e2e45d2909fbf25e93f2cd57cb4d0cf38; CI principal 112546089555 e Workers Builds 112546251324 aprovados. Job público read-only 112546549692 confirmou /health 0.18.4 às 23:09:18 UTC (20:09:18 em São Paulo). Prévia do branch falhou sem causa detalhada no conector, como nas releases anteriores; produção principal confirmada. Ainda falta conferir inferência/agenda reais no navegador do operador: saúde pública e upstreams simulados não provam qualidade conversacional dos peers. Nenhuma consulta real criada/alterada/cancelada para testar; nenhuma chave, OAuth, configuração da clínica ou pausa humana modificada.

# Status — v0.18.3 — 06/10/2026 UTC

## Telefone narrado e disponibilidade por período

- O exemplo informado concluiu os runs sem erro de provedor e terminou com a conversa em handoff/AI desativada. A inspeção do código identificou normalização de telefone restrita à sequência numérica/prefixos curtos; um valor normalizado pelo modelo também podia ser descartado por exigir literalidade dos dígitos contíguos. Consultas sem período mostravam somente os seis primeiros slots, e respostas textualmente iguais eram contadas como falha.
- DDD/número rotulados e nome+telefone em uma frase administrativa inequívoca são coletados localmente. Extração contextual aceita número normalizado somente se compatível com uma evidência única da mensagem atual; CPF, número negado/antigo e múltiplas alternativas não autorizam vinculação. O prefixo interno 55 continua padronizado. Não modificar dados de paciente já vinculado automaticamente.
- Perguntas curtas de manhã/tarde são preferências do rascunho atual, sem depender do modelo. Mantêm data/profissional, inclusive ao abandonar uma proposta com horário; a confirmação anterior é invalidada. Intervalos livres são calculados com regras/ocupação antes da seleção de seis opções. Sem preferência, mostrar manhã e tarde quando ambas tiverem vagas; período sem vagas tem resposta específica e permite trocar período/data.
- Handoff por baixa compreensão continua ativo após duas clarificações ou tentativas realmente não resolvidas. A igualdade do texto de uma resposta válida de disponibilidade não é uma falha. Pausa humana/automática existente não é removida pelo upgrade: usar Retomar IA no painel.
- Regressões adicionadas para coleta combinada, evidência/ambiguidade, sequência de 09/10 com perguntas de tarde, expediente apenas de manhã, tarde ocupada, escolha por ordinal, troca de período após proposta, remarcação e consentimento. Adicionado percurso Workerd autenticado com OAuth/Supabase/Google simulados. Validação aprovada em GitHub Actions: 242 testes, lint/typecheck, bundle Wrangler e todas as regressões Workerd, com serviços externos simulados. O percurso autenticado confirmou DDD/nome narrados, período à tarde no dia escolhido, três consultas de disponibilidade sem handoff e criação somente após consentimento. PR #6 integrado em 7fe8f1ebff12dd183fa4447fe01632c0e50f7b39; CI principal e Workers Builds aprovados. Smoke público read-only confirmou /health 0.18.3 às 21:58:51 UTC (18:58:51 em São Paulo). Prévia do branch recusada como nas releases anteriores, sem causa detalhada disponível no conector; produção principal confirmada. Ambiente local offline; ainda falta conferir o percurso com modelo/agenda reais no navegador do operador. Nenhuma mutation em consulta real nem alteração de configuração, OAuth, credencial ou estado da conversa pausada.

# Status — v0.18.2 — 06/10/2026 UTC

## Convênio e compatibilidade da chamada de IA

- Investigação read-only confirmou provider_request_invalid às 15:45 UTC após a declaração “Tenho convênio IPe” fornecida pelo operador. Esse código cobre HTTP 400/422; a versão anterior não guardava o parâmetro, portanto não comprova retrospectivamente que JSON Schema causou aquela recusa.
- Corrigida a coleta local: uma declaração explícita com convênio/plano é dado administrativo mesmo sem lista de aceitação. Alias conhecido é canonicalizado; aceitação e alternativas permanecem nas regras da clínica. Não interpretar “tenho alergia”/“tenho dor” como convênio. Frases compostas/ambíguas continuam na interpretação contextual.
- Gateway negocia uma única vez json_schema → json_object exclusivamente em OpenRouter e em 400/422 com recusa explícita do formato/esquema. Mantidos deadline total, modelos configurados, credencial, limites, evidências/validação no servidor, consentimento e execução das ferramentas. Crédito, segurança, tokens e parâmetro alheio não habilitam essa negociação.
- Última recusa armazena apenas categoria, data, HTTP, parâmetro de uma enumeração, formato e nome de esquema controlado. Sem resposta upstream, conteúdo de paciente ou chave; exibida no diagnóstico administrativo e limpa após chamada bem-sucedida. Falha desse registro auxiliar não altera o resultado da IA.
- Nenhuma alteração de saldo, chave, modelo ativo, dados da clínica, esquema ou consulta real. Validação em GitHub Actions aprovada: 232 testes, lint/typecheck, bundle Wrangler e todas as regressões Workerd, com serviços externos simulados. O teste reproduziu a sequência do print, preservou nome/telefone e chegou ao motivo sem chamada ao modelo ou escrita na agenda. PR #5 integrado em b616153d3349c605811a0f775c53c9bd5ad92934; CI principal e Workers Builds aprovados, smoke público read-only confirmou /health 0.18.2. Prévia do branch recusada como nas releases anteriores, sem causa detalhada disponível pelo conector; produção principal confirmada. Ambiente local offline; a compatibilidade da inferência real e a continuação da conversa do operador ainda precisam ser verificadas.

# Status — v0.18.1 — 06/10/2026 UTC

## Diagnóstico de recusas de IA

- Investigação read-only encontrou provider_failed às 15:04 UTC. O operador informou saldo OpenRouter de −US$ 0,2006 e margem da chave de US$ 0,10. Saldo negativo pode impedir modelos gratuitos segundo a documentação oficial; o HTTP original foi descartado pela versão anterior, portanto não é possível confirmar retrospectivamente 402 naquela chamada.
- Gateway distingue 401/402/403/400/404/408/422/429/500/502/503/504, inclusive envelope de erro sob HTTP 200. Metadado limit_source de 402 separa limite da chave e orçamento simultâneo. Somente categorias controladas são persistidas; corpos do provedor, credenciais e prompts não são registrados.
- Interpretação repete uma única falha temporária (rede, timeout, indisponibilidade); crédito, chave, configuração e limite simultâneo não são repetidos imediatamente. Operações de agenda continuam fora dessa repetição.
- Playground/painel têm mensagens específicas; Integrações alerta saldo negativo e explica a margem da chave. WhatsApp legado dá aviso de equipe para recusas financeiras/configuração, sem divulgar valores ao paciente.
- Nenhuma alteração de chave, modelo, saldo, RAG, esquema ou consulta real. Validação em GitHub Actions aprovada: 221 testes, lint/typecheck, bundle Wrangler e todas as regressões Workerd (serviços externos simulados). PR #4 integrado na main em a48dc6a6202ee5894bf87bc874149ab61e9ecb4c; CI principal e Workers Builds aprovados, smoke read-only público confirmou /health 0.18.1. Execução local indisponível nesta sessão; não houve validação de inferência real após recarga. O restabelecimento das chamadas reais depende da regularização da conta pelo operador.

# Status — v0.18.0 — 06/10/2026 UTC

## Identidade visual e experiência de operação

- Central de clínicas, painel operacional e playground com tokens/ícones compartilhados, cards reformulados, banners fotográficos/abstratos próprios e composição responsiva. Fotos aprovadas da clínica carregadas sob sessão administrativa; sem foto, iniciais. Retorno ao clique, estados de processamento e foco de teclado, com respeito a redução de movimento.
- Playground prioriza memória e controle humano; marcação, remarcação, cancelamento, RAG, contexto por clínica e regras de handoff preservados. Nenhuma migration, alteração de credencial/configuração ativa, mudança de OAuth ou ação em eventos/mensagens reais para testar.
- Validação local: 211 testes, lint/typecheck, build e Wrangler dry-run aprovados. Workerd de central multi-clínica, playground/agenda e webhook/handoff aprovado com upstreams simulados. Navegador Chromium em 1440, 768 e 390 px: busca/modal/navegação, painel lateral, resizer, agenda paginada, chat/memória/pausa/retomada e retorno animado; capturas inspecionadas, sem erro JavaScript ou overflow nos percursos. Limites: APIs de navegador simuladas, sem entrega física WhatsApp/Android. Publicado pelo PR #3 no commit 6be4c036447103a1ae0aef4e4e7659d357d47bb8. CI principal, Workers Builds de produção e smoke público concluídos com sucesso; /health confirmou 0.18.0. Os dois WebP são servidos em produção e as três interfaces autenticadas foram carregadas em Chromium, sem erro JavaScript ou overflow. Conferência read-only antes/depois preservou o fingerprint dc680ade47729e507b7747f2cccfe32aaa686b77b8c7bb060475495ccb0b2b0b, um profissional, um documento RAG, rascunho existente e Google conectado com edição. Nenhuma mutação operacional foi enviada no navegador de produção. Build de prévia recusado, como nas releases anteriores; a publicação principal foi confirmada. Assets finais e prompts em docs/UI_DESIGN.md.

# Status — v0.17.2 — 05/10/2026 UTC

## Intervenção humana durante a execução

- RPC service-only whatsapp_handoff pausa/cria a conversa de forma atômica, sem mensagens fictícias, inclusive com run pendente. Captura de versão/AI no início do run impede conclusão antiga de alterar pausa, histórico de resposta ou memória. Pausa manual permitida durante processamento; retomada/nota continuam bloqueadas enquanto houver execução pendente.
- Replays de intervenções já retomadas não prendem o controle local. Mantidos: mínimo de 5 segundos, fila por conversa, durabilidade, filtro de ecos e retomada explícita. Antes de mutar agenda WhatsApp, o adaptador revalida AI/versão; interrupção anterior ao envio descarta o journal de proposta sem declarar operação incerta.
- Painel identifica intervenção pelo WhatsApp e oferece Retomar IA. Cancelamento de execução é mostrado como atendimento humano, sem inflar falhas do provedor.
- Migration criada pela CLI no runner de CI e sincronizada com versão remota 20261005234720_whatsapp_handoff_guard. Teste real reproduzível com rollback, roles service_role/authenticated/anon, isolamento, replay, run pendente, bloqueio de resposta/memória antiga e retomada aprovado. Advisor de segurança sem alertas. Sem fixture persistida ou alteração de consulta real.
- Validação em GitHub Actions aprovada: 210 testes, lint/typecheck, bundle Wrangler e todas as regressões Workerd. O runtime manteve o LLM pendente, recebeu intervenção e confirmou pausa antes de liberar a geração, sem envio ou reativação; também percorreu intervenção antes da primeira mensagem, ecos, replay, retomada e isolamento. PR #2 integrado na main em f95aad2e2b4b1b0feb4202ef11ec11c7ea9596b4. CI principal, Workers Builds e smoke read-only público concluídos com sucesso; /health confirmou 0.17.2. Teste físico de envio pelo WhatsApp da clínica ainda depende da versão/configuração da Evolution; outras automações concorrentes devem ser desativadas. Não retira mensagens nem desfaz operações externas já aceitas. Novo fluxo completo de secretária e Evolution por clínica permanecem etapas separadas.

# Status — v0.17.1 — 05/10/2026 UTC

## Espera e intervenção no WhatsApp

- Mínimo fixo de 5 segundos após a resposta ficar pronta em cada envio Evolution, incluindo erro/handoff; revalidação de estado/versão e bloqueio em falha de banco. Pausa/retomada invalida a resposta antiga.
- Eventos próprios autenticados da instância interrompem apenas a conversa correspondente, fora da fila de geração. Pausa local durável, auditoria no Supabase reconciliada após run pendente e retomada explícita no painel. Identificação de ecos por ACK e tratamento da corrida entre webhook e ACK; IDs limitados, sem conteúdo.
- Cancelamento terminal impede reenvio após reinício/duplicata. Exclusão limpa os novos controles/IDs. Nenhuma migration ou alteração de configuração da clínica/Google foi necessária.
- Validação em GitHub Actions: 206 testes aprovados, lint/typecheck, pacote Wrangler (cf:check) e todas as regressões Workerd, incluindo medida real da espera e intervenção. PR #1 integrado na main em 64f0a637179308e37651c3581e8a9380426691bb; CI principal e Workers Builds concluídos com sucesso. Smoke público read-only confirmou ambern-agent 0.17.1 no /health. Builds de prévia foram recusados, sem impedir a publicação principal. Nenhuma mensagem foi enviada a pacientes nem evento real alterado para testar. Conferência read-only do banco confirmou campos de controle e execução do RPC apenas pelo backend. Ainda requer teste físico de intervenção na versão instalada da Evolution. Playground mantém o tempo atual, secretária completa e novas clínicas Evolution seguem pendentes.
- Outras automações do WhatsApp Business podem acionar a pausa; desligar respostas concorrentes no teste. A espera não retira texto já aceito pelo WhatsApp nem desfaz operação de agenda confirmada. Resposta gerada no histórico não equivale a entrega; entrega cancelada fica no marcador privado do DO.

# Status — v0.17.0 — 05/10/2026 UTC

## Central de clínicas, localização e diagnóstico de IA

- `/agencias`: criar clínica em preparação, editar nome/modelo/chave própria/agenda base, abrir o painel e ativar após cadastro publicado e autorização Google com edição. Registro privado em Durable Object; criação atômica/idempotente de organização/agente no Supabase por RPC exclusivo service_role.
- Contexto selecionado por cookie assinado; IDs de organização/agente são gerados no servidor. Cada clínica usa seu DO de configuração/OAuth/agenda, pacientes/conversas/RAG no Supabase com escopo próprio e fila de notificações própria. Novas clínicas não herdam credenciais ou perfil de demonstração da clínica principal. A clínica existente mantém seus IDs, conteúdo, OAuth e ambiente. Abas antigas enviam o contexto carregado e são bloqueadas quando a seleção mudou; não podem agir sobre outra clínica. Alarmes restauram o contexto do DO.
- API keys ficam no armazenamento privado do servidor e não voltam em respostas públicas, HTML ou armazenamento do navegador. A central reutiliza o acesso administrativo Ambern; não representa contas individuais/ACLs por operador nem portal público de pacientes. Configuração de Evolution para novas clínicas e ativação do novo fluxo WhatsApp seguem pendentes.
- Localização HTTPS Google Maps/Apple Maps/Waze validada, referência e preferência de envio na confirmação. Perguntas de endereço usam dados cadastrados; sem link o agente informa a pendência. URL é enviada literalmente sem reescrita generativa, clicável no playground e incluída em novos eventos/edições de calendário. Confirmação inicial inclui o mapa somente após sucesso da reserva; sem geocodificação ou endereço inferido.
- Diagnóstico OpenRouter autenticado consulta `/key` e `/credits`, separa saldo de conta, limite/restante da chave, franquia gratuita quando informada e modelos configurado/fallback/último retornado. Sem chat completion para verificar saldo, sem exposição de rótulo/chave/erro bruto; resposta sem saldo é desconhecida, nunca zero presumido. Nenhum saldo positivo garante capacidade de um modelo gratuito. Modelo efetivo passa a ser registrado a partir desta versão.
- Push de cancelamento/handoff abre a clínica correta via central. Desativar avisos remove somente a inscrição da clínica selecionada, preservando a assinatura do navegador para outras clínicas.
- Validação local: 191 testes, lint/typecheck e bundle; Workerd com duas clínicas percorreu criação/replay, configuração, OAuth, ativação, localização, diagnóstico, RAG com escopo, bloqueio de abas e preservação da principal. APIs externas simuladas. Regressões Workerd de procedimentos/onboarding/agenda, notificações, playground e webhook aprovadas. Migration remota `20261005214737_agency_provisioning`, histórico local sincronizado, teste real service_role/authenticated/anon com rollback e advisor de segurança sem alertas. Nenhuma clínica fictícia ou evento de teste persistido na produção. Publicado no commit 1d3f3a9: CI e Workers Builds concluídos com sucesso; health confirmou 0.17.0. Verificação autenticada real de onboarding/knowledge/Google e da central/diagnóstico retornou 200. Configuração ativa preservou o hash dc680ade47729e507b7747f2cccfe32aaa686b77b8c7bb060475495ccb0b2b0b; um profissional, dois atendimentos, um arquivo RAG, rascunho existente e Google conectado com edição preservados. Apenas a clínica legada consta na central. OpenRouter reconheceu a chave e retornou saldo/franquia; nenhuma completion foi enviada. URL pública /agencias e tela de acesso conferidas no navegador, sem inspeção visual autenticada. Não houve alterações de eventos reais ou entrega em Android físico.

# Status — v0.16.0 — 05/10/2026 UTC

## Procedimentos e mapa operacional da clínica

- Catálogo opcional: nome/aliases, descrição administrativa, consulta de avaliação e vínculos por profissional. Pagamento herda regras gerais ou usa lista específica de convênios/particular. Revisão impede nomes/aliases duplicados, referências ausentes, avaliações incompatíveis, expediente insuficiente e convênios fora da lista. Rascunho e aplicação explícita existentes foram preservados.
- Etapa Atendimentos tem editor por escolhas e mapa com Clínica, Médicos, Procedimentos, Convênios e Agenda. Busca, filtros, zoom, pan, arraste, seleção e lista acessível. Vínculos persistidos por organização; posições visuais temporárias. Uma agenda geral compartilhada aparece uma vez no grafo e bloqueia conflitos para todos os profissionais vinculados.
- Pergunta literal sobre procedimento informa somente profissionais cadastrados e oferece avaliação. Interesse durável permite “sim” iniciar coleta sem reservar. Ferramenta de agenda também valida procedimento/profissional/modalidade e revalida propostas após mudanças de catálogo. RAG complementa fatos; não define vínculos, cobertura nem autorização. O catálogo inteiro não é acrescentado ao prompt a cada turno.
- Novos eventos gerenciados carregam procedimento, nome e modalidade em metadados privados; descrição administrativa e painel identificam avaliação, profissional e pagamento. Remarcação preserva contexto; troca de atendimento limpa o procedimento anterior com PATCH null. Pergunta intercalada sobre outro procedimento exige reapresentação da proposta antes de consentimento. Consultas antigas continuam legíveis.
- Configuração ativa, profissionais, OAuth, documentos e eventos reais não foram modificados para testar. Nenhum exemplo de rinoplastia ou profissional fictício foi cadastrado na produção. Não houve nova migration, secret ou ativação automática na Evolution.
- Validação local: 180 testes, lint/typecheck/build e bundle Cloudflare aprovados. Workerd com upstreams simulados validou publicação do catálogo → pergunta de procedimento → coleta → avaliação de 60 min → metadados Google → alteração de motivo → remarcação → cancelamento; regressão de múltiplas agendas também aprovada. Testes de interface com DOM simulado exercitam editor, rascunho, revisão/aplicação, grafo, busca/filtros/zoom e escape. Publicado no commit 6f8af088: GitHub CI e Workers Builds concluídos com sucesso; health confirmou 0.16.0. APIs administrativas onboarding/knowledge/calendar retornaram 200. Fingerprint da configuração ativa idêntico antes/depois, com um profissional, dois atendimentos, um documento RAG, nenhum procedimento ou rascunho e Google conectado com edição. Não houve criação de rascunhos nem eventos reais. A conferência remota foi somente de leitura, além de login/logout de teste; inspeção visual autenticada e agenda real não são alegadas.

# Status — v0.15.0 — 05/10/2026 UTC

## Cadastro guiado da clínica e regras operacionais

- Cinco etapas mais revisão em Clínica e regras. Identidade/tom, equipe/Google/expediente, serviços/duração/preços/pagamento, limites de agenda/encaminhamento/lembrete e FAQs/RAG. As instruções administrativas são compiladas das escolhas; prompt avançado anterior é preservado.
- Rascunho no DO privado da organização, separado da configuração ativa, recuperável após reload. Autosave e botão manual; revisão mostra pendências e resumo. Fingerprint da configuração e revisão do rascunho bloqueiam sobrescrita por outra aba ou API legada. Configuração validada só entra em vigor após aplicação explícita. Arquivos RAG continuam na base ativa ao enviar, com indicação visível dessa diferença.
- Duração 15–180 min, intervalo, antecedência, horizonte, horários próprios e lista de atendimentos por profissional. Eventos antigos sem marcador permanecem de 30 min; novos carregam ambernDuration e alterações preservam a duração da reserva existente. Mudança de duração invalida proposta antiga de criação e exige nova confirmação. Não modificar consultas anteriores automaticamente.
- Convênios com nomes/aliases e opção particular. Fora da lista oferece alternativas sem prometer cobertura; duas modalidades recusadas encaminham à equipe. Nome informado fica na sessão durável, sem migration do cadastro booleano existente. Cancelamento/listagem/remarcação não exigem novo convênio.
- Preços informados somente quando aprovados em campos estruturados. Prazos de cancelar/remarcar encaminham pedidos tardios à equipe sem mutação; operador mantém intervenção manual. Lembrete 24h pode ser desativado; IA continua limitada à secretaria administrativa e gatilhos extras encaminham ao humano.
- Proteções para não remover/trocar agendas com reservas futuras ou operação pendente. OAuth, eventos e histórico existentes não são substituídos pelo deploy. Nenhuma migration, secret novo ou ativação automática na Evolution.
- Validação local: 170 testes, lint/typecheck; regressões de remarcação, memória, consentimento, isolamento, exclusão e notificações. Testes de UI com DOM simulado exercitam recuperação, salvamento, revisão, aplicação distinta e escape. Workerd com upstreams simulados percorre OAuth → rascunho incompleto → revisão → publicação → consulta de 60 min → presença → motivo → remarcação → cancelamento, sem Evolution. Bundle Cloudflare aprovado. Publicado no commit 353d3b0: CI e Workers Builds concluídos com sucesso; health confirmou 0.15.0. HTML/JS/CSS do painel retornaram 200. Sessão administrativa e APIs onboarding/knowledge/calendar status retornaram 200; configuração existente com um profissional, dois atendimentos, um arquivo RAG e Google conectado com edição foi preservada. Nenhum rascunho de teste foi criado na produção. Não houve alteração de eventos reais nem configuração ativa real nesta validação. Inspeção visual autenticada e recebimento em Android físico não estão alegados.

# Status — v0.14.2 — 05/10/2026 UTC

## Atendimento administrativo sob estresse — v0.14.2

- Relato espontâneo preservado literalmente como patient_report e no histórico, sem diagnóstico, perguntas clínicas ou escolha automática de especialidade. Novas reservas carregam metadado privado ambernReport na Google Agenda; título e push não exibem o relato. Limite de 900 bytes para o metadado.
- Pergunta sobre atendimento infantil não pausa por mera menção de dor; público infantil não confirmado exige confirmação da equipe. Solicitações de orientação clínica e emergência preservam encaminhamento.
- Cancelar/remarcar/listar localiza cadastro existente; telefone desconhecido não cria cadastro nem pede convênio. Desmarcar explícito prevalece sobre remarcar negado; nenhuma consulta é apagada sem confirmação.
- Pergunta de serviço agora pede tipo de atendimento, sem perguntar motivo/queixa. Migração Lorenzo v2 atualiza apenas prompt em perfis v1, preservando edições administrativas.
- Duas buscas de cadastro sem resultado ou duas respostas repetidas sem avanço pausam a IA. Handoff do secretário enfileira push genérico persistente para inscritos e aponta o painel, sem nome ou relato clínico. A pausa efetiva usa agent_finish_v2 já existente; entrega física depende de aparelho inscrito e não foi testada.
- Validação: 155 testes, lint/typecheck e bundle Cloudflare. Testes cobrem relatos, reserva com nota, pediatria, cancelamento desconhecido, consentimento e migração. Não houve mutação de eventos reais; validação autenticada do playground permanece pendente.

## Correção de horário implícito — v0.14.1

- Captura do playground confirma identidade Lorenzo carregada, mas mostra 01:00 sem horário informado. Reprodução local: "Gostaria uma consulta" e "Queria uma consulta" eram interpretados como "a uma" dentro de uma palavra. Extração agora exige limite de palavra antes da preposição.
- Regressão cobre pedidos sem horário e preserva "às uma da tarde". Nenhum evento, token, cadastro ou conversa alterado. Drafts antigos podem conservar o horário incorreto; iniciar conversa nova ou corrigir explicitamente o horário.
- Validação: npm run check aprovado (149 testes, lint e typecheck); bundle Cloudflare aprovado; agendamento real/inspeção autenticada permanecem pendentes.

## Ana e demonstração Lorenzo — v0.14.0

- Perfil aplicado uma vez à configuração existente, preservando Google Calendar, tokens, eventos e histórico. Edições posteriores pelo painel prevalecem.
- System prompt e RAG públicos do Lorenzo: atendimento administrativo, sem anamnese, perguntas invasivas, recomendações de procedimentos ou medicamentos. Filtro adicional rejeita respostas do modelo que violem os padrões cobertos.
- Expediente demonstrativo seg–sex 08–18 São Paulo; avaliações/retornos de 30 minutos. Preços, convênios, horários reais e WhatsApp principal não confirmados.
- Validação: lint, typecheck e 148 testes aprovados. Testes com upstreams simulados; entrega real no celular e inspeção autenticada no playground pendentes.

## Clareza operacional — v0.13.1

- Lixeira em cada card da lista de conversas, como botão independente do botão de abertura. Reutiliza preview, confirmação APAGAR e exclusão existente, sem abrir/trocar o chat selecionado. Nenhuma conversa real apagada nessa alteração.
- Visão mensal das consultas operacionais restaurada com navegação de meses, destaque de hoje e contagem por dia. A lista continua limitada ao dia atual em São Paulo, dez por página e ações manuais. O calendário não representa todas as alterações externas do Google: sincronização incremental completa permanece pendente.
- Lembretes mostram paciente, serviço/profissional, destino/canal, horário previsto, presença, status, motivo de falha/ausência de lembrete e prévia de mensagem. A prévia usa a mesma função de texto do envio, sem LLM. Registro da entrega disponível quando existente. Não há envio das novas funções pelo WhatsApp.
- Card de push separado por espaçamento. Explicação explícita de que inscrição no navegador é independente do WhatsApp e consultas no playground podem gerar push real. Entrega física no Android continua pendente; não afirmar aparelhos atualmente inscritos sem consultar o status autenticado.
- Revisão do fluxo confirmou que configuração salva é carregada pelo DO, system_prompt participa da redação administrativa e até três trechos TXT/MD de 800 caracteres são incorporados à FAQ por pergunta elegível. Isso está ligado ao novo agente do playground; não afirmar ativação no fluxo legado Evolution.
- Validação: npm run check (145 testes, lint e typecheck) e bundle Cloudflare. Regressão da interface verifica calendário/navegação, prévia escapada, canal de simulação, lixeira por card, paginação de hoje e redimensionamento. Publicação e inspeção visual autenticada ainda não verificadas.

# Status — v0.13.0 — 05/10/2026 UTC

## Configuração, experiência operacional e privacidade — v0.13.0

- Atenção mostra a causa: atendimento humano/IA pausada, última mensagem falha ou exclusão pendente. Botão para esconder/mostrar sidebar, divisão lista/chat arrastável e acessível por teclado. Agenda apenas do dia atual em São Paulo, 10 consultas/página, contador, confirmação manual de presença e cancelamento com ETag/journal/reconciliação no Google e push após resultado confirmado.
- Clínica e regras substitui JSON por formulários: identidade/foto, nome da secretária, instruções administrativas, endereço/telefone, motivos, equipe/agendas, expediente por dia e FAQs. Photo JPG/PNG/WebP redimensionada no navegador, sem SVG/URLs externas. Dados de configuração continuam no DO privado da organização. As próximas mensagens recebem os dados; prompt personalizado não substitui validação das ferramentas. Reservas futuras impedem remover profissional/trocar agenda.
- RAG inicial por busca textual em português no Postgres, sem embeddings/provedor de arquivos: TXT/MD UTF-8 de até 200 KB, 30 arquivos por agente, chunks de até 1000 caracteres, no máximo três trechos de 800 caracteres por pergunta administrativa. Upload e exclusão protegidos por sessão/Origin, FKs compostas e RLS. PDF/Word, busca semântica e políticas de cobertura permanecem backlog. Não subir dados de pacientes ou orientações clínicas.
- Exclusão exibe escopo, exige APAGAR, bloqueia novos runs e mantém journal de retomada. Remove histórico/runs/notas/memória/caches, eventos gerenciados listados no Google, lembretes/push pendentes, espelho/auditoria dos eventos e cadastro órfão. Relação conversation_patients e sessões DO preservam cadastro compartilhado. Hashes técnicos impedem replay de requests apagados e reutilização da antiga conversa web; WhatsApp pode começar nova conversa com uma mensagem nova. Não oferece apagamento físico de backups dos provedores, conteúdo entregue em celulares ou registros externos de LLM/Evolution. Exclusão pendente continua acessível mesmo se o commit SQL terminou antes de uma falha final de limpeza.
- Migrations panel_customization_knowledge_privacy e privacy_access_guards aplicadas, versões locais alinhadas. Fixtures transacionais/RLS reais (service_role, authenticated, anon), busca textual, FK entre tenants, apagamento SQL e bloqueio de replay passaram; advisor de segurança sem alertas. Testes locais: 145, lint/typecheck, oito smoke/configurações do runtime CI e bundle Cloudflare aprovados, incluindo falha/reconciliação de cancelamento, retomada de purge, paginação e controles de largura. Google/WhatsApp reais não foram alterados nesses testes. Publicado no commit 9ae5eca: CI e Workers Builds passaram; health confirmou 0.13.0, login e APIs overview/configuração/knowledge retornaram 200. Exclusão E2E real de uma conversa temporária sem consulta: preview 200, delete 200, detail posterior 404, replay bloqueado com conversation_deleted; SQL confirmou zero conversas/runs/mensagens desse teste e painel voltou a 24 conversas/quatro consultas, sem outbox/purge pendentes. O ajuste final de largura preserva a preferência ao alternar abas com o chat oculto. Navegador acessível mostrou login do painel; sessão autenticada do usuário não estava disponível, sem alegar validação visual privada.

## Operação e acompanhamento — v0.12.0

- Painel `/painel`: visão geral, conversas, histórico/falhas, assumir/responder/devolver, agenda, presença, lembretes, integrações/push e configuração administrativa validada. Usa código administrativo existente, sem contas pessoais nesta fase.
- Consultas registradas em DO e espelhadas no Supabase com outbox; importação das sessões anteriores sem criar Google events nem reenviar push. Migrations operations_panel e operations_context_guard aplicadas; testes de FK/RLS/controle/idempotência com roles reais e rollback passaram; advisor de segurança sem alertas após migration principal.
- Lembrete 24h simulado na conversa web, sem LLM; confirmação de presença separada, substituição após remarcação, supressão após cancelamento/edição externa e proteção contra reenvio incerto. Pausa humana e run pendente impedem entrega. Novo agendamento com menos de 24h não recebe lembrete automático.
- Push de criação, remarcação e cancelamento, deduplicado por operação e preservado antes de encerrar journal. Android físico ainda requer validação pelo usuário.
- Correções de horário contextual e consentimento de cancelamento; histórico limitado por tamanho, retomada com até três respostas humanas, encaminhamento após duas clarificações e renovação de proposta expirada sem recolher dados. FAQs ausentes não recebem resposta genérica sobre convênios para pergunta de ordem de chegada.
- 136 testes, lint/typecheck, empacotamento Workers e smoke de agenda aprovados. Publicado no commit 9671764: CI e Workers Builds com sucesso; health público 0.12.0. Login administrativo e APIs de overview/configuração/detalhe retornaram 200; 24 conversas e quatro consultas de teste importadas, outbox do espelho sem pendências e Google conectado. Navegação CUA foi bloqueada por net::ERR_BLOCKED_BY_CLIENT; inspeção visual não foi alegada. E2E no workerd com upstreams simulados percorreu criação, lembrete, presença, motivo, remarcação e cancelamento. Sem mensagens WhatsApp nem alterações de eventos Google reais nesses testes. Ainda não há sync incremental completo, filtros push por profissional, Supabase Auth individual ou ativação do novo fluxo no Evolution; não declarar M5 completo.

## Continuidade, datas e horários — v0.11.2

- Corrigida reapresentação após “Oi ainda tá aí?”: saudação retoma cadastro/rascunho/proposta sem reiniciar nem executar agenda. Particular/convênio explícitos durante coleta dispensam interpretação LLM.
- Datas brasileiras com ponto, dia da semana acompanhado de data explícita e correções relativas (“na outra segunda”, “sem ser essa, na próxima”) resolvidas pelo servidor usando contexto; horários explícitos não são sobrescritos por slot inferido.
- Regressão do relato de Eduardo: 11h permanece 11h; retorno mantém identidade; remarcação vai para 12/10 com mesmo evento. Também testadas correções isoladas após oferta incorreta de 05/10 e conflito de dia da semana/data.
- 125 testes, lint/typecheck, empacotamento Workers e smoke workerd de secretária com linguagem natural e upstreams simulados aprovados. OpenRouter real: retorno contextual → pedido da segunda seguinte → 12/10 → 11h → confirmação de remarcação, agenda e pacientes somente em memória; cadastro inicial preparado com provider simulado. Nenhum evento Google real foi alterado. Publicado no commit 9c2a77c: CI e Workers Builds aprovados; health público confirmou 0.11.2 em 04/10/2026.

## Remarcação natural — v0.11.1

- Corrigidos “Sim confirma”, escolha de destino em “de quinta pra sexta”, exclusão de dias negados, “quinta feira” sem hífen e horário “09” após opções. Uma resposta ainda classificada como move atualiza o rascunho existente em vez de reiniciar a remarcação.
- Esclarecimentos usam a pergunta necessária em vez de repetir “Não entendi completamente”. Proposta copiada exatamente pode receber aprovação explícita; condições, alternativas e mudanças ainda exigem nova proposta.
- Cancelamento global é recusado sem mutação, com explicação do escopo. Propostas anteriores decorrentes desse pedido não podem ser confirmadas após atualização.
- Regressões da sequência de Viviane e de origem/destino incorretamente escolhidos pelo modelo; preservam ID, paciente, motivo e exatamente uma remarcação. 119 testes, lint/typecheck e smoke do runtime aprovados. Publicado no commit c7be32c: CI e Workers Builds concluídos com sucesso; health público confirmou v0.11.1 em 04/10/2026.
- Teste com OpenRouter real e agenda em memória: pedido de sexta → opções → “09” → “Sim confirma” confirmou 09/10 às 09h mantendo o evento. Cadastro inicial desse teste focado foi preparado com provider simulado. A tentativa completa com cadastro e IA real encontrou provider_failed antes do agendamento; não alegar aprovação desse E2E completo. Nenhum evento Google ou dado da conversa do usuário foi alterado.

## Push Android — v0.11.0

- Cadastro autenticado de até 10 aparelhos Chrome/Android por organização; botões ativar, testar e desativar. Permissão solicitada só após clique. Inscrições permanecem após logout, com aviso explícito na interface.
- Criação confirmada pelo Google alimenta outbox durável antes de encerrar journal. Alarme transfere para fila de push independente; falhas de envio não repetem o evento nem impedem a confirmação da agenda. Aviso mostra somente data/hora e abre evento no Google.
- VAPID privado por organização, criptografia Web Push nativa, endpoint FCM com allowlist e sem redirects. Reenvio temporário limitado, limpeza de aparelhos 404/410, deduplicação no servidor e recibos/tag no service worker.
- Verificações locais: lint/typecheck e 112 testes passaram, incluindo criptografia/descriptografia independente, assinatura VAPID, autorização, isolamento, retry, deduplicação e confirmação; workerd valida dois outboxes e provedor simulado. Nenhum push para aparelho real ou novo evento Google real nesses testes. Publicada em 03/10/2026: commit 1d36fae, CI e Workers Builds com sucesso; health 0.11.0, HTML, scripts e status autenticado de notificações retornaram 200. Nenhum aparelho inscrito no momento da verificação. Entrega física no Android permanece pendente.
- Em 03/10, antes desta alteração, usuário confirmou conversa natural; leitura do histórico e do Google verificou consulta de demonstração para 06/10 às 14h30, com nome/motivo correspondentes. Convênio nominal ainda é backlog.
- Limites: somente novas consultas no playground; não remarcação/cancelamento/Evolution. Push depende da permissão, conexão e configurações do Android. HTTP 201 do FCM significa aceito, não exibido. Detalhes em docs/NOTIFICATIONS.md.

## Diálogo com contexto e ferramentas — v0.10.0

- Nova camada no playground usa histórico original (até 12 mensagens), extração de vários campos e ações tipadas, substituindo a tradução de linguagem informal para comandos rígidos. Coleta fora de ordem, perguntas intercaladas, preferências por período e referência aos horários oferecidos preservam o pedido.
- Redação contextual para saudações, coleta e informações administrativas a partir de fatos fornecidos pelo servidor. Horários, propostas e resultados de operações continuam controlados pelas ferramentas, com confirmação explícita e invalidação de propostas após alterações.
- Modelo prioritário `dots-studio/dots-3-note-preview:free` só no playground, com fallback nativo para o roteador gratuito existente. Saída exige JSON Schema; campos sem evidência atual não sobrescrevem dados; datas/horas escolhem trechos da mensagem e são resolvidas no servidor.
- 106 testes automatizados e workerd com serviços simulados cobrem cadastro, perguntas no meio da coleta, alterações simultâneas do rascunho, marcação, motivo, remarcação, cancelamento, replay, retomada humana e múltiplos profissionais. Lint/typecheck/build e empacotamento Workers passaram. Regressões do playground e Evolution passaram com upstreams simulados.
- Teste com OpenRouter real avançou de saudação a cadastro fora de ordem, dúvida de expediente, opções, marcação e mudança de motivo (eventos somente em memória). Detectou problemas em respostas históricas e aritmética de datas; corrigidos e cobertos por regressão. A última tentativa completa encontrou `provider_rate_limited` antes de continuar, portanto remarcação/cancelamento ainda não têm validação completa com IA real nesta versão.
- Navegador acessível ao agente mostrou a tela de login, sem a sessão/histórico que o usuário indicou. Não foi alegada inspeção da conversa autenticada. Nenhum evento Google real ou mensagem WhatsApp foi enviado.
- Sem migration de banco, mudança de secrets ou nova autorização Google. v0.10.0 publicada no commit f52f218; CI e Workers Builds concluídos com sucesso. Health público confirmou 0.10.0 em 03/10/2026. O usuário relatou melhora da conversa após a publicação; isso não substitui a validação pendente do ciclo de agenda real.

## Correção de conversa contextual — v0.9.0

- A secretária passa a consultar o LLM para linguagem informal, erros gramaticais e intenções fora da gramática local, com contexto da pergunta anterior, etapa de cadastro, rascunho e proposta. Saída estruturada validada; não é texto arbitrário do modelo.
- “Geral”, “agendar” durante a coleta e “depois de amanhã às 15h30” preservam o fluxo. Datas relativas são resolvidas pelo servidor em São Paulo. Domingo fora do expediente recebe explicação, não uma lista de comandos.
- Cadastro e coleta de motivo podem terminar antes de exigir autorização de edição Google. Falha da integração preserva o rascunho.
- Confirmação exige expressão afirmativa inequívoca; uma interpretação ambígua invalida a proposta antiga. O modelo só prepara pedidos, nunca confirma operações sozinho.
- LLM: uma repetição limitada para falha transitória de interpretação, timeout de 15s por tentativa. Sem repetir operações de agenda; rate limit não é repetido automaticamente.
- 92 testes automatizados passaram. A conversa relatada pelo usuário foi reproduzida com sucesso; casos de linguagem informal passaram em workerd com upstreams simulados. Quatro cenários de interpretação passaram com regras locais e OpenRouter real, sem alterações externas. Falhas transitórias apareceram nas primeiras sondagens; disponibilidade do modelo gratuito continua variável.
- Nenhuma migration ou ativação do novo fluxo na Evolution. v0.9.0 publicada: commit 06ed0ba, CI e Workers Builds concluídos com sucesso. Health e HTML públicos confirmaram a versão em 02/10/2026. Sessão autenticada do usuário e eventos Google reais não foram alterados neste teste.

## Ciclo anterior: secretária no playground

- Implementados cadastro fictício (nome, telefone, convênio), busca/retorno entre conversas, múltiplas consultas, seleção, cancelamento e profissionais com calendários configuráveis.
- Assumir/devolver à IA e resposta humana no simulador; propostas invalidadas na retomada. Novas funcionalidades somente no playground, não no Evolution.
- Migration 20261002161330 aplicada no Supabase. Testes SQL com roles service_role/authenticated/anon e rollback passaram; advisors de segurança sem alertas.
- Lint, typecheck, 83 testes automatizados, três smokes workerd com upstreams simulados e Wrangler dry-run passaram. Google real e interface autenticada em produção ainda não foram validados nesta versão.
- Publicação v0.8.0 confirmada em 02/10/2026 por health e HTML públicos; commit 8a6daa8, CI e Workers Builds concluídos com sucesso. v0.8.1 fecha a validação de serviços removidos do catálogo; commit 736deaf, CI e Workers Builds concluídos com sucesso, health público confirmado em 02/10/2026.
- Pendentes: consentimento de edição/teste real Google, RAG, áudio, acesso por operador e validação/ativação WhatsApp. Detalhes em docs/SECRETARY.md.

## Histórico de versões (os limites abaixo descrevem cada etapa)

## Base funcional versionada

- Worker público no Cloudflare; API administrativa autenticada e webhook Evolution.
- Supabase multi-tenant: 13 tabelas, RLS, FKs compostas, RPCs transacionais e histórico.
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
- Memória estruturada de nome/especialidade/preferência implementada; sem resumo livre ou agenda. Histórico continua limitado a 12 mensagens.
- Sem retries automáticos de LLM nem reconciliação de envios incertos. Não reenviar cegamente uma entrega uncertain.
- Estados failed/processing/sending interrompidos exigem inspeção manual.
- Sem política de retenção dos marcadores de Durable Objects ou notificação externa de handoff.
- Modelo gratuito pode retornar rate limit/formato inválido. Respostas livres continuam desabilitadas.

## Próximo ciclo

1. Fechar evidência de uma nova mensagem entregue automaticamente pela Evolution; validar duplicatas e sequência no canal real.
2. M2: ampliar cadastro da clínica/tools; memória de nome/especialidade/preferência já implementada.
3. Áudio: escolher serviço de transcrição e limites antes de ativar; Base64 por si só não transcreve.
4. M4: conectar Google Calendar após estado e tools estarem validados.

ROADMAP.md mantém o escopo completo. O usuário priorizou memória; áudio permanece no backlog com contrato de extensão documentado.

## Upgrade de memória (v0.3.0)

- Campos persistidos por conversa: name, specialty, preference e collecting. Evidência literal da mensagem atual é obrigatória para cada valor novo; especialidade deve existir no catálogo.
- Coleta solicita apenas os campos faltantes; correções explícitas preservam os demais. Perguntas de memória retornam resumo controlado. Sem confirmação de consulta.
- Migration aditiva 20260930023639 aplicada; RPCs v2 coexistem com v1 para rollback. Memória, resposta e conclusão da execução são atômicas.
- 33 testes automatizados passaram, incluindo múltiplos campos, correção, memória entre turnos, evidência inválida, handoff e falha de provedor.
- SQL com rollback e roles service_role/authenticated/anon verificou isolamento por organização e contato, bloqueio de escrita cliente/RPC, replay e rejeição de tenant errado. Advisors de segurança sem ocorrências.
- Smoke workerd com RPCs v2 passou; Wrangler dry-run passou (22.86 KiB).
- Primeiro teste real retornou provider_invalid_response e não alterou memória. Nova tentativa com openrouter/free (poolside/laguna-xs-2.1:free) concluiu run 468af239-b539-4f90-bdaf-f901a50d431a, guardando nome e especialidade fictícios e perguntando apenas preferência.
- docs/INPUT_CHANNELS.md descreve transcrição futura como adapter para Input.message; não existe processamento de áudio nesta versão.
- Continuação real com o mesmo modelo gratuito retornou provider_rate_limited. Memória anterior preservada; conversa completa com LLM real fica pendente da disponibilidade do provedor. Não trocado para modelo pago nem contornado o limite.

## Correção após teste WhatsApp (v0.3.1)

- Print do usuário e banco confirmaram nova entrega automática do webhook: nome/preferência inicial e consulta da memória completaram, mas os dois turnos intermediários falharam com provider_invalid_response, não rate limit.
- Runs afetados: 277da18c-67a6-43fc-bac7-aa9ce74fb45f (especialidade) e 6a8f096d-9f70-4927-a0a2-e5ec05dbe533 (preferência). Nenhuma atualização parcial nesses turnos: memória corretamente preservada, experiência inadequada por ausência de aviso.
- Criado caminho local limitado para escolhas exatas, preferências simples e consulta da memória, antes da chamada LLM e depois de pausa/handoff.
- Falhas conhecidas de LLM agora enviam uma notificação, com deduplicação e marca uncertain quando confirmação externa é ambígua. Não há replay automático dos runs antigos.
- 37 testes passaram, incluindo reprodução da sequência do print com provider indisponível e avisos sem duplicação.
- Próximo marco funcional segue sendo catálogo estruturado de profissionais/serviços e regras; agenda e áudio permanecem pendentes.
- Regressão com Supabase real e provider bloqueado no teste completou os três turnos, preservando nome, gravando especialidade e atualizando preferência; run final 8a79504c-613b-49d2-8cea-2bd8adadde04 retornou o resumo completo. Nenhum WhatsApp foi enviado nesse teste isolado.
- Smoke Worker + Durable Object com upstreams simulados passou.

## Catálogo estruturado (v0.4.0)

- Migration 20260930141259 aplicada ao projeto. Seis tabelas com RLS, FKs por organização, validações de duração/expediente e catálogo ativo.
- Seed fictícia instalada: Dermatologia e Clínica geral; Dra. Marina e Dr. Rafael explicitamente fictícios; consultas demonstrativas de 30 minutos.
- RPC v3 preserva a memória e entrega catálogo; v1/v2 continuam disponíveis. Nenhum agendamento real foi criado.
- 44 testes passaram; lint, typecheck, build, smoke Worker + Durable Object e Wrangler dry-run passaram.
- Testes SQL com roles reais passaram: leitura apenas do próprio tenant, escrita cliente bloqueada, RPCs exclusivas de service_role, vínculos cruzados rejeitados, itens inativos excluídos. Advisor de segurança sem ocorrências.
- Integração local com Supabase real respondeu a perguntas de catálogo com provider bloqueado; nenhum WhatsApp enviado nesse teste. Exemplos: run fbf099c6-4345-41d3-9e41-f42bc9ff6a28 (profissionais) e a335b620-e71b-4790-911e-032dfefcd1f4 (políticas).
- Publicação das correções v0.3.1 confirmada pelo health público nesta sessão. Catálogo v0.4.0 versionado no commit affa55b; ainda não observado na URL pública após verificações. CLI local sem autenticação Cloudflare; confirmar deploy da main antes de declarar o catálogo ativo no WhatsApp.
- Próximo ciclo: validar catálogo no WhatsApp após deploy; depois evoluir estado de coleta e handoff operacional antes do Google Calendar. Áudio continua adiado.

## Canal próprio de testes (v0.5.0)

- Health v0.4.0 confirmado após a publicação do catálogo. Teste WhatsApp posterior ficou sem entrada no banco; Evolution retornou 502 Connection refused. Usuário confirmou problema na VPS e solicitou canal web próprio.
- Playground implementado no mesmo Worker com chat, memória, histórico da conversa atual e diagnóstico. Não depende da Evolution nem envia WhatsApp.
- Cookie de sessão assinado com TTL de 8h; código administrativo não persiste no armazenamento JS. Validação de Origin para writes, payload bounded, rate limit por isolate e CSP.
- Contato web composto no servidor a partir da sessão assinada; payload não escolhe tenant/agente/JID. Queries de histórico filtram organização, agente e contato.
- 50 testes automatizados passaram. Smoke workerd do playground sem variáveis Evolution passou; regressão do Worker/DO WhatsApp e empacotamento Wrangler também passaram. Integração com Supabase real validou login, catálogo, histórico e replay sem duplicação (run c560925a-7719-4929-be58-8d320539da25), sem modelo nem envio WhatsApp.
- Em 01/10/2026: v0.5.0 confirmada no health público e GET /playground retornou HTML 200. Código publicado em 3673d7c. Navegador interno retornou ERR_BLOCKED_BY_CLIENT; validação visual e interação no navegador do usuário ainda pendentes.
- Limitações: acesso compartilhado de demonstração, histórico limitado às últimas 40 execuções da conversa atual, sem lista de conversas antigas, Auth por operador futuro. Logout remove cookie local; rotação do código revoga todas as sessões.

## Correção do fluxo de consulta (v0.5.1)

- Usuário reportou três falhas de consulta/horário; banco confirmou provider_invalid_response. Mensagens de catálogo concluíram localmente. Uma sondagem atual ao provedor funcionou, portanto subtipo das falhas passadas permanece indeterminado.
- Gramática local inicia coleta, reconhece dermatológica e horários válidos. Correção “15h” mantém “amanhã” quando já registrado. Nome explicitamente informado também pode dispensar modelo.
- 55 testes passaram, incluindo sequência reportada com provider indisponível, precedência de handoff, rejeição de negações/alternativas/horário inválido e contrato do gateway.
- Regressão com Supabase real completou pedido, correção e nome sem LLM; run final c914d7cf-2ed3-4e11-b517-2b067f8195f0 persistiu Dermatologia e amanhã às 15h. Sondagem do gateway atualizado retornou JSON válido no modelo gratuito cohere/north-mini-code:free.
- Publicação e nova validação pelo usuário pendentes neste registro. Mensagens antigas falhas não foram reprocessadas nem convertidas em sucesso.

## Conexão Google Calendar (v0.6.0 — 01/10/2026)

- Usuário autorizou Agenda Dr Elon Musk. Leitura de disponibilidade pelo conector ChatGPT funcionou; não autoriza automaticamente o Worker. Nenhum evento criado.
- Implementados OAuth próprio, estado de uso único vinculado ao navegador, refresh no servidor e armazenamento privado por organização em Durable Object. Escopo somente calendar.freebusy.
- Playground permite conectar a conta e consultar bloqueios por data. Seleção de calendário é configuração confiável; frontend não escolhe tenant ou agenda.
- 61 testes passaram, lint/typecheck/build e smoke workerd do playground com upstreams simulados passaram; empacotamento Wrangler passou.
- Faltam GOOGLE_CLIENT_ID e GOOGLE_CLIENT_SECRET e consentimento real no Google. Instruções em docs/GOOGLE_CALENDAR.md. OAuth real e consulta pelo Worker ainda não validados.
- Esta versão não cria reservas e não consulta disponibilidade pelo chat. M4 permanece parcial: faltam regras clínicas, vínculo profissional/calendário, confirmação, concorrência, idempotência e reconciliação. Em 02/10/2026, health e playground públicos confirmaram v0.7.0 publicada (código 33eede2). Autorização de edição e teste com Google real permanecem pendentes.

## Correção de callback OAuth (v0.6.1 — 01/10/2026)

- Usuário publicou v0.6.0 e cadastrou credenciais. Health público confirmou a versão; callback retornava 404 not_found.
- Falha reproduzida no workerd: subrequest ao Durable Object seguia o redirect de callback dentro do objeto, onde /playground não existe. Usar redirect manual preserva Location e Set-Cookie até o navegador.
- Smoke ampliado cobre callback inválido, início autenticado, troca simulada de código, redirect de sucesso com cookie removido e conexão persistida. OAuth real depende de nova tentativa do usuário; não declarar agenda conectada com base nos mocks.

## Diagnóstico Google Calendar (v0.6.2)

- Health confirmou v0.6.1 publicada. Usuário retornou ao playground, mas recebeu erro genérico; causa real ainda não observada.
- Mensagens específicas para todos os erros da agenda, distinção de API desativada e permissão recusada. Último erro sanitizado de callback disponível no status autenticado e removido após conexão bem-sucedida.
- Teste cobre resposta Google de API desativada, ausência de dados privados no diagnóstico e limpeza após sucesso. Não atribuir a falha real à API desativada sem observar esse código.

## Agenda conversacional de demonstração (v0.7.0)

- Usuário confirmou autorização e leitura Google após ativar a Calendar API no projeto OAuth. A autorização anterior é de leitura; v0.7.0 exige reconexão com calendar.events para escrita.
- Implementados criar consulta, alterar apenas motivo e remarcar apenas data/hora, com proposta de 10 minutos e confirmação explícita. Mesmo ID de evento nas três operações.
- Agenda demo DR ELON MUSK: Dermatologia, Retorno de cirurgia e Clínica geral, 30 minutos, seg–sex 08–18, São Paulo. Uma consulta por conversa. Regras versionadas, não inferidas pelo LLM.
- Estado/proposta/journal duráveis por organização/agente/calendário/contato. IDs determinísticos, serialização por organização, rechecagem de bloqueios, patches com ETag e reconciliação por marcador após resposta incerta. Sem retry cego de escrita.
- 73 testes, lint, typecheck e build passaram. Smoke workerd percorreu login, OAuth e as três alterações mantendo um evento. Duas conversas confirmando simultaneamente a mesma vaga: uma confirmação e um conflito, sem segundo evento nessa vaga. Google e banco simulados nesse smoke. Empacotamento Wrangler passou.
- Integração com Supabase real e Google simulado completou 7 mensagens, 3 mutações sobre 1 evento, memória final Retorno de cirurgia; run final e5d2d943-5f9c-4154-aa24-95f49b8a4a96. Nenhum evento Google real ou WhatsApp enviado.
- Sem alterações no schema/RLS: histórico e memória nas RPCs existentes; consultas e journal no DO. Não há espelho de appointments no Postgres ou transação distribuída. Sem cancelamento, feriados/buffers ou múltiplos profissionais. Conflitos com gravações externas simultâneas não têm garantia atômica pela API Google.
- Falta novo consentimento de edição e teste real pelo usuário; M4 continua parcial. Roteiro e limites em docs/BOOKING.md. Em 02/10/2026, health e playground públicos confirmaram v0.7.0 publicada (código 33eede2). Autorização de edição e teste com Google real permanecem pendentes.



# Espera e intervenção no WhatsApp — v0.17.2

Cada resposta do agente na rota Evolution atual aguarda **no mínimo 5 segundos depois de ficar pronta**, além do tempo de processamento. A regra também vale para avisos de erro e encaminhamento humano. A fila é por conversa: a espera de um paciente não bloqueia outros.

Antes de enviar, o servidor confere novamente o controle da conversa no Supabase. Pausa, exclusão em andamento ou mudança de versão do controle cancelam o envio preparado. Pausar e retomar durante a espera não libera a resposta antiga. Falha ao consultar o controle impede o envio.

## Assumir pelo WhatsApp

1. Médico/secretaria responde ao paciente usando o **WhatsApp conectado à instância da clínica**, no celular ou em um aparelho vinculado.
2. O evento autenticado `MESSAGES_UPSERT` com `fromMe: true` chega ao webhook. A conversa é interrompida sem esperar a fila de IA.
3. A resposta pendente é cancelada; a pausa fica durável e também é registrada no Supabase. Mensagens posteriores do paciente não recebem respostas da IA.
4. Para devolver o atendimento à IA, use **Retomar IA** na conversa do painel. A retomada exige uma nova versão de controle; respostas canceladas não são reenviadas.

Mensagens enviadas do **número pessoal do médico para o WhatsApp da clínica** são entradas comuns, não comandos administrativos. A intervenção é feita na conversa do paciente, pelo número da clínica. Texto, áudio e outras mensagens próprias podem interromper a IA; isso não implementa transcrição de áudio do paciente.

O servidor registra os IDs confirmados de suas próprias mensagens e ignora os ecos. Se um eco chegar antes do ACK da Evolution, a classificação espera o resultado do envio sem bloquear a resposta HTTP do webhook. Um envio de origem desconhecida é tratado conservadoramente como intervenção. **Outras automações e a saudação automática do WhatsApp Business também podem pausar a IA**: desative respostas automáticas concorrentes antes do teste de atendimento.

## Operação e limites

- `MESSAGES_UPSERT` precisa incluir mensagens próprias e estar conectado ao webhook já autenticado. A versão/configuração instalada da Evolution deve ser validada no teste físico.
- A pausa automática é atômica no Supabase, inclusive durante um run pendente. Também cria a conversa pausada se a equipe responder antes do primeiro contato com a IA, sem inserir mensagem de paciente ou executar o modelo. Cada run captura versão/estado ao iniciar; uma conclusão antiga é rejeitada sem salvar resposta ou alterar memória/pausa. Pausa pelo painel também pode interromper um run; retomar ou registrar nota continua exigindo o fim da execução pendente. Se o banco falhar, o bloqueio local persistido continua impedindo envio.
- Os 5 segundos são uma janela antes de **enviar o texto**. Não equivalem a aprovação manual de cada resposta, nem desfazem uma operação de agenda já confirmada pela ferramenta. O fluxo completo de secretária do playground ainda não foi ativado no Evolution.
- Uma mensagem já aceita pela Evolution/WhatsApp não pode ser retirada por esta pausa. Se a equipe intervier durante esse envio, a pausa bloqueia as próximas respostas. ACK ambíguo não provoca reenvio automático.
- O histórico de execução no Supabase registra a resposta produzida; isso não prova entrega ao paciente. O marcador de entrega no DO fica `cancelled`, `sent`, `notified`, `silent` ou `uncertain`. Cancelamentos são terminais inclusive após reinício/replay.
- IDs de ecos/intervenções são limitados aos 1000 mais recentes de cada tipo, sem conteúdo de mensagens. Um eco antigo fora da janela pode causar pausa conservadora. A exclusão de conversa limpa também esses marcadores.
- Este incremento aplica-se à rota WhatsApp legada da clínica principal. Playground mantém o tempo de resposta atual; novas clínicas ainda precisam da integração Evolution por organização.

## Verificação

Testes de relógio controlado cobrem o mínimo em todos os turnos, despertar antecipado, pausa/retomada, reinício, falha de banco, exclusão, intervenção durante geração/envio e ecos antes/depois do ACK. Workerd/Miniflare mede esperas reais e percorre webhook autenticado, fila por paciente, cancelamento/replay, retomada e isolamento usando APIs externas simuladas.

O painel identifica “Equipe assumiu pelo WhatsApp: IA pausada” e oferece **Retomar IA**. Interrupções aparecem como controle humano, sem serem contadas como falha do provedor. A agenda verifica novamente o controle WhatsApp antes de criar, alterar ou cancelar um evento; operação já aceita pelo Google não é desfeita automaticamente.

Teste SQL reproduzível: `supabase/tests/whatsapp_handoff.sql`, sempre com rollback. Foi executado no banco real com service_role, authenticated e anon, cobrindo versão, replay, isolamento e bloqueio de conclusão/memória antigas.

A apresentação ao médico exige também um teste físico: enviar mensagem como paciente, responder pelo WhatsApp da clínica durante a espera, verificar ausência da resposta cancelada e retomar pelo painel. Não houve envio a pacientes nem alteração de agenda real para validar este código.

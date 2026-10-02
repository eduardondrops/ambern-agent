# Secretária administrativa — playground v0.10

A Ambern configura e mantém a secretária; o profissional não administra o sistema.
Este ciclo é um simulador administrativo autenticado, com pacientes fictícios.
`ENABLE_PLAYGROUND_SECRETARY=true` ativa o upgrade somente no `/playground` do
Worker. Evolution e `/api/agent/test` conservam o fluxo anterior. `npm start`
continua sendo o servidor básico; para esta versão use Cloudflare/workerd.

## O que está implementado

- Cadastro mínimo: telefone brasileiro com DDD, nome e convênio sim/não.
- Busca do cadastro pelo telefone, com confirmação explícita no simulador.
- Reutilização do paciente em outra conversa/sessão de teste.
- Criar, listar, mudar apenas o motivo, remarcar e cancelar consultas.
- Seleção numerada quando há mais de uma consulta. Confirmação separada para cada
  mutação; propostas expiram em dez minutos. Até vinte consultas futuras por paciente.
- Consultas de trinta minutos, até noventa dias, antecedência mínima de trinta minutos.
- Profissionais configuráveis, cada um com sua agenda; a conta Google autorizada
  deve ter permissão de edição nas agendas configuradas. A consulta mantém o profissional.
- Intervenção humana: assumir, registrar resposta no simulador e devolver à IA.
  Ao retomar, propostas antigas são descartadas; operações externas incertas não são apagadas.
- Respostas administrativas controladas, sem diagnósticos ou instruções clínicas.
  Pedidos clínicos reconhecidos pausam o atendimento. As palavras locais não constituem
  triagem clínica e não garantem detectar todo conteúdo clínico; os demais pedidos
  não reconhecidos recebem orientação administrativa, com interpretação contextual e encaminhamento humano quando necessário.

## Roteiro de teste

Use o playground e uma agenda de testes autorizada para edição. Ações confirmadas
criam/modificam eventos reais nessa agenda. Não há envio para Evolution neste roteiro.

1. “Quero marcar uma consulta de Dermatologia para [data útil futura] às 15h”.
2. Informe telefone fictício, “Meu nome é Paciente Teste” e “não” para convênio.
3. Confira o resumo; “confirmo”. Verifique o evento no Google Calendar.
4. “Alterar o motivo para retorno de cirurgia”; confirme. Data e evento permanecem.
5. “Remarcar para [outra data útil] às 16h”; confirme. Motivo e evento permanecem.
6. Crie outra consulta. Ao remarcar/cancelar, confira a lista e escolha o número.
7. “Cancelar consulta”; escolha se necessário e confirme. Só o evento escolhido sai.
8. Nova conversa → “Minhas consultas” → mesmo telefone → confirme o cadastro.
9. Peça atendimento humano. Use **Registrar resposta humana** e **Devolver à IA**.
   Uma confirmação de proposta anterior à pausa não deve executar ação.
10. Teste um horário ocupado e um fora do expediente; nenhum deve ser confirmado.

Convênio sim/não não significa aceitação, autorização ou cobertura. O motivo é um
rótulo administrativo de serviço, não prontuário, diagnóstico ou relato de sintomas.

## Configuração mantida pela Ambern

`PLAYGROUND_CLINIC_CONFIG` é um JSON opcional de runtime, validado no servidor.
Não recebe chaves ou pacientes. Sem essa variável, o perfil demonstrativo contém
um profissional fictício na Agenda Dr Elon Musk, os três motivos legados e avaliação
bucomaxilofacial. O catálogo Supabase legado do WhatsApp permanece independente.

Exemplo para substituir o perfil do playground:

```json
{
  "name": "Consultório de teste",
  "services": ["Avaliação bucomaxilofacial", "Retorno de cirurgia"],
  "professionals": [
    {"id": "principal", "name": "Profissional de teste", "calendar_id": "ID_DA_AGENDA"}
  ],
  "hours": {"weekdays": [1,2,3,4,5], "open": 480, "close": 1080},
  "faq": [
    {"question": "Onde fica o consultório?", "answer": "Endereço administrativo revisado pela Ambern."}
  ]
}
```

Dias: domingo=0, sábado=6. Horários em minutos desde 00:00, fuso São Paulo,
intervalos de trinta minutos. Os serviços deste perfil estão disponíveis para todos
os profissionais. Adicione outro objeto em `professionals` com ID estável e agenda
acessível; o chat pedirá a escolha. Agendas compartilhadas compartilham os bloqueios.
Não remova um profissional nem troque seu calendário enquanto houver consultas
futuras sem antes reconciliá-las. Durações diferentes, férias, feriados e turnos
individuais ainda não são suportados. A sidebar consulta bloqueios só da agenda principal.

## Persistência, autorização e limites

`playground_patients` guarda somente cadastros fictícios, separados dos contatos
WhatsApp. RLS limita leitura a membros da organização; cadastros/mutações e RPCs
são exclusivos do backend. `playground_actions` audita pausas, retomadas e respostas
humanas com FK composta para a conversa. Não há envio de notificações ao médico.

Telefone digitado + confirmação é uma facilidade do simulador **administrativo**,
não prova de identidade. Não habilitar essa busca para o público ou WhatsApp. Antes
dessa fase, definir identificação pelo remetente autenticado, números compartilhados,
responsáveis, menores, acesso por operador, retenção e atendimento fora do expediente.

Consultas e journal continuam no Durable Object, vinculados ao ID estável do
paciente + organização/agente/calendário principal. Propostas pertencem à conversa,
portanto outra conversa não pode confirmá-las. Histórico/runs/cadastro ficam no
Supabase; não existe transação distribuída ou espelho de appointments no Postgres.
Eventos v0.7, vinculados somente à conversa, **não são importados automaticamente**.
Para inspecioná-los, mantenha o histórico antigo e use a agenda/fluxo legado sob
controle da Ambern. Não recrie eventos antigos como se fossem novos.

Google é consultado novamente ao confirmar; updates/deletes usam ETag. A operação
é registrada antes de chamar Google. Timeout exige reconciliação, nunca retry cego.
Uma edição externa simultânea pode criar conflito; não há trava global sobre a API Google.
A reversão de um cancelamento exige um novo agendamento confirmado.

## Próximas fases acordadas

1. Avaliar estes cenários no playground e ajustar a conversa. Não é treinamento
   dos pesos do modelo: são ajustes de regras, configuração e testes do agente.
2. Adicionar a base administrativa da clínica conforme `KNOWLEDGE_BASE.md`.
3. Adaptar identificação, intervenção humana e entrega ao Evolution; validar o
   ciclo completo de WhatsApp antes de ativar para pacientes reais.

Testes: `npm run check`, `node scripts/check-secretary-runtime.mjs`,
`node scripts/check-playground-runtime.mjs`, `node scripts/check-webhook-runtime.mjs`,
`npm run cf:check`. `supabase/tests/secretary.sql` verifica o banco com roles reais e rollback.

## Conversa natural

Não é necessário digitar os comandos do roteiro literalmente. A interpretação usa
etapa da coleta, última resposta e rascunho/proposta: “geral”, “pode ser com o
generalista”, “qria uma cnsulta geral na segunda às três da tarde”, “não vou conseguir,
passa pra terça às quatro da tarde” e “tira minha consulta da agenda”. Termos comuns
seguem por regras locais; outras formulações passam pelo LLM configurado.

Data relativa usa o dia atual de São Paulo. Data fora do expediente é compreendida,
mas não aceita como reserva. Informação ambígua ou não validável gera uma pergunta;
o modelo não tem autorização para inventar disponibilidade ou executar confirmação.
Se você pedir mudança enquanto há proposta, confira e confirme o novo resumo.

Cadastro, motivo e preferência não exigem acesso Google. Consultar horários e
preparar/confirmar a reserva exigem a autorização correspondente; linguagem natural
não substitui consentimento OAuth. Rascunhos são preservados após falha de acesso.

A compreensão depende da disponibilidade do provedor. Há no máximo uma repetição
para falha transitória de interpretação, com 15 segundos por chamada; não há retry
automático de operações de agenda ou de limite de uso. Propostas e resultados da agenda são renderizados pelo sistema; saudações, coleta e dúvidas administrativas têm redação contextual a partir de fatos fornecidos pelo servidor. RAG permanece para a próxima etapa.

Teste opt-in de IA real: após build, `node --env-file=.env scripts/check-dialogue-provider.mjs`.
Usa frases fictícias e o provedor configurado; não chama banco, agenda ou WhatsApp.

## Mudança estrutural da conversa — v0.10

A IA recebe as últimas 12 mensagens originais, não só a pergunta anterior. O cadastro conserva todos os campos informados, independentemente da ordem: nome, telefone, convênio, motivo, profissional, dia, hora ou período. Uma dúvida sobre expediente, profissionais ou uma FAQ cadastrada não apaga o pedido. Não há RAG nem treinamento dos pesos nesta versão.

O playground usa `PLAYGROUND_LLM_MODEL=dots-studio/dots-3-note-preview:free`. A requisição exige suporte a JSON Schema no provedor. Dados sem evidência atual não sobrescrevem os anteriores. Datas relativas são resolvidas no servidor; uma referência como “o segundo horário” só aponta para opções efetivamente consultadas. Respostas e indicações do modelo continuam sujeitas a erro; a confirmação explícita do resumo permanece obrigatória.

Saudações e coleta são redigidas com contexto e podem voltar à resposta-base se o provedor falhar. Essas respostas não executam ações nem informam sucesso de agendamento. O BookingEngine recebe um comando estruturado, consulta disponibilidade e produz o resumo/resultado sem geração livre. Atualização de motivo e remarcação de consulta confirmada continuam ações separadas.

Teste opt-in completo: `PLAYGROUND_LLM_MODEL=dots-studio/dots-3-note-preview:free node --env-file=.env scripts/check-conversation-provider.mjs`. O modelo é real; pacientes e agenda vivem só em memória. Esse teste não cria eventos Google nem envia WhatsApp. Use `DEBUG_DIALOGUE=1` apenas com as mensagens fictícias desse script, nunca como logging de pacientes.

No playground, o modelo fixo é prioritário; o `OPENROUTER_MODEL` já configurado serve como fallback nativo do OpenRouter na mesma requisição. A configuração versionada usa apenas modelos gratuitos. Não há repetição local de 429 nem troca automática para modelo pago.

# Operação Ambern — v0.13.0

Abra `/painel` no mesmo Worker. O código administrativo do playground autentica também o painel; entrar na mesma sessão permite alternar entre os dois. Este ciclo é a operação do simulador, com pacientes fictícios. Contas individuais via Supabase Auth e ativação do novo fluxo no Evolution permanecem etapas próprias; não compartilhar esse código com pacientes.

## Uso

- Visão geral: conversas pausadas, últimas mensagens com falha, próximas consultas e lembretes. Cada pendência indica a causa, incluindo retomada de exclusão. A lista carrega 100 conversas por página; use Carregar mais. Os indicadores representam o conjunto carregado.
- Conversas: histórico, falhas, dados estruturados, assumir/devolver à IA, resposta humana e botão de apagar com escopo de exclusão. Arraste o divisor ou use setas esquerda/direita com foco nele para ajustar lista/chat. O botão ☰ esconde/mostra a navegação. A resposta aparece na conversa do playground. A retomada invalida propostas e usa até três respostas recentes do atendente como contexto, sem perder paciente/consultas.
- Agenda: somente consultas do dia atual em São Paulo, até 10 por página, incluindo filtro de cancelamentos. ✔ confirma presença sem alterar a reserva; ✖ cancela no Google, atualiza índices/espelho e enfileira push. As ações exigem conferência dos dados atuais e confirmação no painel. Propostas não contam como agendamentos.
- Lembretes: 24h antes, envio sem LLM e simulação imediata. Sem resposta não cancela a consulta. Consultas feitas com menos de 24h não recebem esse lembrete automático. O horário utiliza America/Sao_Paulo.
- Integrações: conexão Google, configuração Evolution, modelo, espelho pendente e inscrição/teste de push no Android. Configuração Evolution não prova conexão ao WhatsApp.
- Clínica e regras: formulários de identidade/foto, nome da secretária, system prompt administrativo, contato/endereço, serviços, equipe/agendas, expediente por dia e FAQs. Salvar torna os novos dados disponíveis nos próximos turnos. Não permite remover/trocar calendário de profissional com consulta futura. Valores e convênios só podem ser informados a partir de conteúdo aprovado; coleta/validação nominal automática de cobertura ainda é etapa futura.

## Conhecimento e identidade

Suba arquivos TXT ou Markdown UTF-8, até 200 KB cada e 30 por agente. Arquivos ficam em tabelas privadas com RLS; chunks são buscados por palavras/stemming em português (não busca semântica). Somente até três trechos de 800 caracteres entram na interpretação, além das FAQs/configuração e histórico limitado. Arquivos não executam ferramentas. Remover arquivo elimina texto e chunks/indexação do banco; respostas já registradas no histórico não são retroativamente apagadas por remover uma fonte. Não aceita PDF/Word nem uploads de prontuários.

A foto aceita JPG/PNG/WebP até 2 MB, redimensionada/comprimida no navegador e validada como imagem data URI no servidor. SVG e URLs externas são rejeitados. Nome/foto aparecem na identificação do painel e playground. Configuração pertence à organização, preservando o modelo multi-tenant para futuras clínicas; o painel atual continua por sessão administrativa, sem onboarding público ou contas individuais.

## Exclusão de conversa

Abra a conversa → Apagar conversa. Confira a lista de eventos e cadastros afetados e digite APAGAR. O alcance inclui a conversa no Supabase (mensagens, execuções, memória, notas/controles), sessões/replays/journals pertinentes no DO, lembretes, push pendentes, registros operacionais e **eventos gerenciados listados no Google, inclusive reservas ativas**. Cadastros usados por outra conversa ou consulta permanecem e o painel informa isso. Eventos externos/não gerenciados e conversas de outros contatos/tenants não são apagados.

Execução pendente ou operação de agenda incerta bloqueia a exclusão até se resolver. Depois da preparação, novos runs/controles ficam bloqueados; um journal durável permite Retomar exclusão após falha. Sucesso é mostrado após limpeza ativa e commit SQL. Hashes de requests apagados e da antiga conversa web ficam sem mensagens, nome ou telefone em claro para evitar reconstrução por replay; WhatsApp pode receber novas mensagens normalmente. Notificações já exibidas podem ser fechadas apenas no navegador que executou a exclusão. Mensagens no WhatsApp/aparelhos, retenção de LLM/Evolution e backups históricos dos provedores têm ciclos próprios e não são prometidos como apagados pela função.

## Lembretes e avisos

O ciclo atual entrega os lembretes na conversa fictícia, não no telefone digitado. O botão Simular agora permite testar sem esperar 24h. Após o lembrete, “sim”, “confirmo minha presença” ou “vou sim” confirma presença separadamente. Uma proposta de agenda tem precedência sobre uma resposta ao lembrete. Múltiplas consultas aguardando presença exigem seleção em versão futura; não confirmar arbitrariamente uma delas.

Ao remarcar, o lembrete da data antiga é substituído; cancelar remove o agendamento pendente. Google é consultado antes de entregar: exclusão externa cancela o lembrete e edição incompatível exige conferência, sem mandar a data antiga. A sincronização incremental completa de edições manuais ainda não foi implementada. Falhas são visíveis; uma tentativa de entrega incerta não é repetida cegamente. Pausa humana impede lembrete automático; processamento de mensagem concorrente também é bloqueado na RPC.

Push passa a incluir criação, remarcação e cancelamento, enfileirado depois do sucesso/reconciliação do Google e antes de encerrar o journal. Cancelamento abre o painel porque o evento foi removido. Conteúdo não mostra nome/telefone/motivo. Os aparelhos inscritos da organização recebem os avisos; filtros por profissional ainda não existem. Confirme entrega no Android antes de depender dos avisos.

## Dados e consistência

Estado de agenda e tarefas vivem no Durable Object já existente. Alarme acorda no próximo trabalho; atualização do painel também drena tarefas vencidas. Outbox durável copia resultados para `operational_appointments`/`operational_events`, com FK composta, RLS de leitura por membros e mutações exclusivas de backend. O espelho não substitui Google e não constitui transação distribuída.

Abertura do painel importa consultas de sessões de teste anteriores ainda presentes no DO; não cria eventos Google nem reenvia avisos de criação. Históricos de canais diferentes não são misturados. A importação inicial procura até 1000 contatos web; migração de grande volume requer paginação específica. Estado operacional tem limite de 1000 eventos retidos nesta demo.

`operator_messages` audita intervenções e lembretes. Cookies HttpOnly/Secure, validação de Origin, tenant fixado no ambiente e inspeção no backend. Identificação de operador é a sessão administrativa; não alegar identificação pessoal por conta individual nesta versão. O painel pode pausar conversas WhatsApp legadas, mas não envia respostas humanas por Evolution.

Memória estruturada continua durável. Prompt usa até seis mensagens recentes e 4800 caracteres de histórico (redação: quatro e 2400), além de campos atuais e instruções. Não é um teto exato de tokens de toda a requisição. Duas clarificações consecutivas sem resolução encaminham ao humano, evitando loop. Proposta expirada no playground é refeita com os dados conhecidos, exige nova confirmação e revalida Google.

## Verificação

- `npm run check`
- `OPERATIONS=1 NATURAL_LANGUAGE=1 node scripts/check-secretary-runtime.mjs`
- `node scripts/check-notifications-runtime.mjs`
- `supabase/tests/operations.sql` e `supabase/tests/panel_upgrade.sql`, com service_role, authenticated e anon, fixtures e rollback.
- `npm run cf:check`

Teste de recebimento físico do push e lembrete/resposta via WhatsApp real continuam pendentes. Não usar telefones fictícios para testar entrega externa.

# Testar agendamento conversacional — v0.7.0

## Ativação

1. Publicar v0.7.0, com ENABLE_CALENDAR_BOOKING=true (já em wrangler.jsonc).
2. No Google Auth Platform do projeto OAuth, incluir calendar.events em Acesso a dados,
   mantendo calendar.freebusy. Não trocar Client ID nem Client Secret.
3. No playground, clicar **Reconectar Google Calendar** e autorizar edição de eventos.
   O painel deve mostrar **Agenda habilitada para agendamentos**. A autorização antiga
   continua permitindo leitura, mas não novas operações de escrita.

## Roteiro, na mesma conversa

Use dados fictícios. A agenda DR ELON MUSK é uma agenda de demonstração; não altera
os profissionais fictícios do catálogo informativo da Clínica Aurora.

1. “Quero agendar uma consulta de Dermatologia para amanhã às 15h”.
2. Se solicitado: “Meu nome é Eduardo”. Leia o resumo e envie “confirmo”.
3. “Quero mudar o objetivo de dermatologia para retorno de cirurgia”. Leia e confirme.
4. “Quero remarcar a consulta para 05/10/2026 às 16h”. Use uma data futura de segunda
   a sexta. Leia e confirme.
5. “Minha consulta” consulta o evento atual no Google.

Os três resultados devem apresentar o mesmo identificador. A troca de motivo
preserva o horário. A remarcação preserva o motivo. Não são criados convidados,
convites de e-mail ou links de videoconferência.

Para consultar horários, durante a coleta informe só “amanhã” ou uma data completa.
Serão oferecidas até seis opções. Responda com data e horário completos. Para descartar
uma proposta, envie “não”. Isso não cancela uma consulta já criada.

## Regras implementadas

- Dermatologia, Retorno de cirurgia e Clínica geral; duração fixa de 30 minutos.
- Segunda a sexta, 08h–18h, São Paulo; início em hora cheia ou meia hora.
- Antecedência mínima de 30 minutos, horizonte de 90 dias; proposta vence em 10 minutos.
- Datas aceitas: hoje, amanhã, YYYY-MM-DD e DD/MM/YYYY. Hora: 15h, 15h30 ou 15:30.
- Uma consulta por conversa. Pedidos ambíguos não executam ações. Confirmar só executa
  a proposta atual, não instruções livres do modelo.
- O mesmo core atende playground e WhatsApp quando a Evolution estiver operacional.
- Handoff/pausa precede ferramentas de agenda.

## Persistência, conflitos e limites

Estado de consulta, proposta, operação e respostas idempotentes ficam no Durable Object
privado, isolados por organização, agente, calendário e contato. Supabase armazena mensagens,
runs e memória usando as RPCs existentes; não há migração nem tabela appointments nesta fase.
Google é a fonte do evento. Não há transação distribuída entre Google, DO e Supabase.
Se o histórico falhar após uma escrita Google, consulte “minha consulta” antes de tentar
outra ação. Não reprocessar cegamente runs falhos/interrompidos.

As operações do Ambern são serializadas por organização. Disponibilidade é verificada antes
na proposta e novamente ao confirmar. Alterações usam If-Match/ETag; evento modificado fora
não é sobrescrito silenciosamente. Uma chamada incerta mantém journal e consulta o marcador
no Google na próxima mensagem. Se não puder comprovar o resultado, bloqueia novas operações
para inspeção humana; não assume falha nem cria outro evento.

Isso não garante ausência de conflito se alguém criar outro evento diretamente no Google
no intervalo entre a consulta e a gravação: a API Google não fornece reserva atômica de vaga.
A validação desta versão deve usar a agenda demo sem outros sistemas gravando simultaneamente.

Não inclui cancelamento de consulta, feriados, buffers, múltiplos profissionais, seleção entre
várias consultas, espelho no Postgres, operador humano de reconciliação ou recuperação
automática de runs Supabase interrompidos. No playground, uma nova conversa/sessão tem outro
contato: faça todo o roteiro na mesma conversa. Não é configuração para atendimento clínico real.

# Cadastro guiado da clínica — MVP v0.15.0

Abra `/painel` → **Clínica e regras** com o acesso administrativo já existente. O médico não precisa operar o sistema: a Ambern pode preencher, revisar e manter os dados.

## Preenchimento

1. **Identidade:** nome da clínica/médico e secretária, foto, tom, endereço e contato. Só os dois nomes são essenciais nesta etapa.
2. **Equipe e agenda:** um ou mais profissionais, ID da agenda autorizado pela conta Google, dias e horários da clínica. Em preferências de cada profissional, é possível restringir serviços (um por linha) e usar expediente próprio, limitado ao da clínica. Não há nova autorização automática nem alteração da agenda conectada.
3. **Atendimentos:** nomes, duração de 15 a 180 minutos em passos de 15 e valor aprovado opcional. **Pagamento:** particular, lista ainda não confirmada, sem convênios ou lista aceita. Cadastre aliases para grafias alternativas. Não preencher uma lista não significa aceitar qualquer plano.
4. **Regras:** intervalo de até 120 min, antecedência de até sete dias e horizonte de até 365 dias; prazo para cancelamento/remarcação de até 168 horas. Valores 0 permitem alteração até a consulta. Nome/telefone permanecem essenciais; forma de pagamento pode ser opcional para particular. Gatilhos extras e duas tentativas sem avanço encaminham ao humano. Instruções técnicas são compiladas; a seção avançada preserva o prompt anterior.
5. **Conhecimento:** FAQs aprovadas entram no rascunho. TXT/MD mantêm o upload existente ao Supabase, até 200 KB/arquivo e 30 arquivos. Esses arquivos são base ativa imediatamente ao enviar/apagar, como informado na tela; não fazem parte do rascunho do formulário. PDF/Word e busca semântica são etapas futuras.
6. **Revisão:** confira pendências, resumo e instruções geradas. Clique **Aplicar configuração revisada**. Abrir/revisar/salvar rascunho não modifica o atendimento ativo.

## Rascunhos e edição simultânea

O rascunho fica no Durable Object privado da organização. Edições são salvas após uma pausa curta ou pelo botão manual e reaparecem ao recarregar. Dados administrativos não vão para localStorage. Se outra aba alterar o rascunho ou configuração ativa, a aplicação é bloqueada; recarregue e confira. Se a configuração ativa mudou, descarte o rascunho antigo e recomece com os dados atuais. Arquivos RAG são tratados separadamente.

Não remover profissional/trocar agenda enquanto houver consultas futuras ou operação pendente. Mudar horários/serviços/duração altera regras futuras, sem mudar eventos existentes. Remarcação mantém ID e duração da reserva; mudança de motivo também. Novas reservas usam a duração vigente. Não há migração de Supabase nem edição de secrets para esta versão.

## Conferência no playground

Depois de aplicar, faça estes testes com dados fictícios:

- Novo paciente: coleta, horário livre, proposta e confirmação; conferir evento no Google.
- Remarcação: outro dia/horário, confirmação e mesmo ID do evento.
- Cancelamento: confirmação, evento removido e aviso enfileirado.
- Convênio fora da lista: particular/outro plano; plano aceito por alias, sem garantir cobertura.
- Intervenção humana: gatilho/pedido explícito/duas tentativas sem avanço; pausa, painel e push para aparelho inscrito.

Lembretes ainda são simulados no chat web. Push requer inscrição e permissão no Chrome/Android; aceite do provedor não comprova exibição física. Conecte aparelhos em **Integrações**. O novo fluxo não é ativado automaticamente na Evolution. Supabase Auth individual, sincronização completa de eventos externos e implantação de novos tenants continuam etapas posteriores do piloto.

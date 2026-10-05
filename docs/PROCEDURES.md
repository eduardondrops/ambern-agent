# Procedimentos, profissionais, convênios e mapa — v0.16.0

No painel `/painel`, abra **Clínica e regras → 3. Atendimentos**. O catálogo de procedimentos é opcional e começa vazio nas clínicas que ainda não o cadastraram. O deploy não adiciona profissionais, cirurgias, convênios ou reservas à clínica existente.

1. Cadastre os profissionais e seus expedientes na etapa Equipe. Eles podem usar IDs de agendas próprias ou o mesmo ID da agenda geral compartilhada. A conta Google conectada precisa ter acesso de edição a essas agendas.
2. Cadastre os atendimentos que podem ser agendados, como avaliação e retorno, com duração e valor aprovados. Um procedimento cirúrgico não se torna automaticamente uma cirurgia agendável.
3. Cadastre a lista geral de convênios e seus aliases, quando a clínica confirmar a aceitação.
4. Adicione cada procedimento: nome, aliases, informação administrativa, atendimento de avaliação e profissionais que o realizam. Para cada vínculo, use as regras gerais de pagamento ou escolha convênios específicos/particular.
5. Confira o mapa e salve o rascunho. A revisão mostra vínculos incompletos, convênios ausentes e avaliações incompatíveis com o profissional. Aplique apenas a revisão completa.

O mapa tem busca, filtros por tipo, zoom, seleção, detalhes e lista acessível. Arraste os nós ou o fundo para organizar. Os vínculos são persistidos no rascunho da organização; posições e zoom são temporários nesta sessão. Um nó de agenda representa cada ID único; dois médicos ligados ao mesmo nó compartilham os bloqueios dessa agenda. Isso impede simultaneidade dentro da aplicação, mesmo que a clínica queira permitir consultas simultâneas de médicos distintos. Nesse caso, configure agendas distintas.

## Exemplo exclusivamente fictício

Rinoplastia → avaliação clínica → Dr Elon → Unimed/particular → agenda geral. Dra Roberta não está vinculada a esse procedimento. Esses nomes e vínculos servem somente para explicar a configuração e para os testes automatizados.

“Vocês fazem rinoplastia?” recebe uma resposta baseada no catálogo, informa o profissional vinculado e oferece uma avaliação. O interesse fica na sessão durável; “sim” inicia a coleta administrativa, sem criar evento. A secretária localiza/confirma o cadastro, recolhe pagamento, seleciona apenas profissionais compatíveis e consulta horários. Só cria a avaliação depois de mostrar paciente, atendimento, procedimento de interesse, profissional, data e duração e receber nova confirmação explícita.

Convênio aceito não garante cobertura. O vínculo específico pode restringir um convênio aceito por outros médicos da clínica. Pagamento desconhecido ou incompatível exige esclarecimento/alternativa, e a ferramenta de agenda também valida essa combinação. Duas tentativas sem avanço preservam o encaminhamento à equipe.

## Fontes e persistência

- Configuração e rascunho: Durable Object privado da organização, com a revisão/fingerprint existente. Não existe novo banco, migration ou secret.
- RAG: continua oferecendo até três trechos administrativos relevantes. Arquivos não escolhem médico/calendário nem autorizam ferramentas. Cadastre no editor os vínculos aprovados; não se extrai automaticamente uma relação de cobertura de um texto livre.
- Diálogo: mantém o interesse como campo estruturado, sem mandar o catálogo completo de procedimentos ao modelo a cada turno. Perguntas literais sobre disponibilidade usam fatos do servidor. Nomes e aliases diferenciam tópicos; pedidos ambíguos exigem esclarecimento e orientação clínica segue para humano.
- Agenda: avaliação e metadados privados de procedimento/profissional/modalidade no evento gerenciado, além do índice e espelho operacional existentes. Conversa e resposta seguem o histórico Supabase. O nome do convênio não transforma o cadastro booleano legado em uma carteira de beneficiário.
- Remarcação: preserva ID, duração e procedimento. Alterar o atendimento para outro tipo remove o vínculo antigo de procedimento, mantendo data/hora. A descrição gerenciada acompanha o atendimento; notas manuais na descrição de eventos gerenciados podem ser substituídas pela atualização.
- Mudança de catálogo durante uma proposta: revalida vínculos antes da criação. Pergunta sobre outro procedimento durante uma proposta invalida sua autorização pendente e exige reapresentação, sem reservar a consulta antiga com um “sim” fora de contexto.

Remoção de metadados privados usa PATCH com null conforme [documentação da Google Calendar API](https://developers.google.com/workspace/calendar/api/guides/extended-properties). Eventos antigos sem esses novos campos continuam legíveis.

## Verificação

`npm run check` cobre configuração, rascunho, grafo, editor, consentimento, reinício, convênios por profissional, alteração de catálogo e agenda compartilhada. `PROCEDURES=1 ONBOARDING=1 NATURAL_LANGUAGE=1 OPERATIONS=1 node scripts/check-secretary-runtime.mjs` percorre publicação do catálogo, conversa, OAuth, gravação/leitura dos novos metadados, troca de motivo, remarcação e cancelamento no workerd, com upstreams simulados. Não altera eventos reais nem envia WhatsApp. A ativação do novo fluxo na Evolution e a validação com cada clínica permanecem etapas distintas.

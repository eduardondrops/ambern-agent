# Demonstração Lorenzo

Ana usa o prompt de atendimento e a base RAG desta pasta. PLAYGROUND_DEMO_PROFILE=lorenzo-v2 aplica a configuração uma única vez no DO já existente, preservando ID principal, Google Calendar conectado, tokens, consultas e histórico. Depois disso, edições feitas no painel prevalecem. Remover a variável não reverte automaticamente a personalização: restaure pelo painel se necessário.

Expediente demo: seg–sex 08–18, São Paulo. Avaliações/retornos de 30 minutos, mantendo a duração atual do engine. Só avaliações e retornos são agendáveis; serviços clínicos/hospitalares/domiciliares ficam no RAG, sujeitos à avaliação e à equipe.

Nova conversa no playground é recomendada para evitar retomar pedidos antigos da Clínica Aurora. Não apaga as conversas nem zera a agenda.

Teste: apresentação → serviços/endereços → preço/convênio desconhecidos → avaliação → dados fictícios → disponibilidade real → proposta → confirmação. Testes de mutação devem usar upstreams simulados; não criar/cancelar eventos reais sem solicitação específica de teste.

A migração v1 → v2 atualiza apenas o system prompt e preserva demais configurações do painel. Relatos espontâneos são guardados literalmente no histórico e, para novas reservas, como metadado privado ambernReport no evento, sem entrar no título/push. Não são diagnósticos. Cancelar, remarcar ou listar exige localizar cadastro existente; cadastro desconhecido não é criado para essas operações.

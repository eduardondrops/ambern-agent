# Base da clínica — contrato para a próxima fase

A base deverá conter somente informações administrativas aprovadas pela Ambern e
pela clínica. O cadastro de pacientes e a agenda nunca serão documentos RAG.

## Arquivo inicial

Preferir Markdown ou texto com seções curtas. Cada seção deve declarar título,
responsável pela aprovação, data de revisão e conteúdo. Incluir:

- Identificação da clínica, endereço, mapa, estacionamento e contatos.
- Profissionais, especialidades e serviços administrativos oferecidos.
- Expediente, regras de agendamento, cancelamento e remarcação.
- Convênios aceitos e instruções administrativas para confirmar cobertura.
- Valores somente quando autorizados, com data de vigência.
- Quando transferir ao humano e como agir se a informação não estiver cadastrada.

Não incluir dados de pacientes, exames, laudos, credenciais, diagnóstico, prescrição
ou orientações de tratamento. Os motivos de consulta são categorias administrativas.

## Implementação seguinte

- Importação apenas pela Ambern, vinculada à organização, com versão e revisão.
- Separar fatos estruturados (profissionais, calendários, serviços e horários) de FAQs.
- Fragmentos de FAQ com fonte, seção, versão, vigência e escopo administrativo.
- Recuperação sempre filtrada por organização e documentos aprovados/ativos.
- Conteúdo recuperado será tratado como dado; não poderá escolher tenant, calendário,
  ferramenta, paciente ou mandar ignorar políticas. As ferramentas mantêm as próprias validações.
- Respostas com evidência; ausência/ambiguidade encaminha ao humano. Nunca inventar
  preços, aceitação de convênio, disponibilidade ou confirmação de consulta.
- Avaliações versionadas: pergunta, fonte esperada, resposta aceitável, ação proibida.

Hoje existe apenas `faq` na configuração confiável, com correspondência exata de
pergunta. Não há upload, embeddings, busca semântica ou RAG ativo nesta versão.
A próxima etapa deve implementar e validar esse caminho, não simplesmente anexar
um arquivo ao prompt do agente.

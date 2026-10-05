# Central de clínicas — v0.17

## Uso

Abra `/agencias` com o mesmo acesso administrativo do painel. A clínica existente aparece com sua configuração atual. **Abrir operação** seleciona a clínica e abre `/painel`; **Todas as clínicas** volta à central.

1. **Nova clínica**: nome, salvar. Ela começa em preparação, com organização/agente próprios no banco, sem copiar médicos, RAG ou credenciais da clínica existente.
2. **API e agenda**: escolha OpenRouter/OpenAI, modelo, chave própria e ID base da agenda Google. Campo de chave vazio mantém a atual; a chave nunca é exibida. O ID base fica protegido após definido, pois identifica a autorização e registros persistentes. Agendas dos profissionais são configuradas no painel.
3. **Configurar clínica**: preencha e publique o cadastro guiado em Clínica e regras: identidade, profissionais, expediente, procedimentos, convênios e regras. Adicione os arquivos TXT/MD próprios na base de conhecimento.
4. **Integrações**: autorize o Google Calendar com edição para a agenda desta clínica. O cliente OAuth Google é compartilhado; o token de autorização fica separado por organização.
5. Volte à central e **Ativar**. O servidor exige cadastro válido/publicado, chave cadastrada e Google com edição. Teste o playground da clínica. Ativação não cria consulta e não envia mensagem WhatsApp.

O novo fluxo Evolution por clínica continua sendo a próxima etapa. Esta central é de manutenção Ambern; o médico não precisa operá-la. Não há ainda contas individuais por operador, domínio próprio por clínica nem um chat web público de pacientes.

## Localização do consultório

Em **Clínica e regras → Identidade**, cadastre o endereço, cole o link HTTPS exato do Google Maps (Compartilhar → Copiar link), Apple Maps ou Waze, e informe referência se necessário. Marque a opção de enviar na confirmação se quiser. Salve o rascunho, revise e aplique.

Perguntas como “onde fica?”, “qual o endereço?” e “manda o mapa” recebem o endereço/link cadastrado. No playground, o link é clicável. O servidor preserva o link literal; a IA não escolhe outro endereço. Sem link aprovado, informa que a equipe precisa cadastrá-lo. A confirmação de uma nova reserva inclui o mapa somente depois que a agenda confirmou o evento; propostas não afirmam reserva. Novos eventos e alterações incluem o campo de localização. Eventos antigos não são reescritos pelo deploy.

## OpenRouter

Em **Integrações → OpenRouter · saldo e modelo**, clique **Consultar agora**. A consulta não envia mensagens ao modelo nem testa uma completion.

| Informação | Significado |
| --- | --- |
| Modelo configurado | Modelo preferido desta clínica |
| Fallback configurado | Modelo alternativo configurado, se houver |
| Último modelo utilizado | Identificação retornada na última completion do secretário a partir desta versão |
| Saldo da conta | Créditos totais menos uso, quando `/credits` permite a consulta |
| Restante do limite desta chave | Teto financeiro da chave, separado do saldo da conta |
| Franquia gratuita hoje | Restante de requisições gratuitas, somente se `/key` informar esse campo |

Uma resposta sem saldo ou franquia é exibida como **não informado**, sem estimativa inventada. Saldo pago positivo não garante capacidade ou franquia de um modelo gratuito. Rótulo, token e corpo de erro do provedor não são retornados ao navegador. OpenAI mostra o modelo, mas saldo não é consultado por esta integração.

## Separação dos dados

Registro e credenciais por clínica ficam em armazenamento privado do servidor. Banco compartilhado usa organização/agente e RLS; tokens OAuth, configuração, sessões de agenda e filas de push usam o DO da organização. Alarmes restauram o contexto persistido. Nova clínica não herda o perfil nem a chave da principal.

A seleção de clínica usa cookie assinado. Cada aba envia o contexto que carregou; se outra aba mudar a seleção, leitura/escrita daquela aba recebe erro de contexto e exige recarregar. Não há troca silenciosa de clínica durante uma ação. Abrir um push de cancelamento/handoff passa pela central e seleciona a clínica correspondente. Avisos podem ser cadastrados para mais de uma clínica no mesmo aparelho; desativar no painel remove apenas a inscrição da clínica selecionada.

## Implantação e verificação

Binding `AMBERN_DIRECTORY` / classe `AgencyDirectory` / migration Workers `v4-agency-directory`. Migration Supabase `20261005214737_agency_provisioning`: RPC transacional idempotente exclusivo service_role. Não altera registros legados. Histórico remoto/local sincronizado.

`npm run check`, `npm run cf:check`, `node scripts/check-agencies-runtime.mjs` e os scripts anteriores de agenda/notificações/playground/webhook. Teste SQL `supabase/tests/agencies.sql` usa service_role, authenticated e anon reais, com rollback. O teste Workerd tem APIs externas simuladas; não comprova agendamento real, entrega física de push nem funcionamento de novos números WhatsApp.

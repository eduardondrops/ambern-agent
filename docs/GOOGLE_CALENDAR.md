# Conectar a agenda de demonstração

A agenda escolhida pelo usuário é **Agenda Dr Elon Musk**. Seu ID e o callback
já estão em wrangler.jsonc. Não há credenciais Google no repositório.

## Configuração no Google Cloud

1. Selecione/crie um projeto em https://console.cloud.google.com/ e ative Google Calendar API.
2. Configure Google Auth Platform: nome Ambern Agent, e-mail de suporte e contato.
   Para teste com conta pessoal, use público externo e adicione a conta que é
   proprietária da agenda como usuário de teste.
3. Em acesso a dados, configure o escopo
   `https://www.googleapis.com/auth/calendar.freebusy`.
4. Em Clientes, crie um cliente OAuth do tipo **Aplicativo da Web**.
5. Cadastre exatamente este URI de redirecionamento autorizado:

   `https://ambern-agent.eduardonunesdrops.workers.dev/api/calendar/callback`

6. Guarde o ID e o segredo do cliente. No Cloudflare, Worker ambern-agent,
   Settings → Variables and Secrets, cadastre como secrets:
   `GOOGLE_CLIENT_ID` e `GOOGLE_CLIENT_SECRET`. Publique a configuração.
   Não envie os valores pelo chat nem os coloque no frontend ou no Git.
7. Abra `/playground`, entre com o código administrativo existente e clique
   **Conectar Google Calendar**. Escolha a conta proprietária da agenda e
   autorize a leitura de disponibilidade. A tela volta ao playground.
8. Consulte uma data no painel Google Calendar e compare os intervalos ocupados
   com a agenda. Nenhum evento é criado por esse teste.

Documentação oficial:
https://developers.google.com/identity/protocols/oauth2/web-server
https://developers.google.com/workspace/calendar/api/v3/reference/freebusy/query

## Comportamento e limites

O conector Google Calendar no ChatGPT e o Worker têm autorizações independentes.
O backend armazena access/refresh tokens no Durable Object privado da organização;
o navegador recebe apenas o URL de consentimento e o resultado. Tokens nunca
entram na memória conversacional ou no prompt. Não há migração de banco nesta etapa.

Consulta limitada ao ID configurado pelo servidor, de hoje até 90 dias adiante,
no fuso America/Sao_Paulo. Não retorna títulos ou participantes. Falhas por calendário
não são interpretadas como agenda livre. Trocar organização, cliente OAuth ou ID
da agenda exige nova autorização. A permissão OAuth pode abranger outras agendas
da conta, mas o endpoint do Ambern só consulta o ID configurado.

O painel mostrar autorização salva não garante que ela ainda esteja válida no Google.
Uma autorização revogada exige reconexão. Para revogar, remova o acesso do aplicativo
na sua Conta Google. Apenas um fluxo de conexão fica pendente por organização;
iniciar outro invalida o link anterior. A sessão de administração ainda é compartilhada
de demonstração; autenticação individual por operador é futura.

**Horário sem bloqueio não é vaga de consulta.** O chat ainda não usa esta consulta,
nem cria, remarca ou cancela eventos. Antes de ativar reservas, faltam associação
profissional/calendário, expediente/duração/buffers, resolução de datas, confirmação
explícita, idempotência, controle de concorrência e reconciliação com o banco.
O catálogo fictício de profissionais não foi renomeado ao selecionar a agenda.

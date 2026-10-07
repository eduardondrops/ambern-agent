# Integrar a recepção Ambern em um site

O widget é uma bolinha que abre o chat dentro do site. Ele conversa com **o mesmo agente da clínica**: instruções, RAG, procedimentos, profissionais, convênios e Google Calendar configurados na Ambern. O backend permanece no Cloudflare; o site instala um script. Não precisa hospedar este repositório nem criar outro agente.

Este repositório é privado. Se a IA do seu site não tiver acesso ao GitHub, use o [guia público de instalação](https://ambern-agent.eduardonunesdrops.workers.dev/widget/integration.html), com as mesmas instruções e um exemplo React disponível.

## Instrução pronta para a IA que desenvolve o site

> Integre o widget oficial da Ambern seguindo este documento: https://github.com/eduardondrops/ambern-agent/blob/main/docs/WIDGET_INTEGRATION.md. Adicione uma única vez o script de instalação obtido no painel Ambern → Integrações → Chat no seu site. Preserve os atributos data-widget, data-color e data-position fornecidos pelo painel. O widget deve aparecer em todas as páginas desejadas, funcionar em celular e abrir em uma janela dentro do site. Use o backend Ambern existente. Confira o domínio autorizado, a política CSP do site e a delegação de microfone se houver gravação. Em React/Next, instale no layout compartilhado, evitando duplicação ao navegar. Solicite ao responsável somente o código público do widget e o domínio, sem credenciais administrativas ou de IA. Valide abertura, fechamento, teclado, navegação e a conversa em um domínio autorizado.

## 1. Preparar a clínica — uma vez

1. Abra a clínica correta na central Ambern e entre no **Painel → Integrações → Chat no seu site**.
2. Cadastre os endereços do site, um por linha. Exemplo: `https://clinica.com.br` e `https://www.clinica.com.br`. Eles são endereços distintos; inclua ambos se usados. Sem `/contato`, caminhos, curingas ou barra adicional. O painel aceita a barra final e normaliza.
3. Para desenvolvimento, pode cadastrar `http://localhost:3000`, com a porta exata, ou um domínio HTTPS de prévia. Um domínio novo de prévia precisa ser cadastrado também.
4. Escolha cor, lado da bolinha, marque **Ativar atendimento no site** e salve.
5. Copie o código exibido. O identificador em `data-widget` é público, identifica esta integração e permanece estável. Cada clínica possui o seu.

Novas integrações começam desativadas. A clínica precisa estar ativa, com o agente configurado e a agenda Google autorizada para edição. O site recebe somente a identidade pública da clínica e uma sessão do próprio visitante.

**Prévia no próprio Worker:** clique em **Incluir este endereço para prévia**, ative, salve e abra **Abrir prévia**. Essa prévia usa a agenda conectada: confirmar uma proposta pode criar ou alterar uma consulta. Use dados de teste e confira o pedido antes de confirmar.

Alterar a configuração ou desativar a integração revoga as sessões anteriores, inclusive respostas enfileiradas antes da alteração. Uma operação já aceita pelo Google permanece na agenda.

## 2. Instalar — HTML, WordPress ou construtor

Cole **o código do painel**, uma vez, antes de `</body>`. Esta é a forma do código; substitua o identificador pelo que aparece no painel:

```html
<script
  src="https://ambern-agent.eduardonunesdrops.workers.dev/widget/embed.js"
  data-widget="SEU_IDENTIFICADOR_PUBLICO"
  data-color="#6654c0"
  data-position="right"
  defer
></script>
```

Não use o endereço GitHub como `src`: ele contém o projeto e as instruções. O script pronto é servido pelo Worker.

Em WordPress, use a área de scripts do rodapé ou um bloco HTML que permita scripts. Em construtores, use **código personalizado no final do body**. A instalação deve sobreviver às atualizações do tema.

O script cria uma bolinha acessível e carrega a janela somente quando ela é aberta. Shadow DOM e iframe separam os estilos do chat dos estilos do site. Fechar mantém a conversa; reabrir continua o atendimento. A interface é responsiva e respeita redução de movimento.

## React e Next.js

Em React, há um componente copiável em [examples/widget/AmbernChat.tsx](https://ambern-agent.eduardonunesdrops.workers.dev/widget/react.txt). Instale uma vez no layout compartilhado:

```tsx
<AmbernChat widgetId="SEU_IDENTIFICADOR_PUBLICO" />
```

Em Next.js, pode usar diretamente o `Script` do framework, no layout:

```tsx
import Script from 'next/script';

<Script
  id="ambern-chat"
  src="https://ambern-agent.eduardonunesdrops.workers.dev/widget/embed.js"
  data-widget="SEU_IDENTIFICADOR_PUBLICO"
  data-color="#6654c0"
  data-position="right"
  strategy="afterInteractive"
/>
```

Escolha uma forma de instalação. O loader evita duplicação na mesma página; não precisa recriar o widget a cada troca de rota. O exemplo React remove o widget quando o componente sai da página.

## Personalização e controle do site

| Atributo/API | Uso |
|---|---|
| `data-widget` | ID público copiado do painel. Obrigatório. |
| `data-color` | Cor hexadecimal com seis dígitos; código do painel já a inclui. |
| `data-position` | `right` ou `left`; código do painel já o inclui. |
| `data-label` | Texto acessível da bolinha, por exemplo “Conversar com a recepção”. |
| `window.AmbernChat.open()` | Abrir através de outro botão do site, depois de o script carregar. |
| `window.AmbernChat.close()` | Fechar a janela, mantendo a conversa. |
| `window.AmbernChat.destroy()` | Remover janela, eventos e bolinha em uma desmontagem SPA. |

A configuração salva no painel é aplicada quando o chat abre. Após mudar cor/lado, copie novamente o código para atualizar também a bolinha antes da primeira abertura.

## CSP e áudio

Se o site usa Content Security Policy, autorize `https://ambern-agent.eduardonunesdrops.workers.dev` em `script-src` e `frame-src`. O estilo isolado da bolinha requer uma política que permita seu `<style>`; em uma política com nonce, atribua o mesmo nonce permitido ao script de instalação. O loader o copia para o estilo. Não substitua a política inteira do site por uma política permissiva.

A gravação requer HTTPS, consentimento do usuário e permissão de microfone delegada ao iframe. O loader já define `allow="microphone https://ambern-agent.eduardonunesdrops.workers.dev"`. Se o site impõe `Permissions-Policy: microphone=()`, o desenvolvedor deve autorizar explicitamente o Worker nessa política. O componente abre o pedido de microfone somente após o clique do visitante. Fechar a janela cancela uma gravação e uma permissão ainda pendente. Também é possível anexar um áudio pronto.

Texto e anexos seguem a fila do agente: 5 segundos de silêncio, teto inicial de 20 segundos para agrupar mensagens. Até seis envios de interface em voo, 6 MB por arquivo, gravação de até 90 segundos. Formatos de mídia suportados e política de documentos: [https://github.com/eduardondrops/ambern-agent/blob/main/docs/INBOX_MEDIA_CLIENTS.md](https://github.com/eduardondrops/ambern-agent/blob/main/docs/INBOX_MEDIA_CLIENTS.md). Documentos e imagens seguem para conferência humana; não confirmam pagamento nem geram interpretação clínica. Limites/indisponibilidade do provedor continuam aplicáveis.

## Histórico, pacientes e intervenção

A sessão do visitante funciona sem cookies de terceiros nem login administrativo. A capacidade de acesso fica no `sessionStorage` da janela do chat, dura até 24 horas e é limitada à clínica, domínio e conversa. Recarregar a mesma aba ou fechar/reabrir a bolinha mantém o atendimento quando esse armazenamento está disponível. Se o navegador o bloquear, a conversa continua enquanto a janela estiver carregada. Outra aba, outro aparelho ou expiração abre outro atendimento.

O visitante pode marcar uma consulta e, na mesma sessão, mudar motivo, remarcar e cancelar **suas próprias consultas**, sempre com confirmação e resultado real da ferramenta. Informar um telefone não autoriza recuperar consultas de outro atendimento. Para essas consultas, o agente encaminha à equipe para conferir identidade. Uma evolução futura com verificação do telefone pode permitir retomada entre dispositivos.

No painel, as conversas do site aparecem em **Conversas** e em **Clientes → Site**, com os dados coletados. A equipe pode assumir, enviar resposta pelo painel e retomar a IA. O visitante recebe a resposta humana na janela. O visitante não pode retomar a IA nem acessar controles internos. Exclusão operacional remove histórico, arquivos, identidade do visitante e dados vinculados pelo fluxo existente.

Os avisos ao médico de criação, remarcação e cancelamento usam o push da clínica já configurado. O widget não envia aviso ao visitante com a aba fechada; lembretes automáticos de 24h para o canal site ficam desativados neste MVP. O canal WhatsApp/Evolution existente permanece independente.

## Proteções e requisitos do backend

- Worker, banco e LLM permanecem na infraestrutura Ambern. Chaves Supabase, OpenRouter e código administrativo ficam no backend.
- Tenant/agente são resolvidos por registro privado a partir do ID público do widget. Sessão administrativa e seleção de clínica do navegador não definem o tenant de um visitante.
- Sessões assinadas, restrição de iframe por domínio, validação de origem do `postMessage`, limites duráveis por integração/IP e fila com idempotência. Permitir um domínio protege a incorporação no navegador; não equivale a autenticar um robô. Limites de MVP: 15 novas sessões/IP/hora, 40 mensagens/IP/minuto, 120 mensagens/clínica/minuto e 2.000 envios/clínica/dia. Acesso a histórico/anexos também tem limite. Esses limites contam tentativas de envio, não chamadas de IA ou saldo.
- Arquivos privados são baixados com a capacidade do próprio visitante; sem URLs públicas ou tokens na URL. Snapshot público exclui modelo, memória interna, caminhos Storage e auditoria de controles.
- A integração funciona com `AMBERN_DIRECTORY`, `CONVERSATION_INBOX`, `GOOGLE_CALENDAR_CONNECTIONS` e os secrets já existentes. Não exige nova chave no site nem uma nova conta de provedor. Em instalação nova do backend, aplique as migrations e configure a clínica conforme o README.

## Conferência antes de publicar o site

Abra uma página HTTPS autorizada em computador e celular. Confira bolinha, cor/lado, teclado/Escape e fechamento com retorno de foco. Envie mensagens em sequência e recarregue a aba. Confira os registros em Clientes → Site. Teste nome/telefone, convênio, disponibilidade e proposta; confirme uma consulta de teste, confira no Google e depois teste remarcação e cancelamento. Valide áudio e anexos no navegador escolhido. Uma nova sessão usando o mesmo telefone não deve revelar outro atendimento.

Se a bolinha não aparecer, confira ID público, script e CSP. Se a janela não abrir, confira domínio exato, integração ativada, clínica ativa e status das integrações no painel. Incluir `www`, porta ou outro domínio de prévia exige uma entrada própria.

Validações automatizadas: `npm run check`, `npm run cf:check`, `node scripts/check-widget-runtime.mjs` e `supabase/tests/website_widget.sql` (roles reais e rollback). Workerd simula provedores; não substitui a conferência no site final.

Referências de navegador/framework: [CSP frame-ancestors](https://developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Headers/Content-Security-Policy/frame-ancestors), [postMessage](https://developer.mozilla.org/en-US/docs/Web/API/Window/postMessage), [Next Script](https://nextjs.org/docs/app/api-reference/components/script).

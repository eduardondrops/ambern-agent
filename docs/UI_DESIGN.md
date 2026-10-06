# Interfaces Ambern — v0.18.0

Central `/agencias`, painel `/painel` e laboratório `/playground` compartilham uma linguagem visual: grafite, superfícies claras, detalhes em terracota, ícones SVG e sombras discretas. A referência fornecida pelo usuário orientou a hierarquia, o uso de fotografias e o espaço entre elementos; não foi copiada como interface.

## Organização e interação

- Central: galeria de clínicas, identificação da seleção atual, estado e conexões em cada card, busca e modal de criação/configuração. Foto aprovada em Clínica e regras é carregada sob sessão administrativa pelo endpoint read-only `/api/agencies/photo?id=...`, com resolução de organização no registro confiável. Sem foto, iniciais. Sem cópia de fotos ou prompts no registro central.
- Painel: navegação SVG, visão geral com banner, métricas, pendências e consultas; listas, agenda, integrações e cadastro seguem a mesma identidade. Resizer, atalhos de teclado, exclusão com prévia/confirmador, paginação e controles humanos preservados.
- Playground: conversa em primeiro plano; memória/controle/execução/agenda acima das notificações na lateral. Banner somente na conversa vazia. Cabeçalho/identidade e profissionais vêm da clínica selecionada. Indicador de processamento, botão ocupado e retorno ao clique.
- Animações curtas de entrada, modal e clique. `prefers-reduced-motion` remove animações e transições; foco de teclado permanece visível. Navegação móvel não comprime os textos dos botões.

`src/ui-design.ts` contém tokens, ícones e retorno ao clique; `src/ui-layout.ts` contém composições por superfície. Os estilos especializados de onboarding/mapa permanecem e a apresentação compartilhada é aplicada depois deles. Fontes do sistema, sem requisição a fornecedores de fontes ou bibliotecas de animação adicionais.

## Banners e origem

Imagens decorativas geradas com a ferramenta nativa de geração de imagens. Não representam a clínica real, seus profissionais ou pacientes. Texto é HTML acessível, não texto embutido nas imagens. PNGs gerados foram convertidos para WebP, 2048 × 683, qualidade 86, sem edição de conteúdo. Os dois assets finais somam aproximadamente 225 KiB e são publicados pelo recurso de assets estáticos do Cloudflare Workers.

- `public/assets/clinic-banner-v1.webp`: recepção contemporânea; banner da central, visão geral e acesso do painel.
- `public/assets/studio-banner-v1.webp`: composição cerâmica abstrata; conversa vazia e acesso do playground.

### Prompt — recepção

Use case: photorealistic-natural. Asset type: wide decorative banner for the premium Ambern clinic management dashboard, production website background. Primary request: an elegant contemporary medical clinic reception interior, architectural editorial photography, quietly premium and welcoming. Warm ivory limewash walls, light natural oak reception desk, subtle charcoal metal, sculptural neutral chairs, one muted terracotta ceramic vase and a small indoor plant. Soft late-morning daylight, natural fine material grain, thoughtful restrained composition. Wide landscape image; main desk and softly lit hallway on the right half, left half calm light wall with generous negative space for HTML copy overlay. No people, no clinical equipment, no medical procedure, no text, no logos, no watermark. Crisp professional architecture photo, not illustration or UI screenshot. Broad crop-safe framing usable at banner ratio 3:1.

### Prompt — laboratório

Use case: stylized-concept. Asset type: wide premium website banner for Ambern Agent conversation playground, decorative image, no UI. A refined abstract sculptural arrangement suggesting a calm conversation: two softly rounded interlocking ivory ceramic ribbon forms and one muted burnt terracotta orb, set on warm off-white travertine with subtle charcoal background accent at the right. Editorial still-life studio photography, realistic ceramic texture, soft diffused daylight, architectural shadow and generous breathing room. Wide landscape crop-safe ratio 3:1. Objects arranged in the right third; left two thirds are calm pale warm neutral negative space for HTML heading. Restrained premium European design sensibility, understated and tactile, cohesive with a contemporary warm oak medical reception. No glowing effects, no neon, no robot, no people, no text, no typography, no watermark, no logo, no UI mockup.

## Verificação

211 testes existentes e novos, lint/typecheck, build e bundle Wrangler. Workerd: central multi-clínica, playground/agenda e webhook/intervenção, com serviços externos simulados. Navegador Chromium: 1440, 768 e 390 px; busca, modal, navegação, recolhimento lateral, resizer por teclado, paginação, chat/memória/pausa/retomada e clique animado; sem erro JavaScript ou overflow da página nos percursos. Dados e APIs de navegador simulados, sem criar clínica, consulta ou mensagem real na produção. Não representa validação de entrega em WhatsApp/Android físico.

Não houve mudança de esquema, credenciais, regras de atendimento, OAuth, RAG ou configurações publicadas de clínicas.

Produção confirmada em 06/10/2026 pelo PR #3: health 0.18.0, CI/Workers Builds principal aprovados, ambos os WebP disponíveis, três interfaces autenticadas renderizadas em Chromium e configuração/RAG/rascunho/Google com fingerprint preservado. Nenhuma mensagem, clínica ou consulta foi criada/alterada na produção para testar.

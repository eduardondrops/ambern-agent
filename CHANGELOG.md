# Changelog

## 0.2.0 — 2026-09-29

Base funcional de atendimento por texto com resposta real confirmada no WhatsApp.

- Cloudflare Worker, webhook Evolution autenticado e envio de texto.
- Coordenação por conversa e deduplicação persistida em Durable Objects SQLite.
- Gateway OpenRouter/OpenAI, classificação validada e respostas administrativas controladas.
- Persistência Supabase, isolamento por tenant e pausa para humano.
- Correções de fetch no Cloudflare, charset UTF-8 e compatibilidade com segredo configurado.
- 27 testes e smoke de runtime com integrações simuladas.

Limites: não inclui áudio, agenda, dashboard ou recuperação automática de envios incertos. Confirmação de envio real obtida por reprocessamento; automação completa do canal ainda precisa de evidência específica. Ver STATUS.md.

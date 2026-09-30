# Entrada de texto e extensão futura para áudio

## Contrato já usado

O núcleo `respond(Input, Repository, Provider)` recebe `{request_id, contact, message}`.
`message` é texto normalizado; memória e tools não precisam conhecer WhatsApp ou mídia.
`src/evolution.ts` valida webhook/instância e deriva request_id estável de tenant,
instância, contato e ID original da mensagem. `src/memory.ts` funciona sobre texto.

## Áudio — backlog aberto, não implementado

Acrescentar um adapter de mídia antes de `respond`, sem criar outro agente ou outra memória:

1. Identificar audioMessage após validar autenticação, instância, fromMe e contato.
2. Reservar o ID original no coordenador para deduplicar também a transcrição.
3. Obter mídia somente pela Evolution configurada; não buscar URLs arbitrárias do payload.
4. Aplicar limites de tamanho/duração, formatos permitidos, timeout e política de retenção.
5. Um serviço `Transcriber` converte bytes + MIME + idioma opcional em texto.
6. Validar texto com os mesmos limites do Input e encaminhar para o fluxo existente,
   preservando request_id e contact. Não gerar novo ID para a transcrição.
7. Em falha/áudio inaudível, pedir texto sem atualizar memória com conteúdo inventado.
8. Responder por texto inicialmente; síntese de voz é outro recurso, independente.

Decisões pendentes: provedor/custo, limites, armazenamento temporário, consentimento
para enviar áudio ao provedor e testes com português real. Base64 não transcreve.
Atualmente áudios continuam ignorados e Base64 permanece desligado.

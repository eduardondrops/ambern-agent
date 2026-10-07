# Mensagens, anexos e clientes — v0.19.0

No playground, o paciente pode enviar mensagens em sequência. Cada original entra em `conversation_inbox`; um Durable Object por organização, agente e conversa agenda o processamento depois de 5 s de silêncio, com teto inicial de 20 s. Não há timer no navegador responsável pela persistência. Recarregar a página não perde a fila. O modelo recebe um conjunto limitado, sem reler todos os originais históricos.

Novas mensagens durante a geração mudam `inbound_revision`. O banco recusa a resposta e a alteração de agenda obsoletas; os originais retornam à fila. Antes de gravar no Calendar, a versão é verificada e o início da escrita é registrado. Mensagens recebidas depois desse ponto constituem um novo pedido: uma integração já iniciada não pode ser desfeita pela simples chegada de outra mensagem. O journal continua impedindo repetição de mutações e confirmação sem resultado verificado.

## Áudio e documentos

- Gravador: até 90 s. Arquivos: até 6 MB; OGG, MP3, WAV, M4A, WebM, JPG, PNG, WebP, PDF e TXT. Arquivos executáveis, HTML, SVG e formatos não reconhecidos são recusados. A extensão não define o tipo.
- Áudio usa o binding `AI`, modelo `@cf/openai/whisper`; não precisa de outra chave no Worker. A transcrição literal passa pelo mesmo limite administrativo do texto. Indisponibilidade, silêncio/resposta vazia ou texto excessivo encaminham ao humano.
- Imagens/PDF/TXT têm somente categoria e confiança reconhecidas. Recibo → conferência humana, sem validar pagamento. Exame/laudo/receita → profissional, sem interpretação. Arquivo ilegível/duvidoso → conferência humana. Não há extração de diagnóstico, prontuário, valores de pagamento ou dados de cartão.
- Classificação usa dois modelos gratuitos de visão no OpenRouter. PDF fixa parser `cloudflare-ai`, evitando seleção automática de OCR pago. Uma falha de crédito, autenticação ou limite não dispara tentativas repetidas.
- Original e transcrição podem ser conferidos pela sessão administrativa. Bucket privado `patient-attachments`; download passa pela autenticação do playground ou painel e pelo contexto da clínica. Arquivos de pacientes não são conhecimento institucional e nunca entram nos índices RAG.
- Apagar conversa cancela sua fila, remove blobs pela API Storage, transcrições, histórico, perfil e vínculos pertencentes à conversa. Operações de agenda em andamento e uploads recentes precisam terminar antes da exclusão. Hashes de bloqueio não contêm conteúdo e impedem replays de recriar dados apagados. Celulares e backups históricos externos seguem o limite já indicado na confirmação de exclusão.

## Base de clientes

`Clientes` usa contatos com mensagens registradas, separados por canal. Nome informado no cadastro tem prioridade sobre nome público do WhatsApp. Telefone vem do identificador do contato. Foto é opcional e depende da privacidade do perfil e da resposta da Evolution; ausência de foto mantém iniciais. Enriquecimento acontece em segundo plano, com consulta no máximo semanal por perfil, e imagem privada na clínica. Não importa automaticamente histórico antigo do WhatsApp.

Indicadores distinguem base total, clientes ativos desde o começo do mês em São Paulo e ativos nos últimos 7 dias. A lista tem busca, filtro de retorno e 20 clientes por página. Cada cliente mostra até 10 consultas recentes, presença e atendimento realizado.

`Registrar atendimento realizado` é uma declaração da equipe sobre uma consulta passada. Confirmação de presença, horário no Calendar e passagem do tempo não registram atendimento automaticamente. O retorno é calculado por meses de calendário, padrão 6 e configurável entre 1 e 24. A equipe ativa a regra individual; não se infere necessidade médica. Uma consulta futura ou contato já registrado remove o caso da fila de convites. A equipe revisa, copia o convite e registra o contato: esta versão não envia campanha automaticamente.

## Calendar e validação

A integração guarda apenas código/status HTTP/método/data do último erro; não guarda payload, token ou texto de erro upstream. Recusas definitivas não ficam presas como timeout. Uma resposta perdida após sucesso é recuperada pelo mesmo ID de evento. Uma criação antiga confirmadamente ausente, no calendário primário inalterado, é revalidada e exige novo consentimento; o POST anterior nunca é reenviado automaticamente.

Testes cobrem agrupamento, replay, correção durante geração, privacidade, políticas de mídia, scripts de interface, resposta perdida no Calendar, isolamento por RLS e retorno/exclusão com roles reais. Provedores de voz/visão e fotos reais precisam de teste funcional após deploy. O fluxo completo da secretária multimodal ainda não está ativado no Evolution; a intervenção humana e seu intervalo de 5 s permanecem independentes do agrupamento do playground.

## Revisão 0.19.1 — envio e validação real

O compositor aceita mensagens seguintes enquanto as anteriores estão sendo enviadas (até seis requisições em voo). Um envio sem resultado confirmado fica disponível para retry explícito com o mesmo identificador; não cria nova tentativa silenciosamente. Arquivos e gravações são cancelados ao trocar de conversa, sair ou passar para atendimento humano. Atualizações idênticas do histórico preservam player e posição de leitura.

Em 07/10/2026, a API publicada confirmou uma sequência de três mensagens em um run, transcrição real de áudio WAV sintético, resposta administrativa e downloads privados de áudio/PDF/PNG. Todos os contatos apareceram no diretório. A classificação de PDF/PNG encontrou recusa do OpenRouter e encaminhou corretamente ao humano; reconhecimento visual real continua sem validação. A revisão registra categoria controlada da recusa para a equipe, sem corpo do provedor e sem repetir quotas/saldo. O fluxo Evolution completo e a captura física de foto/microfone ainda seguem na validação do canal.

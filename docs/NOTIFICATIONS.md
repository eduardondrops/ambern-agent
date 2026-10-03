# Notificações da clínica — Android

## Ativar

1. Abra o Worker `/playground` no Chrome atualizado do Android da clínica.
2. Entre com o código administrativo existente. Na seção **Notificações no celular**, toque **Ativar neste celular** e permita os avisos do site.
3. Toque **Enviar notificação de teste**. Confirme a chegada na central de notificações do Android, inclusive com o Chrome em segundo plano.
4. Faça uma nova consulta de demonstração e confirme no chat. O aviso deve chegar somente depois da criação no Google. Toque para abrir o evento com a conta que tem acesso à agenda.

Não precisa reconectar Google, criar conta em provedor de push nem cadastrar secrets adicionais. O deploy adiciona binding/migration SQLite `CLINIC_NOTIFICATIONS` automaticamente. A chave VAPID privada é gerada uma vez por organização e preservada no DO; não exclua esse armazenamento. A troca dessa chave exige reativação dos aparelhos.

Push é emitido pela Ambern; ter Google Agenda no aparelho, sozinho, não ativa o recurso. Não há garantia de entrega/exibição: bloqueio de notificações, modo não perturbe, falta de rede e políticas de bateria podem impedir o aviso. Teste no aparelho real antes de depender dele.

## Operação e privacidade

- Aviso: nova consulta + data/hora em São Paulo. Nome, telefone, motivo e convênio ficam fora da notificação/tela bloqueada.
- Limite de 10 dispositivos. Uma inscrição por endpoint. Conta autenticada pode cadastrar/desativar/testar; nunca compartilhe o código administrativo com pacientes.
- Sair do playground **não** remove a inscrição. Para retirar aparelho, toque **Desativar neste aparelho** antes de sair; também é possível revogar permissão nas configurações do Chrome. Reset/rotação do código de login não revoga inscrições existentes. Administração central/revogação por operador ainda pendente.
- FCM 404/410 remove assinatura expirada. Outros erros 4xx não transitórios encerram aquela entrega. 429/5xx/timeout têm até seis tentativas, com backoff, até 24h; não contornam limites de provedor.
- Status autenticado mostra pendentes, falhas e aceites do provedor; **aceite não comprova recebimento**. Para teste, confirme visualmente no aparelho.
- Outbox de agenda persiste antes de encerrar o journal da criação. Falha na transferência entre DOs tenta novamente em 60s. Fila de push deduplica por operação, retém jobs por sete dias, até 500; fila cheia preserva o aviso no outbox da agenda para nova tentativa.
- Entrega no transporte é at-least-once. ID/tag e recibo local reduzem repetição; não há promessa de exatamente uma exibição em crashes ou limpeza do armazenamento do navegador.
- Service worker não intercepta/cacheia páginas, conversas nem credenciais. Não enviamos cookies Google/Ambern ao FCM. Assinatura e payload criptografado são os únicos dados transmitidos ao endpoint validado.
- Somente novas consultas confirmadas pelo playground. Remarcações, cancelamentos, convênios aceitos e Evolution ficam para próximos ciclos. Evento existente não gera aviso retroativo.

## Testes

`npm run check`; `node scripts/check-notifications-runtime.mjs`; `node scripts/check-secretary-runtime.mjs`; `npm run cf:check`.

Os smokes usam upstreams simulados. E2E real só está concluído após ativar o Android, receber teste e aviso de uma nova consulta e conferir o destino do toque.

Referências: RFC 8291 / RFC 8292; https://developers.google.com/workspace/calendar/api/concepts/reminders.

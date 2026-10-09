# Auditoria de confiabilidade — v0.20.2

Data: 09/10/2026. Escopo: diálogo do playground/widget, integração LLM,
estado de agendamento, fila de mensagens, diagnóstico operacional e banco.

## Evidência disponível

O Supabase conservava 18 execuções: 15 concluídas, duas com `booking_uncertain`
e uma com `provider_rate_limited`. Não havia execução pendente nem original
preso em queued/processing. Os três casos não tinham consultas no espelho
operacional. Isso não prova ausência de eventos no Google: uma escrita incerta
precisa ser reconciliada por ID, nunca repetida. O histórico retido é pequeno;
não permite estimar a taxa de falhas de todos os testes anteriores.

A consulta read-only à conta associada à credencial local informou 0 de 1.000
requisições gratuitas utilizadas e saldo de −US$ 0,200563. A franquia diária,
os limites por minuto, o saldo e a capacidade de cada provedor são controles
distintos. O roteiro real com essa credencial foi interrompido por 429, sem
identificação da origem pelo upstream; nenhuma consulta externa foi alterada.
Não se atribui esse 429 retrospectivamente ao saldo ou à franquia diária.

O Worker público respondeu `/health` com 0.20.1 antes da publicação. O acesso
administrativo local recebeu 401; a configuração privada da chave em produção
não foi comparada à credencial local. Não reutilizar tentativas de login nem
afirmar equivalência entre essas chaves.

Advisor de segurança do Supabase: nenhum alerta. Advisor de desempenho: sete
FKs sem índice de cobertura, nível informativo. Não há evidência de que sejam
a causa dessas três falhas; otimização separada, sem DDL nesta correção.
Auditoria npm das dependências de produção: nenhuma vulnerabilidade reportada.

## Falhas reproduzidas e correções

| Falha da Ambern | Correção | Verificação |
| --- | --- | --- |
| Redação opcional podia percorrer toda a cadeia de modelos | Uma tentativa, até 4 s e 512 tokens; erro retorna o texto administrativo aprovado | Falha 503 retorna a base sem novo modelo/chamada |
| JSON válido, mas com intenção/campos malformados, virava dúvida do paciente | Validar formato antes de consumir; recuperação limitada, erro técnico se esgotar | Tipos inválidos e campos desconhecidos não contam como incompreensão do paciente |
| Recusa de formato e de reasoning na mesma chamada não podia ser negociada | Remover cada parâmetro opcional identificado uma vez, dentro do orçamento existente | Formato → reasoning → sucesso em três chamadas; sem ampliar teto nem ignorar erro genérico |
| Cooldown fixo ignorava Retry-After/reset e perdia a origem | Preservar headers seguros, categoria platform/upstream/unknown e espera durável | Espera de 120 s sobrevive a reinício; bloqueios não renovam o prazo nem fazem HTTP |
| Agenda incerta repetia aviso sem pausar | Conferir o mesmo evento no próprio turno; encaminhar e pausar se não verificável | Uma escrita; resultado recuperado ou handoff com journal preservado |
| Operador não via consumo real de tentativas | Contadores UTC por clínica, separados por interpretação/redação e cooldown | Painel autenticado; contadores sem prompts, telefone, nomes ou credenciais |

O contador mede invocações HTTP tentadas pelo diálogo neste Worker, inclusive
compatibilidade e recuperação. Não representa mensagens de pacientes nem o
contador faturável completo do OpenRouter. Não inclui roteamento interno,
análise de anexos, outros sistemas ou períodos anteriores à atualização.
Tokens contabilizados são os informados nas respostas bem-sucedidas.

Diagnóstico de agenda persiste fase, status, método e nomes controlados dos
campos divergentes, sem seus valores, IDs de eventos ou dados de pacientes.
Idempotência, ETags, confirmação explícita, tenant e interrupção humana continuam
obrigatórios. Não há retry cego de criação, alteração ou cancelamento.

## Validação e limites de liberação

- `npm run check`: 303 testes, lint, typecheck e build.
- Bundle Cloudflare e regressões Workerd de fila, widget e secretária/agenda
  com onboarding/procedimentos/ações operacionais: upstreams simulados.
- Casos cobertos: cadastro, período da tarde, datas contextuais, confirmação,
  remarcação, motivo, cancelamento, duplicatas, pausa humana e resposta perdida.
- Roteiro opt-in `scripts/check-conversation-provider.mjs` usa agora o mesmo
  roteamento/observabilidade do playground e calendário/pacientes em memória.
  A execução real ficou bloqueada por 429. Não declarar o diálogo real aprovado.
- Deploy/health e suíte completa Workerd são verificados pelo CI na publicação.
  O teste de saúde público verifica versão e arquivos do widget; não é um teste
  autenticado de atendimento ou de criação de evento no Google.

Antes de apresentar o MVP como pronto, validar uma conversa completa com a chave
e modelo efetivamente configurados em produção, saldo regularizado quando
necessário e uma agenda de teste: criar, remarcar, alterar motivo e cancelar,
conferindo o mesmo evento. Android físico e Evolution com a secretária completa
continuam dependendo dos testes específicos já registrados em STATUS.md.

Fontes primárias consultadas:
- [Limites OpenRouter](https://openrouter.ai/docs/api_reference/limits)
- [Saída estruturada OpenRouter](https://openrouter.ai/docs/guides/features/structured-outputs)
- [Advisor de índices Supabase](https://supabase.com/docs/guides/database/database-linter?lint=0001_unindexed_foreign_keys)

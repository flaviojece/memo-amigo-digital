# Implantação da Fase 0 (commit fad9ec6)

Nenhum arquivo do repositório será alterado e nenhum segredo será criado. Em qualquer falha: parar e mostrar a mensagem completa, sem contornar.

## Situação atual (conferida agora, só leitura)

- O commit fad9ec6 está no projeto.
- A primeira linha de `supabase/migrations/20261215120000_fase0_seguranca.sql` é o marcador `-- lovable-cron-fallback-reviewed:` com o motivo; o arquivo tem 584 linhas.
- Não há imports `jsr:` nem `npm:` nas funções.
- `cron.job` tem hoje quatro jobs: `process-notifications-every-minute` (a cada minuto), `check-missed-doses` (a cada 10 minutos), `limpar-historico-localizacao` (diário) e `process-pending-notifications` (a cada 5 minutos).
- Ainda não rodei a verificação das funções sobre o fad9ec6; é o item 0.

## Custo aprovado por você

Depois da migração ficam 1.584 execuções por dia (1.440 de notificações + 144 de doses perdidas), contra 1.872 hoje. O job de 5 em 5 minutos é removido.

## Ordem de execução

0. Rodar a verificação das edge functions, função por função, e confirmar que não há erros.
1. Aplicar `supabase/migrations/20261215120000_fase0_seguranca.sql` exatamente como está.
2. Confirmar de novo que a verificação das edge functions passa.
3. Fazer o deploy de: mark-medication-taken, process-notifications, check-missed-doses, send-invitation-email, send-emergency-alert, extract-prescription, create-first-admin, accept-invitation, notify-guardians, notify-patient-suggestion, admin-manage-user-roles.
4. Publicar o app.
5. Rodar o linter de segurança e mostrar o resultado completo, sem corrigir nada.
6. Conferir, só leitura:
   - linhas `cron_secret` e `action_token_secret` em `private.chaves_internas` (só os nomes, sem os valores);
   - `cron.job` só com `process-notifications-every-minute`, `check-missed-doses` e `limpar-historico-localizacao`;
   - bucket `medication-photos` com `public = false` (se estiver `true`, só avisar);
   - alguns minutos depois, logs de `process-notifications` e `check-missed-doses` sem "verify_cron_secret indisponível" e sem respostas 401.

Nada de mudanças em RLS, funções do banco ou permissões além do que está na migração.

## Detalhes técnicos

- A migração é aplicada pela ferramenta de migração apontando para o próprio arquivo (`source_path`), para que o SQL rode byte a byte.
- O item 6 lê `private.chaves_internas` selecionando apenas a coluna `nome`.
- A ferramenta de migração pode pausar e pedir a sua confirmação se considerar algum trecho destrutivo ou incompatível; nesse caso aparece um cartão de aprovação para você.

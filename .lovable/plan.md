# Implantação da Fase 0 de segurança (commit e4d6061)

Somente implantação do que já está no repositório. Nenhum arquivo do commit será alterado, reescrito ou "melhorado". Se qualquer etapa falhar, paro e mostro o erro completo, sem contornar.

## Situação conferida agora

- Commit e4d6061 presente; o commit automático seguinte tocou só `package.json` e o lockfile.
- Segredos das Edge Functions: existem APP_PUBLIC_URL, HOSTINGER_EMAIL_PASSWORD, VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY e LOVABLE_API_KEY. Faltam CRON_SECRET e ACTION_TOKEN_SECRET.
- Vault: o segredo `cron_secret` não existe.

## Dois pontos de atenção antes de aprovar

1. A migração contém `insert into storage.buckets ... on conflict do update` para o bucket `medication-photos`. A ferramenta de migração deste projeto recusa a migração inteira quando ela escreve em `storage.buckets`. Vou aplicar o arquivo exatamente como está; se for recusada, paro e mostro a mensagem, como você pediu. Vale saber também que esse trecho baixaria o limite por foto de 10 MB (atual) para 5 MB.
2. O documento `FASE-0-SEGURANCA.md` manda criar o `cron_secret` no "SQL Editor do Supabase". Não consigo confirmar daqui que você tem um lugar para rodar esse comando neste projeto. Se não tiver, me avise antes de aprovar e ajustamos esta etapa.

## Etapas, nesta ordem

1. Você cria o `cron_secret` no Vault (valor 1) e me avisa. Eu confirmo só a existência pelo nome, nunca o valor.
2. Abro o formulário seguro para você digitar CRON_SECRET (o mesmo valor 1) e ACTION_TOKEN_SECRET (valor 2). Não gero nem vejo os valores. Confiro depois que os sete segredos existem.
3. Aplico `supabase/migrations/20261215120000_fase0_seguranca.sql` byte a byte, a partir do próprio arquivo.
4. Deploy das edge functions: mark-medication-taken, process-notifications, check-missed-doses, send-invitation-email, send-emergency-alert, extract-prescription, create-first-admin, accept-invitation, notify-guardians, notify-patient-suggestion.
5. Publico o app (por causa de `src/sw.ts`), após conferir o resultado da verificação de segurança exigida antes de publicar.
6. Rodo o linter de segurança do banco e mostro o resultado completo.
7. Conferências finais, só leitura:
   - `cron.job` contém apenas `process-notifications-every-minute`, `check-missed-doses` e `limpar-historico-localizacao`, sem `process-pending-notifications`;
   - bucket `medication-photos` com `public = false`;
   - logs de `process-notifications` sem o aviso "CRON_SECRET não configurado".

## Fora do escopo

- Nenhuma mudança em políticas de RLS, funções do banco ou permissões além do que está na migração.
- Nenhuma correção dos achados do linter; apenas o relatório.

## Detalhes técnicos

- A ordem Vault antes de CRON_SECRET segue o `FASE-0-SEGURANCA.md`: com CRON_SECRET definido e Vault vazio, o cron envia `x-cron-secret` vazio e os lembretes param.
- A migração reagenda `process-notifications-every-minute` (a cada minuto, 1.440 execuções por dia) e `check-missed-doses` (a cada 10 minutos, 144 por dia) e remove `process-pending-notifications`.
- A migração é aplicada com `source_path`, sem copiar nem editar o SQL.

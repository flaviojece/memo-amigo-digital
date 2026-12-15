# Implantação da Fase 0 (aguardando a correção do web-push)

Nada foi aplicado, implantado nem publicado. Nenhum arquivo do repositório será alterado, e nenhum segredo será criado (CRON_SECRET e ACTION_TOKEN_SECRET ficam por conta da migração).

## Situação atual (conferida, só leitura)

- O commit 38c33f3 está no projeto. A migração não usa o Vault nem escreve em `storage.buckets`; cria o schema `private` e a tabela `private.chaves_internas`.
- No banco: `private` ainda não existe; `cron.job` tem quatro jobs, incluindo `process-pending-notifications`; o bucket `medication-photos` está com `public = false`.
- A verificação das edge functions ainda falha com um único erro:

```text
error: Could not find a matching package for 'npm:web-push@3.6.7' in the node_modules directory.
at supabase/functions/_shared/webPush.ts:2:21
```

## O que falta do seu lado

Ajustar o import de `web-push` em `supabase/functions/_shared/webPush.ts` (por exemplo, para uma URL `https://esm.sh/...`, como foi feito com o supabase-js) e enviar o commit para a branch sincronizada.

## Quando você avisar, nesta ordem

0. Confirmar que o novo commit chegou e que a verificação das edge functions não mostra mais erros. Se ainda houver erro, parar e mostrar a mensagem completa.
1. Aplicar `supabase/migrations/20261215120000_fase0_seguranca.sql` exatamente como está. Se der erro, mostrar a mensagem completa sem mudar o SQL.
2. Confirmar de novo que a verificação das edge functions passa.
3. Fazer o deploy de: mark-medication-taken, process-notifications, check-missed-doses, send-invitation-email, send-emergency-alert, extract-prescription, create-first-admin, accept-invitation, notify-guardians, notify-patient-suggestion, admin-manage-user-roles.
4. Publicar o app.
5. Rodar o linter de segurança e mostrar o resultado completo, sem corrigir nada.
6. Conferir, só leitura:
   - linhas `cron_secret` e `action_token_secret` em `private.chaves_internas` (só os nomes, sem os valores);
   - `cron.job` só com `process-notifications-every-minute`, `check-missed-doses` e `limpar-historico-localizacao`;
   - bucket `medication-photos` com `public = false`;
   - alguns minutos depois, logs de `process-notifications` e `check-missed-doses` sem "verify_cron_secret indisponível" e sem respostas 401.

Em qualquer falha: parar e mostrar o erro, sem contornar. Nada de mudanças em RLS, funções do banco ou permissões além do que está na migração.

## Detalhes técnicos

- A migração é aplicada pela ferramenta de migração apontando para o próprio arquivo (`source_path`), para que o SQL rode byte a byte.
- O import `npm:web-push@3.6.7` já existia na versão das funções que está no ar; o erro é da verificação de build, e o deploy não foi tentado.
- O item 6 lê `private.chaves_internas` selecionando apenas a coluna `nome`.

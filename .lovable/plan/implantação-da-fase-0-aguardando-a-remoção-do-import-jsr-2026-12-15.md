# Implantação da Fase 0 (aguardando a remoção do import jsr:)

Nada foi aplicado, implantado nem publicado. Nenhum arquivo do repositório será alterado, e nenhum segredo será criado (CRON_SECRET e ACTION_TOKEN_SECRET ficam por conta da migração).

## Situação atual (conferida, só leitura)

- O commit fa30529 está no projeto. O `web-push` vem de `https://esm.sh/web-push@3.6.7?target=denonext` e não há mais imports `npm:` nas funções.
- A migração não usa o Vault nem escreve em `storage.buckets`; cria o schema `private` e a tabela `private.chaves_internas`.
- No banco: `private` ainda não existe; `cron.job` tem quatro jobs, incluindo `process-pending-notifications`; o bucket `medication-photos` está com `public = false`.
- Dez funções passam na verificação. Três ainda falham: `notify-guardians`, `process-notifications` e `send-emergency-alert`:

```text
error: Failed resolving types. Could not find a matching package for 'npm:openai@^4.52.5' in the node_modules directory.
    at https://jsr.io/@supabase/functions-js/2.120.1/src/edge-runtime.d.ts:192:25
```

## O que falta do seu lado

Remover a linha 1 de `supabase/functions/notify-guardians/index.ts`, `supabase/functions/process-notifications/index.ts` e `supabase/functions/send-emergency-alert/index.ts`:

```text
import "jsr:@supabase/functions-js/edge-runtime.d.ts";
```

Depois, enviar o commit para a branch sincronizada.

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
- A linha `jsr:` só carrega tipos; as outras dez funções não a usam e passam. O deploy não foi tentado.
- O item 0 roda a verificação função por função, porque ela para no primeiro erro e pode esconder os seguintes.
- O item 6 lê `private.chaves_internas` selecionando apenas a coluna `nome`.

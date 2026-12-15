# Implantação da Fase 0 de segurança (commit b847bb1, enviado como 164b138)

Somente implantação do que já está no repositório. Nenhum arquivo será alterado, reescrito ou "melhorado". Nenhum segredo será criado por mim: a migração gera `cron_secret` e `action_token_secret` no Vault. Se qualquer etapa falhar, paro e mostro o erro completo.

## Situação conferida agora

- O conteúdo do commit chegou ao projeto com o identificador b847bb1 ("fix: gera segredos internos no Vault e remove escrita em storage.buckets"); o identificador 164b138 não existe aqui, o que é normal quando a sincronização regrava o commit.
- A migração atual tem 430 linhas, não escreve mais em `storage.buckets` e cria `cron_secret` e `action_token_secret` no Vault quando não existem.
- As dez edge functions da lista existem no projeto.

## Etapas, nesta ordem

1. Aplicar `supabase/migrations/20261215120000_fase0_seguranca.sql` byte a byte, a partir do próprio arquivo.
2. Deploy das edge functions: mark-medication-taken, process-notifications, check-missed-doses, send-invitation-email, send-emergency-alert, extract-prescription, create-first-admin, accept-invitation, notify-guardians, notify-patient-suggestion.
3. Publicar o app (por causa de `src/sw.ts`), após conferir o resultado da verificação de segurança exigida antes de publicar.
4. Rodar o linter de segurança do banco e mostrar o resultado completo, sem corrigir nada.
5. Conferências, só leitura:
   - Vault com os nomes `cron_secret` e `action_token_secret` (só nomes, nunca valores);
   - `cron.job` apenas com `process-notifications-every-minute`, `check-missed-doses` e `limpar-historico-localizacao`;
   - bucket `medication-photos` com `public = false` (se estiver `true`, apenas avisar);
   - alguns minutos depois, logs de `process-notifications` e `check-missed-doses` sem "verify_cron_secret indisponível" e sem respostas 401.

## Fora do escopo

- Nenhuma mudança em RLS, funções do banco ou permissões além do que está na migração.
- Nenhuma correção dos achados do linter.

## Detalhes técnicos

- A migração é aplicada com `source_path`, sem copiar nem editar o SQL.
- A leitura do Vault é feita só por existência do nome, sem acessar valores.

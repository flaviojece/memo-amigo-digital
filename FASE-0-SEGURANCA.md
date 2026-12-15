# Fase 0: correções de segurança

`npm run test:db` 23/23 · `npm test` 33/33 · `npm run typecheck` limpo · `npm run build` OK

## O que foi corrigido

| # | Falha | Correção |
|---|---|---|
| C1 | O convidado trocava o `patient_id` do convite e virava anjo de qualquer paciente | O convidado agora só pode **recusar**. Aceitar só é possível pela edge function. Um gatilho no banco impede que paciente, anjo, e-mail ou token sejam alterados |
| A1 | `mark-medication-taken` aceitava o `user_id` enviado pelo cliente | O usuário vem do login (JWT) ou de um **token assinado** que o servidor coloca na notificação. O token vale 24h e só para aquele remédio naquele horário |
| A2 | Funções do banco abertas a anônimos (estatísticas, e-mails dos anjos, consultas de amanhã) | A execução fica fechada por padrão e cada função confere quem está pedindo. `has_role` e `is_guardian_of` deixam de responder sobre terceiros |
| A3 | Paciente criava vínculo com qualquer pessoa sem o consentimento dela | O vínculo só nasce quando o convite é aceito. Paciente e anjo de um vínculo não podem ser trocados |
| A4 | Admin podia se colocar como anjo de alguém e apagar a auditoria | A escrita do admin foi removida. A auditoria passa a aceitar só inclusões |
| A5 | O mapa do admin sempre dava erro | A coluna foi corrigida e cada consulta ao mapa entra na auditoria |
| A6 | O e-mail de convite podia virar ferramenta de phishing | O HTML é escapado, o link aponta só para o endereço oficial, a mensagem tem limite de 500 caracteres e há limite de 10 convites por dia |
| M | Histórico de localização, bucket de fotos, cron, leitura de receita, alerta de emergência e criação do primeiro admin | Os detalhes estão em `supabase/migrations/20261215120000_fase0_seguranca.sql` e nas funções |

**Bug encontrado no caminho:** o botão "✅ Tomei" da notificação **nunca funcionou** em produção. O service worker chamava a função sem chave e o servidor recusava a chamada. Esta correção resolve isso também.

**Outras mudanças:**
- O job duplicado de notificações, que rodava de 5 em 5 minutos, foi removido. Fica só o que roda a cada minuto.
- O `dev-dist/` saiu do Git.
- O `.env` **continua** no Git, porque o Lovable gera esse arquivo e quebra sem ele. Ele só contém chaves públicas, que já vão no JavaScript publicado.

## Como testar localmente

```powershell
npm run test:db
```

O teste sobe um Postgres embutido (PGlite) com todas as migrações aplicadas. Não precisa de Docker e não mexe na produção.

## Para publicar (sua parte, nesta ordem)

1. **Gere dois valores aleatórios.** Rode o comando abaixo duas vezes no PowerShell e guarde os resultados como "valor 1" e "valor 2":
   ```powershell
   [Convert]::ToBase64String((1..32 | ForEach-Object { Get-Random -Maximum 256 }))
   ```
2. **Grave o valor 1 no Vault, antes de tudo.** No SQL Editor do Supabase, rode:
   ```sql
   select vault.create_secret('VALOR_1', 'cron_secret');
   ```
   Troque `VALOR_1` pelo valor 1.
3. **Cadastre os segredos das funções.** No painel do Supabase, abra Edge Functions → Secrets (no Lovable, Cloud → Secrets) e crie:
   - `CRON_SECRET` com o valor 1
   - `ACTION_TOKEN_SECRET` com o valor 2
   - `APP_PUBLIC_URL` com `https://drmemo.com.br` (confira se já existe)
4. **Aplique a migração** `20261215120000_fase0_seguranca.sql`, pelo Lovable ou com `supabase db push`.
5. **Publique as funções alteradas:**
   - `mark-medication-taken`
   - `process-notifications`
   - `check-missed-doses`
   - `send-invitation-email`
   - `send-emergency-alert`
   - `extract-prescription`
   - `create-first-admin`
   - `accept-invitation`
   - `notify-guardians` (usa o `_shared`, que foi alterado)
6. **Publique o app**, para o service worker novo entrar no ar.
7. **Faça um teste rápido em produção.** Entre como paciente, como anjo e como admin. Recuse um convite, confirme um remédio pela notificação e abra o mapa do admin.

**Se pular o passo 3:** os lembretes continuam funcionando, mas sem a trava do cron (aparece um aviso no log), e o botão "Tomei" não aparece na notificação.

**A ordem importa:** se o `CRON_SECRET` existir nas funções sem o valor no Vault, o cron passa a ser recusado e os lembretes param. A migração avisa (warning) quando o segredo do Vault não existe.

## Continua sendo sua parte

- Trocar a senha do admin, porque a antiga está no histórico do Git.
- Trocar a senha SMTP da Hostinger e as chaves VAPID.
- Restringir o token do Mapbox por URL, no painel da Mapbox.
- Limpar o histórico do Git com `git filter-repo`. Isso reescreve o histórico e exige force-push, então é uma decisão sua.

## Ficou para a Fase 1

- Dois erros de tipo antigos nas funções: `PushSubscription` em `_shared/notifyGuardians.ts` e `error` como `unknown` em `process-notifications`. Eles já existiam antes e não impedem o deploy.
- O botão "Adiar 10 min" da notificação ainda não reagenda nada.
- Hoje a trava do cron deixa passar quando o `CRON_SECRET` não existe. Depois de configurá-lo, vale tornar a trava obrigatória.
- Funções criadas no futuro pelo Lovable recebem permissão padrão de execução para anônimos. Toda função nova `security definer` precisa de `revoke ... from public, anon`.

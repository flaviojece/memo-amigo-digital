# Fase 0: correções de segurança

`npm run test:db` 32/32 · `deno check` das 13 funções sem erros · `npm test` 33/33 · `npm run typecheck` limpo · `npm run build` OK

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

## Para publicar (sua parte)

**Não há segredo para criar nem copiar.** A migração gera sozinha, dentro do banco, as duas chaves internas (`cron_secret` e `action_token_secret`) e as guarda na tabela `private.chaves_internas`. A API não enxerga essa tabela e os usuários não têm acesso a ela. As funções leem essas chaves pelo banco, e ninguém precisa ver os valores. O Vault não foi usado porque o agente do Lovable não tem acesso a ele.

1. **Aplique a migração** `20261215120000_fase0_seguranca.sql` pelo Lovable. Ela não usa mais o Vault nem `storage.buckets`, e pode ser reaplicada sem erro.
2. **Publique as funções alteradas:** `mark-medication-taken`, `process-notifications`, `check-missed-doses`, `send-invitation-email`, `send-emergency-alert`, `extract-prescription`, `create-first-admin`, `accept-invitation`, `notify-guardians` e `notify-patient-suggestion`. As duas últimas usam o `_shared`, que foi alterado.
3. **Publique o app**, para o service worker novo entrar no ar.
4. **Confira se o bucket `medication-photos` está privado** (`public = false`). A migração não mexe em `storage.buckets`, porque a ferramenta do Lovable recusa. Se o bucket estiver público, desligue a opção "Public" nas configurações de Storage.
5. **Faça um teste rápido:** entre como paciente, como anjo e como admin. Recuse um convite, confirme um remédio pela notificação e abra o mapa do admin.

**Ordem segura:** antes da migração, as funções novas aceitam o cron com um aviso no log, então os lembretes não param. Depois da migração, o cron passa a exigir o segredo, e ele já está no lugar.

**Não crie** `CRON_SECRET` nem `ACTION_TOKEN_SECRET` nas Edge Functions. Se existirem, elas têm prioridade sobre as chaves internas, e um `CRON_SECRET` diferente da chave interna faria o cron ser recusado.

## Continua sendo sua parte

- Trocar a senha do admin, porque a antiga está no histórico do Git.
- Trocar a senha SMTP da Hostinger e as chaves VAPID.
- Restringir o token do Mapbox por URL, no painel da Mapbox.
- Limpar o histórico do Git com `git filter-repo`. Isso reescreve o histórico e exige force-push, então é uma decisão sua.

## Ficou para a Fase 1

- O botão "Adiar 10 min" da notificação ainda não reagenda nada.
- A trava do cron só deixa passar se a função `verify_cron_secret` ainda não existir (migração pendente). Depois da implantação, vale remover essa tolerância.
- Funções criadas no futuro pelo Lovable recebem permissão padrão de execução para anônimos. Toda função nova `security definer` precisa de `revoke ... from public, anon`.

## Build das funções

- Os imports `jsr:@supabase/supabase-js@2` viraram `https://esm.sh/@supabase/supabase-js@2.81.1`. Com isso o verificador do Lovable volta a achar os pacotes.
- Também foram corrigidos os erros de tipo antigos:
  - `admin-manage-user-roles` (`role` e `error`);
  - `process-notifications` (`error`);
  - `PushSubscription` e `tag` em `_shared`.
- O comportamento das funções não mudou.

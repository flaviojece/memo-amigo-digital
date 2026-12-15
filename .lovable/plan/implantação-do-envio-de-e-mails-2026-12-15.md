# Implantação do envio de e-mails

## Estado confirmado
- O repositório está no commit `8f42229`, com envio por `contato@drmemo.com.br`.
- O segredo `HOSTINGER_EMAIL_PASSWORD` foi atualizado pelo formulário seguro.

## Execução após aprovação
1. Implantar, sem editar nenhum arquivo do código, estas seis funções:
   - `notify-guardians`
   - `notify-patient-suggestion`
   - `send-emergency-alert`
   - `send-invitation-email`
   - `mark-medication-taken`
   - `check-missed-doses`
2. Aguardar a próxima execução agendada de `check-missed-doses`, sem disparar envios extras manualmente.
3. Ler os logs dessa execução e o registro da chamada agendada, somente em leitura, para confirmar:
   - se houve envio de e-mail aos anjos sem erro SMTP 535;
   - se a chamada terminou sem timeout de 5 segundos.
4. Mostrar os logs relevantes sem segredos. Se não houver e-mails a enviar nessa execução, informar que o envio ainda não pôde ser validado.

## Limites
- Não alterar arquivos do commit, tabelas, políticas, permissões ou funções do banco.
- Não publicar novamente o app: esta solicitação é apenas para as seis funções.
- Se a implantação ou a verificação falhar, mostrar o erro e não corrigir o código.

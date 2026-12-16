# Implantar os lembretes do commit 18bcb59

## Conferência feita

- O commit `18bcb59` é o HEAD e a árvore de trabalho está limpa.
- A migração indicada existe. A consulta ao Lovable Cloud confirmou que `gerar_lembretes(timestamptz)` e a coluna `event_time` ainda não existem.
- `public.is_trusted_caller()` já existe e permite a execução pelo serviço/agendador.
- O job `process-notifications-every-minute` está ativo com frequência de um minuto. Não será criado nem alterado nenhum job.
- Há mudanças do app ainda não publicadas. A verificação de segurança consultada não contém achados críticos, mas parte dos resultados está desatualizada.

## Ordem de execução

1. Aplicar exatamente `supabase/migrations/20261216120000_lembretes_no_servidor.sql`, usando o próprio arquivo como origem, sem reescrever seu SQL. Se a plataforma recusar, parar e apresentar o motivo, sem contornar nem modificar o arquivo.
2. Implantar somente a edge function `process-notifications`, a partir do código sincronizado.
3. Atualizar a verificação de segurança e aguardar o resultado antes de publicar. Caso surja um achado crítico, apresentar ao usuário antes de prosseguir; não corrigir arquivos ou configurações sem autorização.
4. Publicar o app em `https://drmemo.com.br`, sem alterar visibilidade, domínio ou código.
5. Executar `select public.gerar_lembretes();` e mostrar o valor real retornado. Essa execução pode inserir lembretes na fila; não é uma consulta somente de leitura. Se a ferramenta não permitir executar a função, informar o bloqueio em vez de inventar um resultado.
6. Conferir os logs da próxima execução agendada de `process-notifications` para verificar a chamada de geração dos lembretes e eventuais erros. Confirmar separadamente a aplicação da migração, a implantação da função e o estado da publicação.

## Efeitos da migração

- Acrescenta `event_time` e um índice único para evitar lembretes duplicados.
- Remove da fila os avisos antigos ainda não enviados, sem `event_time`, com horário futuro, conforme o arquivo fornecido.
- Cria a função de geração: medicamentos 10 minutos antes; consultas/compromissos 1 dia e 1 hora antes.
- Mantém a execução restrita pelo controle `is_trusted_caller()`.

## Limites

Não editar nenhum arquivo existente do commit, não criar segredos, não implantar outras funções e não reverter migrações. A ferramenta de migração gera automaticamente arquivos de registro da implantação; esses registros e este plano não são mudanças manuais no código fornecido. Se houver falha, relatar sem alterar o código para corrigi-la.

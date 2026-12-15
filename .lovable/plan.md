# Recuperar o backend após a Fase 0

## Situação conferida agora (19:53 UTC)

- O app continua sem carregar dados: a chamada de teste ao backend não respondeu em 20 segundos.
- A consulta ao banco foi recusada: "The database connection pooler was unavailable".
- O painel de estado diz que o backend está normal, o que não bate com o que as consultas mostram.

## Passos, nesta ordem

1. Reiniciar o backend do Lovable Cloud. Ele pode ficar fora do ar por alguns minutos.
2. Acompanhar o estado até voltar ao normal e repetir a chamada de teste e uma consulta simples ao banco.
3. Esperar até 10 minutos contados do reinício. Se as consultas ainda falharem com PGRST002 ou timeout, esvaziar somente `net._http_response` com `TRUNCATE net._http_response`. Se as consultas voltarem antes disso, a tabela não será tocada.
4. Alguns minutos depois, ler os logs de `process-notifications` e `check-missed-doses`.
5. Relatar o resultado.

## O que vou mostrar no fim

1. Se o app voltou a carregar dados (resposta do backend e tela de login no preview).
2. O tamanho atual de `net._http_response` e o número de linhas.
3. Os logs de `process-notifications` e `check-missed-doses`, dizendo se há "verify_cron_secret indisponível" ou respostas 401.
4. Se as 8 chamadas presas na fila (`net.http_request_queue`) saíram.

## Limites

- A migração não será revertida.
- Nenhuma outra tabela, regra de acesso, função do banco ou permissão será alterada.
- Nenhum arquivo do repositório será alterado.
- Se o reinício ou o esvaziamento falhar, paro e mostro a mensagem completa.

## Detalhes técnicos

- Reinício: `supabase--restart`, depois `supabase--cloud_status` até estado saudável.
- Teste de dados: `POST /rest/v1/rpc/is_system_empty` com a chave pública; esperado 200 em vez de 503 PGRST002.
- Tamanho: `pg_total_relation_size('net._http_response')` e `count(*)`.
- Fila: `count(*)` em `net.http_request_queue`.
- O `TRUNCATE` pode pedir sua confirmação no chat por ser uma operação que apaga dados.
- Logs: `supabase--edge_function_logs` das duas funções e `function_edge_logs` filtrando status 401.

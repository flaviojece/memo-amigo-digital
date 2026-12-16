# Publicar o app com o commit c5c2299

## O que está no repositório agora

- Commit atual do projeto: `c5c2299` — "fix: tela do anjo em branco por canal realtime com nome repetido".
- Nenhum arquivo alterado fora do commit (área de trabalho limpa).
- O commit troca o nome fixo dos canais realtime por um nome único por instância (`uniqueChannelName` em `src/lib/realtime.ts`), em `useSuggestions`, `LiveLocationMap` e `PatientsLocationList`, e acrescenta um teste.

## Estado da publicação

- O app está publicado em https://drmemo.com.br, mas a versão no ar é o commit `20d2e1e`.
- Há mudanças não publicadas: o código do commit `c5c2299` ainda não está no ar.

## O que será feito

1. Publicar o app exatamente como está, sem editar, reescrever ou "melhorar" nenhum arquivo.
2. Confirmar depois que a versão publicada passou a ser o commit `c5c2299`.

Nada mais: sem migração, sem deploy de edge functions, sem alteração de segredos, sem mexer em políticas de RLS, funções do banco ou permissões.

## Avisos que você deve saber

- A publicação é solicitada na hora; a implantação costuma levar cerca de um minuto, mas isso é uma estimativa, não uma garantia.
- O último linter de segurança (15/12) não apontou nada crítico; há 1 aviso: o app aceita senhas que já aparecem em listas de vazamentos. Nada será corrigido agora.

## Detalhe técnico

- A publicação usa `preview_ui--publish` sem parâmetro de slug, mantendo https://drmemo.com.br.
- Nenhuma chamada de escrita em arquivos, banco ou funções será feita.

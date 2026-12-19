# Correção exclusiva do VitePWA no preview

## Objetivo
Impedir que o `vite-plugin-pwa` seja carregado em desenvolvimento, eliminando o erro `Cannot read properties of undefined (reading 'on')` sem alterar o manifest, o service worker ou qualquer outro arquivo do app.

## Estado confirmado
- O commit atual é `26d0801` e a árvore de trabalho está limpa.
- Em `vite.config.ts`, `VitePWA({...})` entra incondicionalmente na lista de plugins e `devOptions.enabled` está como `true`.
- O registro do servidor confirma o erro em `@vite-plugin-pwa/pwa-entry-point-loaded` e lista os plugins do PWA ativos no preview.

## Alteração
1. Editar somente `vite.config.ts`.
2. Trocar a entrada incondicional `VitePWA({...})` por `mode !== 'development' && VitePWA({...})`, seguindo o padrão já usado pelo `componentTagger`.
3. Manter integralmente inalterados o conteúdo e as opções do `VitePWA`, inclusive o manifest, `injectManifest` e `devOptions`.
4. Não editar `src/sw.ts`, nenhum outro arquivo do app, dependências, lockfiles, testes ou configuração do backend.

## Verificações
1. Aguardar a reinicialização automática do servidor causada pela mudança de configuração.
2. Abrir o preview em uma sessão nova do Chromium, na rota atual `/patient` se estiver acessível, ou na tela de login se a autenticação for exigida:
   - capturar erros de página e de console;
   - confirmar que a interface termina de carregar;
   - confirmar que não ocorre `Cannot read properties of undefined (reading 'on')` nem erro de `pwa-entry-point-loaded`.
3. Ler o registro atualizado do servidor e confirmar que os plugins `vite-plugin-pwa` não aparecem mais entre os plugins ativos em desenvolvimento.
4. Confirmar que o preview corresponde ao último commit: comparar o `HEAD` e o estado da árvore antes e depois do commit da correção, além de conferir que o servidor reiniciou com a configuração nova.
5. Rodar o build de produção com `npm run build` e confirmar que existem:
   - `dist/sw.js`;
   - `dist/manifest.webmanifest`.
6. Rodar a checagem de tipos com `oj typecheck -b --noEmit`, comando exigido pela plataforma neste projeto. O script `npm run typecheck` chama `tsc --noEmit`, cuja execução direta não é permitida aqui; o resultado apresentado identificará claramente essa substituição.
7. Rodar `npm test -- --maxWorkers=2` e apresentar o resumo completo de testes aprovados, reprovados ou ignorados.
8. Ler o registro de build da plataforma após a alteração e corrigir somente erros diretamente relacionados a esta mudança, sem ampliar o escopo.
9. Verificar com `git diff` que a única alteração manual no app foi a condição em `vite.config.ts`; commitar a correção e os registros do plano gerados pela plataforma.

## Fora do escopo
- Nenhuma publicação.
- Nenhuma implantação de função ou migração.
- Nenhuma alteração no comportamento do PWA publicado, no manifest ou em `src/sw.ts`.
- Nenhuma correção de erros preexistentes não relacionados a esta mudança; se aparecerem, serão apenas relatados.

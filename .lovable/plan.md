# PROMPT 0.2 — fixar as versões do drizzle e sincronizar os dois lockfiles

## Objetivo
Deixar `package.json`, `bun.lockb` e `package-lock.json` em sincronia, para que `npm ci` volte a funcionar, sem tocar em nenhum código do app.

## O que foi confirmado hoje (commit aca9b1c)
- `package.json` tem `"drizzle-kit": "0.x"` e `"drizzle-orm": "0.x"`; `postgres` já está como `^4.3.0`.
- Versões instaladas: drizzle-kit 0.31.11, drizzle-orm 0.45.4, postgres 4.3.0.
- `bun install --frozen-lockfile` passa; `npm ci` falha com `EUSAGE` (lock fora de sincronia).
- A montagem de produção (`vite build`) termina sem erro.
- Não confirmado: qual etapa gera o aviso "Build unsuccessful" / "out of date" que você vê. Não há registro de erro de build neste ambiente.

## Passos
1. Fixar as versões em `package.json`, pelo próprio bun (que também atualiza o `bun.lockb`):
   - `drizzle-kit` → `^0.31.11`
   - `drizzle-orm` → `^0.45.4`
2. Regenerar o `package-lock.json` com `npm install --package-lock-only` (só reescreve o lock, não mexe em `node_modules`).
3. Conferir a sincronia numa cópia temporária, fora do projeto:
   - `bun install --frozen-lockfile` deve passar;
   - `npm ci` deve passar (hoje falha).
4. Rodar a montagem de produção numa pasta temporária e ler o registro de build do projeto.
5. Conferir com `git diff --stat` que só mudaram `package.json`, `bun.lockb` e `package-lock.json`.
6. Commitar com uma mensagem descritiva e relatar: as duas linhas alteradas, o resultado de `npm ci`, do build e a lista de arquivos do commit.

7. Depois do commit, sem alterar arquivos: procurar os commits recentes marcados com "Build unsuccessful" e o registro de erro de pelo menos um deles.
   - Fontes que vou ler: o registro de build do projeto, o registro do servidor de desenvolvimento, o histórico de commits e o histórico desta conversa.
   - Para cada commit encontrado: identificador, mensagem e a etapa que falhou (instalação, build do site, Edge Functions ou checagem de tipos), com o log completo de pelo menos um.
   - Se essa marcação não estiver disponível para mim (hoje não há registro de erro de build neste ambiente), digo isso claramente, mostro o que encontrei e reproduzo as quatro etapas no commit atual para apontar qual delas falha.

## Fora do escopo
- Nenhum componente, migração, função, teste ou configuração.
- Nenhuma publicação do app nem implantação de função.
- Nenhuma atualização de outras dependências: as versões já instaladas são mantidas.
- PROMPTs 0.3 e 0.4.

## Riscos e limites
- O `npm install --package-lock-only` pode resolver alguma dependência indireta em versão diferente da que o bun instala. Vou comparar as versões diretas dos dois locks e avisar se houver diferença relevante.
- As linhas `"0.x"` foram escritas pela ferramenta de migração do banco. Uma migração futura pode recolocá-las; se isso acontecer, aviso em vez de corrigir em silêncio.
- Só posso confirmar o que verifico aqui: build sem erro e `npm ci` passando. Se o aviso "out of date" continuar aparecendo para você depois do commit, a causa é outra e precisará do texto exato do aviso.
- Enquanto eu executo, evite enviar commits pelo GitHub que toquem em `package.json` ou nos lockfiles, para não gerar conflito.

## Detalhes técnicos
- Comando do passo 1: `bun add -d drizzle-kit@^0.31.11 drizzle-orm@^0.45.4`.
- Gerenciador do projeto: bun 1.4.5 (`bun.lockb`). npm 11.21.3 é usado apenas para gerar o `package-lock.json`.
- Testes de sincronia e build rodam em `/tmp`, para não deixar saída de build no projeto.

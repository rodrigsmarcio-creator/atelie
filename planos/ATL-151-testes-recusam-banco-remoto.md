# ATL-151 · Testes recusam banco remoto

Estado: decidido pela esteira em 2026-12-24, revisar

## 1. Problema

1. O `db:seed` já recusa banco remoto (ATL-76); a suíte de testes, não. Hoje os testes abrem
   os próprios bancos, mas um teste novo que use o `DATABASE_URL` do ambiente gravaria nele.

**Pronto quando:** com `DATABASE_URL` fora de um arquivo local, a suíte sai com erro claro
antes do primeiro teste, e há teste para isso.

## 2. O que foi verificado

- 1.1 A regra de "arquivo local" já existe e tem teste: `isLocalFile`, em
  `packages/db/src/seed-cli.ts`.
- 1.2 Todos os comandos de teste usam o `vitest.config.ts` da raiz, inclusive o do `core`
  (`packages/core/package.json`, `--root ../..`).

## 3. Opções

- **1A (escolhida):** `globalSetup` do Vitest, uma vez para a suíte inteira, com a mesma
  `isLocalFile`. Risco baixo; para desfazer, tirar a linha do `vitest.config.ts`.
- **1B:** conferir em cada ajudante de banco dos testes. Não pega o teste que abre o banco
  por outro caminho.

## 4. O que não fazer

- Apagar `DATABASE_URL` em silêncio: o ticket pede erro claro.
- Recusar banco remoto no `createDb`: o app em produção usa esse caminho.
- Exigir a variável: o CI e o Docker rodam sem ela.

## 5. Recomendado

1A, em uma subtarefa (a própria ATL-151). Sem revisores (D-086). A mensagem não repete o
endereço, que pode trazer credencial. `:memory:` na variável também é recusado, como no seed.

**Fora daqui:** a conexão remota e a confirmação no `import:run` (ATL-150) e os docs da
importação (ATL-152), que dependem do deploy (ATL-29).

**Limite aceito:** rodar o Vitest de dentro da pasta de um pacote, sem a configuração da
raiz, não passa pela recusa. Nenhum comando do projeto faz isso.

## 6. Impacto em docs e testes

`docs/12-boas-praticas.md`, seção "Testes", ganha a regra. Teste novo em
`packages/db/src/test-guard.test.ts`; a ligação com o Vitest é conferida à mão, rodando
`pnpm test` com um endereço fictício.

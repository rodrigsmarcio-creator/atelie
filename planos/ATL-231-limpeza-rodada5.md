# ATL-231 · Limpeza do código da rodada 5

Estado: aprovado em 2026-12-28 pela esteira da noite (o Márcio liberou o plano nesta noite).
Exceção à ordem da D-143, pedida por ele para esta noite. Nenhum ponto muda o que o aluno vê.

## 1. O que muda

1. **`plural` numa cópia só:** o do core (`planner/order.ts`) passa a ser exportado pelo
   `@atelie/core`; saem as cópias de `queries/jane-requests.ts`, `jane-pending.ts` e
   `import/cli.ts` (a terceira cópia, achada na leitura).
2. **`WHAT` usa `DIMENSION_NAMES`:** os nomes das dimensões vêm do Gregor, exportados pelo
   `@atelie/core`; só ficam no texto as palavras do pedido.
3. **Módulo comum dos comandos de `imports/`** (`src/imports-cli.ts`): `IMPORTS_DIR`,
   `userDay`, `reportNothing`, o tipo de IO (`ImportsCliIo`) e `exportPendingExplanations`,
   que os dois comandos usam (D-135). `jane-pending.ts` deixa de importar de
   `export-grades.ts`. `runJanePendingCli` fica só com a ordem dos passos: a impressão dos
   avisos vira uma função.
4. **`getJaneRequests` separado:** a montagem dos avisos vira a função pura
   `janeRequestsOf(state, pendingCount, subjectNames)`, testada sem banco; a leitura fica em
   `getJaneRequests`.
5. **`daySession` mais curta:** a montagem de `recommended` e `options` sai para uma função
   própria, que roda o Gregor uma vez por modo, como antes.
6. **Testes que faltavam:** limites de 101 matérias e `subjectId` de 101 caracteres no
   `PUT /api/session/plan`; o `subject` do arquivo de pendências conferido com o
   `subjectSchema` da importação; o teste de `notices` do PUT confere o aviso.

## 2. Não mexer (já decidido)

- A validação em `chosen-plan.ts` (D-132: na leitura e na escrita).
- O motivo do bloco 2 do recomendado (D-123, D-138).

## 3. Riscos

- Mudança só de lugar: os testes que já existem dos CLIs e das rotas pegam um texto que mude.
- `plans.ts` também muda no PR #64 (ATL-242, `savedPlan`): o segundo a entrar resolve um
  conflito pequeno, em linhas vizinhas.

Desfazer: reverter o commit; nada muda no banco.

# ATL-232 · Rotas que faltam para as telas

Estado: aprovado em 2026-12-28 pela esteira da noite (o Márcio liberou a decisão nesta
noite); **PROVISÓRIO, aguardando revisão do Márcio**.

## 1. Problema

1. O Praticar e a Ficha precisam do texto de estudo do Ofício (explicação,
   recomendações, orientações, dúvidas) e dos materiais ligados. `GET /api/skills` só
   diz se o texto existe (`hasStudy`).
2. A Fila de hoje abre qualquer Ofício, mas a lista de exercícios (`studyList`, D-122)
   só chega pelo `GET /api/session`, e só para o bloco 2.
3. As barras do Praticar ("7 de 10", "2 de 3 evidências") precisam do que falta em cada
   dimensão, e nenhuma função do Gregor devolve isso: os critérios só dizem sim ou não.
4. O Painel e a Ficha mostram o domínio geral e por matéria; hoje cada tela teria de
   somar os Ofícios sozinha.
5. A tela de Cartões recebe IDs da sessão e precisa do conteúdo deles; `/api/items` não
   busca por lista de IDs.

**Pronto quando:** as cinco leituras existem, só leem, seguem as regras das rotas
(D-097) e têm teste de integração com o seed.

## 2. O que foi verificado

1.1 `listSkills` devolve `hasStudy` e nenhum texto (`packages/db/src/queries/skills.ts:47-71`).
1.2 Os textos ficam em `skills.study_*`; as recomendações guardam `material_id`, sem FK
    (`packages/db/src/schema/skills.ts`), e os materiais ligados em `material_skills`
    com páginas (`packages/db/src/schema/material_skills.ts`).
1.3 O seed não tem texto de estudo nem materiais (`grep recommendations packages/db/seed/*`
    deu 0): o teste precisa gravar os seus.
2.1 `studyList(skill, state, minutes, rng?, fixation?)` recebe os minutos já sem a
    leitura (`packages/core/src/planner/study-list.ts:79`); quem chama decide a fase
    Aprender (`planLearning`, `packages/core/src/planner/session.ts:96-117`).
2.2 `getDaySession` grava o plano (`packages/db/src/queries/plans.ts:150-160`): a rota
    nova não pode chamá-la ("só leem").
2.3 A sessão do banco é montada sem `rng` (`plans.ts:145` e `:169`): a lista sai determinística.
3.1 Os critérios são `(exercises) => boolean` (`packages/core/src/mastery/proof.ts:39`), e
    `evaluateProofs` acha a tentativa que completa cada um.
3.2 O histórico de um Ofício para as provas sai de `selectLogs` e `selectGrades`
    (`packages/db/src/queries/history.ts`) e de `toEntry` (`packages/db/src/derive-memory.ts:97`).
4.1 D-041: domínio do Ofício = provadas ÷ que se aplicam, arredondado para baixo, igual
    ao do Painel. Não há regra escrita para a matéria.
5.1 `/api/items` tem página por ID e `due=true` (`apps/web/app/api/items/route.ts`); o
    limite é 100.
5.2 Rotas dinâmicas do Next 16: `params` é uma `Promise`
    (`apps/web/node_modules/next/dist/docs/01-app/03-api-reference/03-file-conventions/route.md`, "Route Context Helper").

## 3. Opções

**1A (recomendada).** Rota nova `GET /api/skills/[id]`: o Ofício com o estudo
(recomendações já com título e tipo do material; material apagado sai como
`material: null`, porque o JSON não tem FK) e os materiais ligados. Não muda
`/api/skills`. Risco baixo. Desfazer: apagar a rota.
**1B.** Pôr o estudo em `/api/skills`. A lista da Árvore passaria a carregar até ~10 mil
caracteres por Ofício, sempre. Descartada.

**2A (recomendada).** `GET /api/skills/[id]/exercises?mode=completa|curta` e, no core,
`skillExercises(state, skillId, session)`: se o Ofício está no bloco 2 da sessão de
hoje, a mesma lista da sessão; senão, `estimatedMinutes` (D-142), com a mesma fase
Aprender do bloco 2. A sessão é refeita em memória (com a escolha de hoje, se houver),
sem gravar. Ofício que não existe: 404 `oficio_inexistente`; bloqueado: 409 `oficio_bloqueado`;
de matéria arquivada: 409 `materia_arquivada`. A sessão é refeita **na hora do plano já
gravado** (mesmo `hashOf` do `GET /api/session`, só um SELECT), e com `now` só quando
ainda não há plano de hoje: assim a rota e o Painel veem a mesma sessão (D-099). Fora do
bloco 2: fase Aprender pelo `planLearning` (a leitura escolhida só existe no bloco 2), sem
os itens que os outros blocos da sessão já trazem e com o teto de Fluência do dia contando
esses itens (D-122, como `overFluencyCap`). A tela pede a lista de novo depois de cada
resposta. Risco médio. Desfazer: apagar a rota e a função.
**2B.** Ler os `item_ids` de `plan_items`: só serve ao bloco 2 e não tem os motivos.

**3A (recomendada).** `proofProgress(skill, history, now, timezone)` no core: cada
critério passa a contar as partes (feito e pedido) e o "sim" sai dessas contas. A prova
e a barra usam a mesma conta. Vai em `GET /api/skills/[id]` como `progress`. Dimensão
com prova gravada volta como provada, sem conta (a prova não se perde, D-085). Partes de
"sim ou não" (discriminação, transferência) e de quantidade exata (as categorias da
rodada, 2, 2 e 1: sobrar também é não cumprir) ficam como estão. Na Resolução, a barra
olha a rodada mais recente entre as tentativas de problema, como `problemRound`; o
critério continua olhando a rodada da tentativa que fecha. Risco médio: mexe nos
critérios; `proof.test.ts` guarda o comportamento. Commits separados: primeiro os
critérios refeitos sem mudar nada, depois a função, depois a rota. Desfazer: reverter.
**3B.** Uma segunda função só para a barra: duas cópias da regra, que podem divergir.

**4A (recomendada).** `masterySummary(skills, now)` no core e `mastery` em
`GET /api/progress`: por matéria e no geral, quantos Ofícios em cada estado e o domínio
= ⌊100 × Σ provadas ÷ Σ que se aplicam⌋. Matéria arquivada aparece marcada e fica fora
do geral. Sem dimensão que se aplica (matéria sem Ofício), o domínio é `null`. **4B.** Média dos percentuais dos Ofícios: um Ofício com 2 dimensões pesaria
igual a um com 5.

**5A (recomendada).** `GET /api/items?ids=a,b,c` (até 100, sem os outros filtros), na
ordem pedida, sem arquivados, com `missing` para os que não vieram. 400 para `ids` vazio,
repetido, com mais de 100, com ID inválido ou junto de outro filtro.

## 4. O que não fazer

- A tela escolher item ou somar domínio (D-115, D-076, `docs/12-boas-praticas.md`).
- Gravar plano nas rotas novas.
- Devolver a linha do banco inteira: campos escolhidos, um a um.

## 5. Recomendado

1A, 2A, 3A, 4A e 5A. Subtarefas, uma branch e um PR cada:

| # | Subtarefa | Modelo | Depende de |
|---|---|---|---|
| S1 | [Web] `GET /api/skills/[id]`: estudo e materiais; roadmap com o Praticar antes do Painel (critério do ticket: o Começar abre o modal de prova) | Sonnet | — |
| S2 | [Gregor] `proofProgress` e `progress` no `GET /api/skills/[id]` | Opus | S1 (mesma rota) |
| S3 | [Gregor] `skillExercises` e `GET /api/skills/[id]/exercises` | Opus | S1 (o mesmo `[id]` e a leitura dele) |
| S4 | [Gregor] `masterySummary` e `mastery` no `GET /api/progress` | Sonnet | — |
| S5 | [Web] `GET /api/items?ids=` | Sonnet | — |

S4 e S5 saem da `main` e não dependem entre si; podem dar conflito só em linhas vizinhas
de `docs/01-arquitetura.md` e `docs/06-decisoes.md`, resolvido no rebase.

## 6. Impacto em docs e testes

- `docs/01-arquitetura.md`: as rotas novas na tabela (cada subtarefa a sua).
- `docs/03-gregor.md`: `proofProgress` na seção 9, `skillExercises` na seção 5,
  `masterySummary` na seção 1. Skill `atelie-gregor` na lista de funções.
- `docs/06-decisoes.md`: uma decisão PROVISÓRIA por escolha (D-145 em diante).
- `docs/08-roadmap.md`: Praticar antes do Painel (S1).
- Testes novos: integração das rotas com o seed (dado extra gravado no teste), e no core
  `proofProgress`: para a dimensão que falta, existe trecho do histórico com a barra cheia
  ⇔ `evaluateProofs` dá a prova; a barra de Problemas não zera com um exercício de outra
  dimensão no meio da rodada. S3: plano gravado mais cedo, Ofício arquivado, aguardando,
  dominado, sem itens, com plano escolhido, item de Fluência já no bloco 1.
- Skill `atelie-gregor`: a assinatura de `studyList` ganha o `fixation` (já estava velha).

## Revisão (2026-12-28)

Revisores: 2 (frentes 1+2 e 3+4). Veredito: corrigir antes; corrigido no próprio plano.

| Achado | Gravidade | O que foi feito |
|---|---|---|
| Rota de exercícios com `now` e o Painel com a hora do plano (D-099) | importante | 2A usa a hora do plano gravado, só lendo |
| Fora do bloco 2, item repetido dos blocos 1 e 3 e teto de Fluência do dia (D-122) | importante | 2A tira esses itens e desconta a Fluência deles |
| "Barra cheia ⇔ prova" falso depois de um erro (D-085) | importante | provada volta como provada; equivalência testada até a tentativa que fecha |
| Barra de Problemas zera com exercício de outra dimensão | importante | barra olha a rodada mais recente de problemas |
| Categorias exatas da rodada e partes de sim ou não | importante | registrado em 3A |
| Matéria arquivada, Ofício inexistente | importante/menor | 409 `materia_arquivada`, 404 `oficio_inexistente` |
| Divisão por zero no domínio da matéria | menor | `null` |
| Recusas do `ids` | menor | 400 em cada caso, com teste |
| Material apagado na recomendação | menor | `material: null` |
| S3 duplicaria a leitura do `[id]` | menor | S3 depende de S1 |
| S2 num commit só | menor | três commits |
| Roadmap parecia fora do ticket | menor | é critério do ticket; citado |
| Linha 148 do item 2.3 | menor | a sessão sem `rng` está em `plans.ts:145` e `:169` |

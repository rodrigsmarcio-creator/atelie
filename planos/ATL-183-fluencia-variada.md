# ATL-183 · Fluência pede exercícios diferentes (D-114)

Estado: aprovado em 2026-12-25 pela esteira (rodada 4, D-089), com as correções da seção "Revisão". O Márcio ainda não leu: **decidida pela esteira, revisar**.

## 1. Problema
1. A Fluência se prova repetindo um exercício só: 10 respostas do mesmo item (5 num dia, 5
   no outro) cumprem 9 de 10, 2 dias e 4 por dia. A D-114 pede 6 itens diferentes entre os 10.
2. Ofício com menos de 6 exercícios de Fluência ativos passa a ter a prova impossível, e hoje
   a Fluência "nunca para" (o Ofício ficaria no bloco 2 praticando à toa, contra a D-118).
3. Prova antiga, conquistada repetindo, tem de continuar depois do `memory:rebuild` (D-091).
4. XP: confirmar que nada muda.

**Pronto quando:** 10 respostas do mesmo item não provam, 5 distintos não provam, 6 provam,
a prova antiga continua depois do rebuild, e o Ofício sem 6 exercícios não prende o bloco 2.

## 2. O que foi verificado
1.1 O critério olha `recent` = últimas `FLUENCY_WINDOW` tentativas válidas de fluência, e nele
    conta acertos no tempo e dias cheios (`packages/core/src/mastery/proof.ts:73-83`).
1.2 Prova é a primeira tentativa em que o prefixo cumpre o critério, mesmo que seja erro
    (`proof.ts:146`; D-085). O 6º item novo pode completar a prova, como o 10º exercício hoje.
1.3 Números ficam em `params.ts:37-46`, com comentário de origem (D-043, C-19, C-10).
1.4 Os testes atuais dão um item próprio a cada tentativa (`proof.test.ts:21-26`), então os
    casos de 9 e 10 exercícios seguem com 9 ou 10 itens distintos e não quebram.
1.5 Seed: a Fluência do Cálculo 1 sai na I14, com a janela I05 a I14, 10 itens distintos
    (`packages/db/src/seed-history.ts:73-80`, `seed.test.ts:77`). Não muda.
1.6 A simulação do planner dá a prova direto, sem `evaluateProofs`
    (`planner/session-simulation.test.ts:103-130`). Não muda.
2.1 A importação avisa abaixo de 12 exercícios de fluência, mas não recusa
    (`packages/db/src/import/check.ts:181-185`; `docs/09-schema-importacao.md:161-173`).
    Logo, um Ofício com menos de 6 é possível.
2.2 `stalledDimensions` só para Problemas e Explicação; o comentário diz que as outras
    "nunca param: dá para praticar repetindo itens" (`planner/waiting.ts:37-60`). A D-119
    traz o limite "dimensão sem item cadastrado não para o Ofício".
2.3 `evaluateProofs` recebe só o histórico, sem o catálogo de itens (`proof.ts:132-137`);
    `problemRound` já lê o catálogo em `state.memory` (`planner/round.ts:73-79`).
3.1 O rebuild nunca apaga prova: só `delete(memoryStates)` e `insert(proofs)...onConflictDoNothing()`
    (`packages/db/src/rebuild-memory.ts:80-85`); prova gravada não é recalculada
    (`derive-memory.ts:45-46,157-161`). Já existe teste genérico (`rebuild-memory.test.ts:82-93`).
4.1 O XP do exercício é acerto mais bônus das provas daquela tentativa (`xp/xp.ts:57-62`), e o
    `proofsEarned` sai da tabela `proofs` pelo `review_log_id` (`db/src/queries/record-review.ts:180-187`).
    A prova antiga mantém o bônus; a repetição já não paga acerto (D-106). Nada muda no XP.

## 3. Opções
1A (recomendada): `FLUENCY_MIN_DISTINCT_ITEMS = 6`; no mesmo `recent`, `new Set(itemId).size >= 6`,
   certos ou não, como os 4 por dia (D-085). Item repetido ocupa lugar na janela, como acerto
   lento. Risco baixo (uma condição a mais). Desfazer: tirar a condição.
1B: contar distintos só entre os acertos no tempo. Mais rígido, mas foge da leitura da D-085
   ("exercícios, certos ou não"); com 9 acertos exigidos, 1A já garante 5 itens acertados.
2A (recomendada): Fluência parada com causa nova `sem_exercicios` quando o Ofício tem menos de
   `FLUENCY_MIN_DISTINCT_ITEMS` itens ativos de fluência em `state.memory`. Pela D-119, só sai
   do bloco 2 se todas as que faltam estiverem paradas; senão fica com a linha no motivo.
   Risco baixo; mexe em `waiting.ts` e no tipo `WaitCause`. Desfazer: tirar o caso.
2B: mínimo = `min(6, itens ativos)`. Rejeitada: reabre a brecha (1 item repetido prova),
   contraria a D-114 e põe o catálogo em `evaluateProofs`, e o rebuild passaria a depender
   do conteúdo de hoje, não só do histórico (D-091).
2C: deixar para o ATL-184. Rejeitada: entre os dois tickets o Ofício ficaria preso; a regra que
   cria a impossibilidade é esta, e a esteira não pode travar.
3A: só teste novo no `packages/db` (a regra do rebuild já protege). Sem mudança de código.

## 4. O que não fazer
- Mudar a assinatura de `evaluateProofs` (2B).
- Escolher qual exercício a Fluência mostra: é do ATL-184 (não repetir enquanto há outro).
- Tocar no XP, no seed ou no validador de importação (o mínimo de 12 já cobre 6).

## 5. Recomendado
1A, 2A e 3A. Decisão nova D-121 (Decidida pela esteira, revisar): distintos na janela, certos
ou não; Fluência parada com `sem_exercicios` abaixo de 6 itens ativos; refina o limite da D-119.
Subtarefas:
1. ATL-199 [Gregor] Fluência exige 6 exercícios diferentes: parâmetro, condição em `proof.ts`,
   caso `sem_exercicios` em `waiting.ts` e `types.ts`, testes de `proof.test.ts` e
   `waiting.test.ts` da regra, docs. Sonnet. Depende de: nada.
2. ATL-200 [Testes] Fluência com repetição e prova antiga: casos de borda em `proof.test.ts`
   (10 do mesmo item; 5 e 6 distintos; o 6º distinto, errado, completa; repetido na janela
   empurra acerto antigo) e, em `rebuild-memory.test.ts`, histórico curto com 10 respostas ao
   mesmo item de fluência e a prova gravada: depois do `--apply` ela continua igual e não é
   listada como faltando. Sonnet. Depende de: ATL-199.

## 6. Impacto em docs e testes
- `docs/03-gregor.md` seção 9 (linha da Fluência e "Fluência por dia") e seção 5 (Ofício
  aguardando, causa `sem_exercicios`); bloco de tipos (`WaitCause`, linha 216).
- `docs/02-ciencia.md` C-10: a variedade, hipótese, D-114.
- `docs/09-schema-importacao.md:173`: "por quê" da Fluência cita os 6 diferentes.
- `docs/06-decisoes.md`: D-121.
- Testes que quebram: nenhum previsto (1.4, 1.5, 1.6). Testes novos: ATL-199 e ATL-200.

## Revisão (2026-12-25)

Revisores: 2 (frentes 1 e 2; frentes 3 e 4). Veredito: corrigir antes; as correções abaixo são certas e valem acima do texto das seções 1 a 6.

| Achado | Gravidade | O que foi feito |
|---|---|---|
| "Nenhum teste quebra" está errado: a simulação de 6 semanas (`session-simulation.test.ts`, 3 itens de fluência por Ofício) e `waiting.test.ts` ("Fluência por fazer: fica no bloco 2", Ofício sem item de fluência) quebram com a 2A | bloqueia (correção certa) | No ATL-199: `itemsOf` da simulação passa a 6 itens de fluência (f1 a f6), com o comentário corrigido, e os números da segunda corrida (D-120) conferidos de novo e atualizados se mudarem, dizendo no commit o que mudou; o Ofício W de `waiting.test.ts` ganha 6 itens de fluência, e entra um caso novo com menos de 6 (incluindo 0). A seção 6 lista esses arquivos |
| A 2A desfaz o limite da D-119 só para a Fluência, e o seed ganha a linha "Fluência: sem exercícios" no motivo (7 de 8 Ofícios sem item de fluência) | importante | A D-121 diz com todas as letras: Fluência com 0 a 5 itens ativos para (`sem_exercicios`); Compreensão conceitual e Autonomia sem item seguem não parando (limite da D-119). `docs/03-gregor.md` (casos de borda e a frase "as outras dimensões nunca param") atualizado. Aceito o motivo novo no seed |
| Contrato para o ATL-184 | importante | Exportar `FLUENCY_MIN_DISTINCT_ITEMS` e uma função `activeFluencyItems(skill, state)`, usada pelo `waiting.ts`. Nota para o ATL-184: na Fluência, o item de última tentativa mais antiga primeiro, usando `activeFluencyItems` |
| Texto do motivo não diz o que fazer | menor | "faltam N exercícios de Fluência: peça à Jane" (D-109) |
| Item arquivado: a prova conta o histórico, o bloco 2 conta só os ativos | menor | Custo aceito, escrito no plano e na D-121 |
| O teste do rebuild passaria mesmo sem a regra nova | menor | No mesmo teste, conferir antes que `evaluateProofs` com `proofs: []` nesse histórico não devolve mais a Fluência; depois rodar `--apply` e conferir que a prova gravada continua |
| C-10 não é o lugar natural da variedade | menor | Segue o ticket (C-10), com uma frase apontando para o C-19; o comentário do parâmetro cita "D-114, C-19" |

# ATL-184 · Quais exercícios fazer na matéria nova (D-115)

Estado: aprovado em 2026-12-25 pela esteira (rodada 4, D-089), com as correções da seção "Revisão". O Márcio ainda não leu: **decidida pela esteira, revisar**.

As escolhas abaixo são da esteira (D-089): **decididas pela esteira, revisar**, salvo a
pergunta da seção 5.

## 1. Problema
1. O bloco 2 diz qual Ofício estudar e por quantos minutos, mas sai com `itemIds: []`
   (`packages/core/src/planner/session.ts:275-282`). A tela teria de escolher os exercícios, e
   isso é regra do Gregor (D-115).
2. Não há tempo por exercício para cortar a lista nos minutos do Ofício: só o Ofício tem
   `estimatedMinutes`.
3. A lista precisa respeitar o que as provas pedem: Fluência com 6 diferentes (D-121), rodada
   de problemas do `problemRound` (D-093, D-100), nada acertado hoje (D-092), mesma entrada e
   mesma saída.
4. O plano gravado (D-099) precisa guardar a lista sem migration, e o ATL-185 (minutos pelo
   peso) e o ATL-190 (plano por método) vão chamar a mesma regra com outros minutos.

**Pronto quando:** cada Ofício do bloco 2 traz a lista ordenada de exercícios, cada um com
`reason`, dentro de `minutes − learnMinutes`; `docs/03-gregor.md` (seção 5) descreve a regra;
a simulação responde pela lista; `pnpm test` verde.

## 2. O que foi verificado
- 1.1 `SessionItem.itemIds` diz "vazio no bloco de matéria nova" (`types.ts:169`); `reason` é
  um só por Ofício (`types.ts:173`). Os blocos 1, 3 e 4 já põem itens nele (`session.ts:180-200`).
- 1.2 O corte vem antes do sorteio, e `rng` só muda a ordem (`session.ts:169`, `:194`; D-093).
- 1.3 A fase Aprender sai de dentro dos minutos do Ofício (`session.ts:76-94`, D-094).
- 2.1 Tempo existe só para revisão (`MIN_PER_MINI = 2`) e cartão (`MIN_PER_CARD = 1.5`)
  (`params.ts:95-98`). `estimated_minutes` é do Ofício (`docs/09-schema-importacao.md:79`) e
  `expected_seconds` só existe na fluência e não chega ao `MemoryItem` (`docs/09…:145`,
  `types.ts:72-81`).
- 3.1 Ordem canônica das dimensões: conceitual, fluência, problemas, autonomia, explicação
  (`mastery/mastery.ts:8-15`); é a mesma de `checkWaiting` (`waiting.ts:96`).
- 3.2 Liberado exige a conceitual (D-043). A Autonomia sai de qualquer acerto válido em
  exercício com 3 s ou raciocínio (`mastery/proof.ts:47-53`); a Explicação nunca a dá (D-100).
- 3.3 Fluência: janela de 10, 4 por dia em 2 dias, 6 diferentes (`proof.ts:74-84`). Num dia
  só, no máximo 10 − 4 = 6 exercícios ficam na janela junto com os 4 do outro dia.
- 3.4 `activeFluencyItems` (`waiting.ts:39-41`) e `stalledDimensions` (`waiting.ts:54-85`)
  estão exportados; `missingDimensions` não (`waiting.ts:43-46`).
- 3.5 `problemRound(skill, state)` escolhe pelo menor ID e completa a rodada começada
  (`round.ts:177-216`); o `roundId` é do app, quando o aluno começa (D-093). Problema tentado
  deixa de ser inédito (`round.ts:186`).
- 3.6 "Acerto de hoje" está em `itemsSettledToday`, privada (`queue.ts:37-51`). A contagem de
  hoje até `now` já tem padrão em `new-cards.ts:17-25`.
- 3.7 `MemoryItem` não tem `evidence` (`types.ts:72-81`): a lista não sabe qual evidência
  conceitual falta.
- 3.8 O reforço já tira os itens do bloco 1 (`session.ts:241`); nada impede o bloco 1 de
  trazer um item vencido do próprio Ofício do bloco 2.
- 4.1 `plan_items.item_ids_json` já existe e é gravado de `itemIds` em todos os blocos
  (`packages/db/src/schema/plan_items.ts:26-30`, `queries/plans.ts:27-48`). O hash é do estado
  (`plans.ts:21-24`): cada resposta já gera plano novo, e a sessão é refeita com a hora do
  plano (`plans.ts:90`).
- 4.2 A simulação escolhe "o primeiro item por ID de uma dimensão que falta e não está parada"
  (`session-simulation.test.ts:90-130`).

## 3. Opções
**1. Formato.** 1A (recomendada): `SessionItem.exercises: PlannedExercise[]`
(`itemId`, `goal: ProofKind | null` (null = prática), `minutes`, `reason`), preenchido só no
bloco 2 e `[]` nos outros, como `learnMinutes = 0`; `itemIds` vira a mesma ordem, e é o que o
banco guarda. Risco baixo: testes com `toEqual` de `SessionItem` ganham o campo. 1B: trocar
`itemIds` por objetos em todos os blocos (mexe no banco e nos 3 outros blocos). 1C: motivo por
item num mapa à parte (frágil).

**2. Tempo por exercício.** 2A (recomendada): `ITEM_MINUTES` em `params.ts`, hipótese sem
C-xx: conceitual 2, fluência 2, problemas 5, explicação 10, geral 2. 2B: `MIN_PER_MINI` para
tudo (rodada de 5 problemas em 10 min e Explicação em 2 min não são reais).

**3. Ordem e corte.** 3A (recomendada), em `planner/study-list.ts`, função pura
`studyList(skill, state, minutes, rng?)`:
- Dimensões que faltam e não estão paradas (`stalledDimensions`), nesta ordem: conceitual;
  **Explicação, se a conceitual já está provada** (espera a Jane; começar cedo põe a nota em
  paralelo); fluência; problemas; Explicação, se a conceitual ainda falta; Autonomia.
- Dentro da dimensão: nunca tentado antes de tentado; tentado pela última tentativa mais
  antiga; empate pelo ID. Item acertado hoje (D-092) não entra; cada item no máximo uma vez.
- Conceitual: os itens `dimension = 'conceitual'`. Fluência: `activeFluencyItems`, até
  `FLUENCY_WINDOW − FLUENCY_MIN_PER_DAY` (6) por dia, menos os exercícios válidos de fluência
  já feitos hoje (3.3); a ordem por última tentativa faz não repetir enquanto há outro.
  Problemas: os `itemIds` de `problemRound(skill, state)` (sem `rng`), na ordem do ID; rodada
  sem itens já é dimensão parada (ATL-181). Explicação: 1 por dia (zero se já houve hoje).
  Autonomia: só ganha item próprio (geral antes, depois outro exercício) se nada da lista pode
  conquistá-la.
- Corte pelos minutos: entra o que cabe em `minutes − learnMinutes`, pula o que não cabe e
  segue (como os candidatos do bloco 2, `session.ts:128-135`). Problema cortado deixa a rodada
  pela metade, e a D-100 a completa amanhã; o motivo diz "entram 2 de 5 problemas da rodada".
- Sobra depois de tudo o que falta provar: **prática** (`goal: null`) com exercícios das
  dimensões já provadas e gerais, pela mesma ordem; nunca problema inédito (gastaria a
  rodada), nunca Explicação, nunca cartão. Se ainda sobra, o `reason` do Ofício diz "sobram N
  min", e os minutos do Ofício não mudam (ver pergunta).
- `rng` só depois do corte, e só embaralha os itens nunca tentados de uma mesma dimensão
  (são o empate) e a rodada de problemas; não muda quem entra nem a ordem das dimensões.
- Item da lista do bloco 2 não se repete nos blocos 1 e 3 (3.8): o bloco 2 já é calculado
  antes, e a exclusão segue a do reforço.

Risco médio: muda o que o aluno faz no bloco 2. Desfazer: voltar `exercises` para `[]`.
3B: ordem canônica pura (a Explicação só entra depois de fluência e problemas caberem,
então espera a Jane mais tarde). 3C: intercalar dimensões (contraria o ticket).

**4. Dimensão sem item.** 4A (recomendada): não lista, sem causa nova; a regra do aguardando
não muda (D-119, D-121). Se a lista fica vazia, o Ofício leva "nenhum exercício para as
provas que faltam", e a prática enche o tempo. 4B: estender `sem_exercicios` a outras
dimensões (desfaz o limite da D-121 sem necessidade).

**5. Plano gravado.** 5A (recomendada): `itemIds` vai para `item_ids_json`, que já existe;
`exercises` (motivo e minutos por item) não é gravado: a sessão é refeita com a hora do plano
(D-099). Sem migration; só o comentário "vazio no bloco de matéria nova" muda em
`plan_items.ts:26` e `types.ts:169`. 5B: coluna nova para os motivos (migration à toa).

## 4. O que não fazer
- Escolher a rodada dentro da sessão ou gerar `roundId` (D-093 descartou).
- Embaralhar antes do corte (D-093). Passar `rng` ao `problemRound` aqui.
- Pôr problema inédito na prática ou repetir item na Fluência enquanto há outro.
- Mudar a regra do aguardando ou a divisão dos minutos (ATL-185).
- Pôr `evidence` no `MemoryItem` agora (3.7): muda o snapshot do banco. Fica como limite.

## 5. Recomendado
1A, 2A, 3A, 4A, 5A, numa decisão nova **D-122**. `studyList` recebe os minutos e devolve a
lista e as linhas do motivo: o ATL-185 só chama com a fatia nova, e o ATL-190 pode filtrar
dimensões pelo método sem mudar a ordem.

**Pergunta para o Márcio:** quando um Ofício não tem mais o que provar hoje e sobra tempo,
o que fazer? (a) Prática do que já foi provado no mesmo Ofício (recomendada e implementada
aqui: guia o aluno sem barreira, D-118, e não mexe na divisão do bloco); (b) liberar os
minutos para o próximo Ofício entrar (avança a matéria, mas é a divisão do bloco 2, que o
ATL-185 reescreve; ficaria para lá).

Subtarefas:
1. **ATL-201** · Regra e lista de exercícios do bloco 2 (Opus). `types.ts`
   (`PlannedExercise`, `SessionItem.exercises`), `ITEM_MINUTES` em `params.ts`,
   `planner/study-list.ts`, `settledToday` exportada de `queue.ts`, ligação em `session.ts`
   (blocos 1 e 3 sem os itens do bloco 2), comentários do `plan_items`, docs e D-122. Testes
   existentes atualizados só no que o campo novo muda. Depende de: nada.
2. **ATL-202** · Testes da lista (Sonnet). `study-list.test.ts`: ordem das dimensões e o caso
   da Explicação, nunca tentado antes de tentado, Fluência sem repetir e no teto de 6 por dia,
   rodada do `problemRound` e rodada começada, nada acertado hoje, corte pelos minutos e pela
   fase Aprender, prática sem problema inédito, dimensão sem item, determinismo com e sem
   `rng`. Simulação: `answer` responde o primeiro exercício da lista. Depende de: ATL-201.

## 6. Impacto em docs e testes
- `docs/03-gregor.md`: seção 5 (a lista, a ordem, o corte, a prática, blocos 1 e 3 sem os
  itens do bloco 2, o limite do 3.7), "Entrada e saída" (`exercises`) e seção 10
  (`ITEM_MINUTES`). `docs/06-decisoes.md`: D-122. ATL-201.
- Quebram: comparações exatas de `SessionItem` em `session*.test.ts` (campo novo) e o
  `itemIds` vazio do bloco 2 em `session-learn.test.ts:196`. ATL-201.
- Faltam: os testes do ATL-202 e a simulação pela lista.
- `packages/db`: só comentário; `plans.test.ts:44` já compara `item_ids_json` com o
  `itemIds` da sessão, então segue valendo com a lista.

## Revisão (2026-12-25)

Revisores: 2 (frentes 1 e 2; frentes 3 e 4). Veredito: corrigir antes; as correções abaixo são certas e valem acima do texto das seções 1 a 6.

| Achado | Gravidade | O que foi feito |
|---|---|---|
| Rodada de problemas dividida entre dias precisa continuar a mesma rodada | bloqueia (correção certa) | O `PlannedExercise` de problema ganha `roundId: ULID \| null`: o da rodada aberta do Ofício quando ela existe (a mesma conta de `problemRound`/D-100), `null` quando é rodada nova. A sessão só lista: não gera `roundId` nem reserva nada; a tela continua confirmando a rodada em `/api/round` (D-102). Teste no ATL-202: rodada cortada em 2 no dia 1 e completada no dia 2 com o mesmo `roundId` |
| A sessão passa a listar a rodada, contra `docs/03-gregor.md` seção 9 ("não pela sessão") e a alternativa descartada na D-102 | importante | A D-122 diz que refina a D-093 e a D-102 (lista sem reservar). A seção 9 do doc é atualizada |
| Plano refeito no mesmo dia não desconta o que já foi feito: o bloco nunca acaba | importante | `studyList` desconta dos minutos os `ITEM_MINUTES` das tentativas válidas de hoje no Ofício (como a D-120 faz com cartões), nunca abaixo de 0. Teste "plano refeito no meio do dia" |
| Explicação antes da Fluência foge da ordem do ticket e pode deixar menos de 4 de Fluência no dia | importante | Ordem canônica das dimensões que faltam (conceitual, fluência, problemas, autonomia, explicação). Exceção: a Explicação é antecipada (logo depois da conceitual provada) só se, depois dela, ainda couberem `FLUENCY_MIN_PER_DAY` exercícios de Fluência. Registrado na D-122 |
| Explicação ou Fluência que nunca cabem numa fatia pequena | importante | Limite conhecido na D-122 (o ATL-185, com a fatia mínima, é quem decide o tamanho). Teste com Ofício de 10 min que mostra o comportamento |
| "1 Explicação por dia" fora de `params.ts`; `ITEM_MINUTES` sem origem | importante | `EXPLANATIONS_PER_DAY = 1` e `ITEM_MINUTES`, ambos com comentário `HIPÓTESE (D-122)`, sem C-xx. O teto de 6 por dia na Fluência continua derivado, com comentário |
| A prática do bloco 2 tirava do bloco 1 itens que vencem hoje | importante | A prática (`goal: null`) não usa itens vencidos hoje (`buildQueues`); só os itens das provas saem dos blocos 1 e 3 |
| Contrato para ATL-185 e ATL-190 | menor | `studyList` recebe os minutos de exercício já sem a leitura; quem chama decide a fase Aprender. A frase sobre o ATL-190 vira: ele chama `studyList` com os minutos de exercícios escolhidos |
| Sobra sem motivo quando uma dimensão foi cortada | menor | O motivo diz "sobram N min" sempre que sobra |
| Ofício com dimensões sem item ocupa o bloco | menor | Citado na D-122 como limite da D-119 |
| Linhas erradas de `round.ts`, ordem da rodada, comentário de `plan_items.ts:25` | menor | Rodada na ordem que `problemRound` devolve; o comentário mantém "e no bloco pulado"; linhas corrigidas na implementação |
| Exportar `missingDimensions`; a simulação pode mudar | menor | Exportada no core; se os números medidos da D-120 (dias 27/33/34) mudarem, o commit diz o novo valor e a D-120 é atualizada |
| Perguntas para o Márcio (sobra de tempo; Explicação sempre cedo quando pulada) | — | Valem as recomendações: sobra vira prática do que já foi provado; a Explicação segue a regra acima. Vão para o resumo da rodada |

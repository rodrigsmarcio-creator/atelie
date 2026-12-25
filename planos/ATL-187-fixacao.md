# ATL-187 · Reforço acertado vai para os cartões com armadilhas até fixar (v2, FSRS)

Estado: aprovado em 2026-12-25 pela esteira (rodada 4, D-089), com as correções da seção "Revisão". O Márcio ainda não leu: **decidida pela esteira, revisar**.
Escolha do Márcio de 25/12: "O app decide" = o FSRS agenda a armadilha como um cartão; 1º teste no dia seguinte ao
acerto no reforço, os outros quando o FSRS pedir; a D-023 continua valendo.

## 1. Problema

1. O exercício errado (X) fica 14 dias no reforço mesmo acertado depois (R1-c2 na simulação).
2. A D-113 pede: acertou no reforço → cartões com testes com armadilha; 3 acertos seguidos
   fixam; errar no meio volta ao reforço; sem os 3, continua nos cartões até completar.
3. A armadilha já tem `memory_states` no banco, mas o Gregor não a vê (D-124); ela gasta o
   limite de cartões novos.
4. Sem armadilha ativa, X precisa de outro teste (D-124).

**Pronto quando:** X acertado sai do reforço e entra em fixação; o 1º teste aparece no bloco 4 no
dia seguinte e os outros na data do FSRS do item de teste, no máximo um por dia; 3 acertos
seguidos fixam, um erro volta ao reforço, sem prazo; tudo refeito do histórico, com motivo; R1-c2
fora do reforço do dia 2 em diante.

## 2. O que foi verificado

1.1 `wrongItems` = exercício com erro válido na janela, sem olhar o que veio depois
(`core/src/planner/queue.ts:63-71`, `:88-94`). O reforço só abre Ofício com erro recente ou
"Precisa revisar", e `skill.errors` não traz cartão (`types.ts:28`).
3.1 `deriveMemoryStates` já agenda toda tentativa com nota, armadilha inclusive
(`db/src/derive-memory.ts:122-145`); `recordReview` grava e devolve `nextDueAt` dela
(`queries/record-review.ts:207`, `:396-415`). Nenhuma migration falta.
3.2 O snapshot tira a armadilha de `memory` (`queries/snapshot.ts:125`) e monta `traps` sem o
cartão (`:128-138`, `:223`); `TrapItem` = `itemId`, `skillId`, `trapOf`, `archived`
(`core/src/types.ts:85-90`).
3.3 Nota do cartão: a dada, com teto por tentativa (`memory/review.ts:29-37`; 2ª e 3ª tentativa
no máximo Difícil, `params.ts:82`).
3.4 `newCardsTriedToday` conta todo cartão tentado hoje sem nota antes (`new-cards.ts:39-50`):
a armadilha gasta o limite.
3.5 Bloco 4: vencidos e depois novos; o corte tira do fim (`session.ts:528-551`; D-120).
3.6 **Medido** (`tsx` num script fora do repo, `schedule` do adaptador, acerto todo dia em que
vence, entrada no dia 1, 1º teste no dia 2):

| Item de teste | Testes nos dias | Fixa no dia |
|---|---|---|
| armadilha nova, Bom | 2, 3, 10 | 10 |
| armadilha nova, Difícil | 2, 3, 4 | 4 |
| armadilha nova, Fácil | 2, 10, 76 | 76 |
| o próprio X (erro dia 0, acerto dia 1) | 2, 6, 18 | 18 |
| substituto acertado 20 dias antes | 2, 36, 160 | 160 |

## 3. Opções

**1. Como a armadilha entra no FSRS.**
- **1A (recomendada):** `TrapItem` ganha `card: MemoryCard | null`, do `memory_states` que já
  existe (left join no snapshot). A armadilha continua fora de `memory`: não entra em
  `dueCards`, no "Precisa revisar" nem nos cartões novos. O Gregor lê a data dela em
  `trap.card.dueAt`, só enquanto ela é teste de fixação. **Sem migration.** Fora da fixação ela
  não é material de estudo (é teste de X, e X segue no FSRS dele): o FSRS continua agendando
  cada tentativa dela, e o cartão serve ao próximo ciclo. Risco baixo; desfaz tirando o campo.
- 1B: armadilha em `memory` como cartão comum. Revisada para sempre, mexe no "Precisa revisar"
  e no limite de cartões novos; cada regra teria de filtrar (descartado na D-124).

**2. Quando vence o teste.** Contrato: `fixationStates(state)` repassa as tentativas até `now`,
em ordem, por X ativo (dias por `calendarDays(timezone)` e `countedAt`, D-126).
- **2A (recomendada):**
  - nada → **reforço**: erro válido em X;
  - reforço → **fixação** (0 acertos, entrada = dia do acerto, pelo `at` dele): acerto válido em
    X; reforço → nada quando o último erro válido (de X ou de um teste de X) tem
    `ERROR_WINDOW_DAYS` ou mais (o erro nunca corrigido, como hoje);
  - fixação → reforço: erro válido em X ou erro no teste contado; fixação → nada com
    `FIXATION_HITS` acertos, motivo "fixou: 3 acertos seguidos". Sem prazo (D-113).
  - **Teste contado:** a 1ª tentativa válida do dia num item de teste de X, em dia depois da
    entrada e do último teste contado. Acerto = 1ª tentativa (`cardTry` 1), sem solução vista,
    nota diferente de Errei; no exercício, `correct: true` sem solução vista. Acerto na 2ª ou
    3ª tentativa é erro do teste. Solução vista e Explicação não contam nem gastam o dia.
  - **Vencimento:** sem teste contado no ciclo, o dia seguinte à entrada, tenha o item cartão ou
    não; depois, o dia do `dueAt` do cartão do item do último teste contado (o FSRS dele, já com
    esse teste), nunca o mesmo dia. Atrasado continua vencido.
  - **Item mostrado:** o do último teste contado, enquanto continuar elegível; senão, pela
    opção 3. Um item só por ciclo: com duas armadilhas novas o ciclo fixaria em 3 dias pelos
    passos curtos do FSRS (`learning`), o espaçamento de um cartão some.
  - **Por que não fere a D-023:** não há número novo. O "dia seguinte" é o mesmo amanhã do
    acerto de hoje (D-092) e da entrada do cartão novo (D-120): o item sem cartão não tem data
    do FSRS, e a entrada na fixação é o evento que pede o teste; com cartão antigo é uma revisão
    antecipada, e o FSRS registra o tempo real decorrido. Toda data depois disso é do FSRS.
- 2B: contar só o teste feito no dia em que venceu, refazendo o FSRS do item no core. Duplica o
  `derive-memory`; hoje não há tela que mostre o item fora da sessão. Fica para a "prática
  livre", se vier.
- 2C: cada armadilha pelo próprio FSRS, em rodízio dentro do ciclo. Fixa em 3 dias com duas
  armadilhas novas (a opção C que o Márcio não escolheu).

**3. Qual item de teste.** Itens de teste de X: as armadilhas de X (ativas e arquivadas contam
para o histórico); sem armadilha ativa, os exercícios ativos do mesmo Ofício e `dimension`
tentados antes da entrada e o próprio X, sem outros X em reforço ou fixação. Uma tentativa conta
para um X só (maior atraso, empate por `itemId`).
- **3A (recomendada):** armadilha ativa nunca tentada; senão a tentada com `dueAt` mais cedo;
  sem armadilha ativa, o substituto com `dueAt` mais cedo (o que o FSRS pede antes); sem
  substituto, o próprio X. Empates por `itemId`. Item tentado hoje (até com solução vista) não é
  escolhido; sem outro, o teste fica para amanhã. O item do teste sai dos blocos 1 a 3 enquanto
  é teste (como a lista do bloco 2, D-122). Teto de Fluência esgotado (D-122): o substituto
  espera amanhã, com o motivo do teto. O substituto vence o próprio X porque testa o conceito, e
  não a lembrança da resposta de ontem. Custo medido: o substituto bem sabido espaça muito
  (até o dia 160; ver a Pergunta).
- 3B: o próprio X antes do substituto (o cartão dele conhece o erro: dia 18). Contraria o
  critério do ticket e a D-124.

**4. `FIXATION_DAYS = 14`.**
- **4A (recomendada):** não criar. A duração vem do FSRS (escolha do Márcio). Fica só
  `FIXATION_HITS = 3` (evidência: D-113, escolha do Márcio). Muda o texto do Jira: no ATL-187,
  "`FIXATION_DAYS = 14` e `FIXATION_HITS = 3`" → "`FIXATION_HITS = 3`; os testes vêm do FSRS
  (D-023)" e "Passadas as 2 semanas… volta ao reforço" → "sem os 3 acertos continua nos cartões
  até completar"; ATL-208 idem; título do ATL-209 "prazo de 2 semanas" → "continua até
  completar".
- 4B: só para o motivo ("em fixação há N dias"): número sem decisão não vai a `params.ts`.
- 4C: teto de 14 dias puxando o teste: intervalo fixo, fere a D-023.

**5. XP, ofensiva, limite e provas.** **5A (recomendada):** armadilha dá XP de cartão (7/5/3,
nada se errou; `xp.ts` igual, D-124); substituto e X são exercício comum (10 XP, D-106; provas
como sempre); toda tentativa conta para a ofensiva; armadilha não dá prova (é cartão).
`newCardsTriedToday` ignora os IDs de `state.traps`: a fixação nunca tira cartão novo (D-118,
D-120).

**6. Ordem e corte no bloco 4.** **6A (recomendada):** fixação → vencidos → novos. Um item da
sessão por Ofício (como D-120), Ofícios pelo maior atraso do teste, empate por `id`; `reason`
"N testes de fixação" com o tipo ("com armadilha", "outro exercício do mesmo Ofício e dimensão,
sem armadilha", "o próprio exercício"); `breakdown` `{ fixacao, diasDeAtraso }`. Custo
`MIN_PER_CARD` para todos. O corte tira novos, depois vencidos, a fixação por último. Motivo do
bloco "N exercícios fixados hoje" quando o 3º acerto foi hoje. No reforço: abre também o Ofício
com `wrongItems` não vazio; `wrongItems` = X em reforço, do último erro para o mais antigo;
motivo "errou o teste de fixação" quando foi o teste. D-107 igual. Plano com 0 min de cartões
(D-128): o teste espera, sem prazo.

## 4. O que não fazer

- Intervalo fixo ou prazo de 2 semanas (D-023; escolha do Márcio).
- Tabela ou coluna de fixação: o estado sai do histórico (D-091).
- `trapOf` em `MemoryItem` (D-124).
- Contar armadilha no limite de cartões novos (D-118).
- Rodízio de armadilhas dentro do ciclo (2C).

## 5. Recomendado

1A, 2A, 3A, 4A, 5A, 6A. Decisão nova **D-130** (a próxima livre depois da D-129, se ela já
existir; decidida pela esteira, revisar): implementa a D-113 com o FSRS; muda a D-092 (janela do
reforço só para o erro não corrigido) e o limite da D-124. D-113, D-092 e D-124 apontam para ela.

Contrato (`planner/fixation.ts`):
`fixationStates(state) -> { itemId, skillId, phase: 'reforco' | 'fixacao', since, hits,
testItemId: ULID | null, test: 'armadilha' | 'substituto' | 'proprio' | null, daysLate }[]`;
`orderFixation(state, used) -> RankedPractice[]`. `TrapItem.card: MemoryCard | null`.

Subtarefas:
1. **ATL-208 Fixação no Gregor e armadilha com cartão no snapshot.** `FIXATION_HITS` em
   `params.ts`; `fixation.ts`; `wrongItems` pela fase; reforço e bloco 4 pela 6A; item de teste
   fora dos blocos 1 a 3; `newCardsTriedToday` sem armadilha. No `packages/db`: `card` nas
   armadilhas do snapshot (e no `export-fixture` e builders, padrão `null`). D-130 e docs.
   Teste mínimo de `fixation.ts` (entrada, 3 acertos, erro volta) e um do snapshot mostrando o
   cartão da armadilha depois do `memory:rebuild`. Opus. Depende de: ATL-182 e ATL-186 (na
   branch).
2. **ATL-209 Testes da fixação.** 3 acertos seguidos fixam; erro no teste e erro em X voltam ao
   reforço; sem os 3, continua nos cartões depois de 14 dias (troca o critério "volta ao
   reforço"); dois testes no mesmo dia contam um; acerto na 2ª tentativa é erro; solução vista
   não conta nem gasta o dia; 1º teste no dia seguinte com armadilha nova e com armadilha de
   cartão antigo (vencimento longo é antecipado); 2º e 3º na data do FSRS (tabela 3.6, Bom:
   dias 2, 3, 10); um item por ciclo e o nunca tentado no ciclo seguinte; substituto pelo `dueAt`
   e o próprio X; item tentado hoje não é escolhido; teto de Fluência adia o substituto; limite
   de cartões novos intacto; corte do bloco 4 deixa a fixação; reforço sai por tempo; **R1-c2**
   (errado no dia 0, acertado no dia 1) fora do reforço do dia 2 em diante e fixado no dia 10
   com Bom; determinismo (`expectDeterministic`). Sonnet. Depende de: ATL-208.

## 6. Impacto em docs e testes

- `docs/03-gregor.md`: seção 3 (armadilha agendada pelo FSRS, lida em `traps`; fixação), seção
  4 (reforço pela fase), seção 5 (bloco 4 com a fixação antes), seção 7 (XP da armadilha),
  seção 10 (`FIXATION_HITS`), "Entrada e saída" (`TrapItem.card`). `docs/04-dados.md`: snapshot
  com o cartão da armadilha. ATL-208.
- Quebram (ATL-208 corrige): `queue.test.ts` e `order.test.ts` nos errados já corrigidos,
  `snapshot.test.ts` e `fixture.test.ts` pelo campo novo em `traps`, talvez
  `session-simulation.test.ts` no bloco 3. Faltam: `fixation.test.ts` (mínimo no ATL-208, o resto
  no ATL-209).

## Pergunta para o Márcio (não trava o plano)

A fixação segue o FSRS do item de teste, então pode durar muito quando ele já é bem sabido:
armadilha nova com Fácil fixa no dia 76; substituto acertado há 20 dias, no dia 160 (tabela 3.6).
Enquanto isso o exercício só fica fora do reforço e aparece de vez em quando no bloco 4, sem
barreira. (a) Aceitar: o FSRS decide (recomendado, é a sua escolha "O app decide"). (b) Sem
armadilha, usar o próprio exercício antes de outro do mesmo Ofício: fixa por volta do dia 18,
mas muda o critério do ticket ("usa outro exercício no lugar").

## Revisão (2026-12-25)

Revisores: 2 (Gregor e decisões; banco, snapshot e testes). Veredito dos dois: aprovar com ajustes. Aprovado pela sessão aprovadora com todos os ajustes abaixo, que mandam sobre o corpo do plano. Opções: 1A, 2A, 3A, 4A, 5A, 6A. Decisão nova D-130 (Decidida pela esteira, revisar).

| # | Ajuste obrigatório | Onde |
|---|---|---|
| 1 | O reforço (bloco 3) abre e ordena o Ofício pela contagem de X na fase reforço vinda de `fixationStates` (inclui erro no teste de fixação), e não por `countRecentErrors(skill.errors)`. `skill.errors` fica só na penalidade do domínio. Vale em `queue.ts:95`, `order.ts:158-170` e no `weak` de `session.ts:510` (teto de Fluência). | ATL-208 |
| 2 | X em fixação sai dos blocos 1 a 3 (vencidos, reforço, prova e sobra do bloco 2), como o item de teste; o próprio cartão de X não aparece no bloco 1 nem no 3 enquanto ele está em fixação. Docs/03 registra que o domínio ainda conta o erro recente. Decidida pela esteira, revisar. | ATL-208 |
| 3 | `orderFixation` recebe as filas já filtradas pelo escopo do plano personalizado e por matéria ativa (`session.ts:461-463`). | ATL-208 |
| 4 | Lugares onde X e o item de teste saem dos blocos 1 a 3: `buildQueues` (`dueExercises`, `wrongItems`), `weak` em `session.ts`, `study-list.ts` (`place` de prova e a sobra, `:254-270`). `fixationStates` calculado uma vez por `planSession` e passado adiante. | ATL-208 |
| 5 | Tentativa num item comum a dois X conta para o X que entrou em fixação primeiro (`since` mais antigo), empate por `itemId`; repasse numa passada só, em ordem, por Ofício e dimensão. Nada depende do `dueAt` atual. | ATL-208 |
| 6 | Dias pela D-126: entrada na fixação pelo dia de `countedAt` do acerto; "tentado hoje", "depois da entrada" e "depois do último teste contado" por `touchesDay`. "Último erro com 14 dias ou mais" por `isRecentError`. | ATL-208 |
| 7 | Item do último teste que deixa de servir (armadilha ou substituto arquivado, substituto que virou outro X, armadilha nova por reimportação): o teste vence no `dueAt` do novo item se ele tiver cartão; senão, no dia seguinte ao último teste contado. Acertos e erros passados são recontados pelo conjunto atual. Limite aceito na D-130. | ATL-208, teste no 209 |
| 8 | `FIXATION_HITS = 3` com o comentário `HIPÓTESE (D-113, escolha do Márcio)`. | ATL-208 |
| 9 | Teto de Fluência (D-122) também quando o teste é o próprio X de Fluência. Candidato tentado sem cartão (só com solução vista) vem antes dos que têm cartão, empate por `itemId`. | ATL-208 |
| 10 | Testes que quebram: os que usam o `seed.json` (2 exercícios com erro e depois acerto entram em fixação no `now` do fixture): session, plan, custom-plan, session-edge e outros; `fixture.test.ts:95` ganha o campo `card`. Rodar todos e corrigir com o motivo. | ATL-208 |
| 11 | Builder `makeTrap` (`card: null` padrão) e helper de teste que atualiza `trap.card` pelo `schedule` a cada resposta, para os dias saírem do FSRS. | ATL-208 |
| 12 | Testes a mais no ATL-209: X que voltou pela armadilha com `recentErrors = 0` entra na parte dos erros antes dos vencidos (D-107) e respeita o teto de Fluência; Ofício do R1-c2 fora do bloco 3 do dia 2 em diante (salvo "Precisa revisar"); escopo do plano personalizado; armadilha arquivada no meio do ciclo; X arquivado em fixação; meia-noite (D-126); textos "errou o teste de fixação" e "N exercícios fixados hoje"; XP 7/5/3 da armadilha sem prova; R1-c2 montado com armadilha nova (fixa no dia 10 com Bom); desempate do item comum a dois X; aviso de cartões da D-129 conta os testes de fixação cortados; medida na `session-simulation` (Curta: cartões novos e vencidos ainda cabem; registrar o número). | ATL-209 |

Custos aceitos (registrar no docs/03): o substituto e o próprio X custam `MIN_PER_CARD` no bloco 4; o bloco 4 pode trazer exercício (a tela busca o tipo pelo ID); acerto na 2ª tentativa da armadilha é erro do teste, mas vale Difícil para o FSRS dela; com bloco de cartões pequeno a fixação pode deixar vencidos de fora.

Pergunta do planejador (fixação que dura 76 a 160 dias quando o item já é bem sabido): opção (a), aceitar, porque o FSRS decide (escolha do Márcio "O app decide") e não cria barreira. Vai na lista de perguntas para o Márcio conferir.

Seed com armadilha: fica fora deste ticket (sugestão opcional).

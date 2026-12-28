---
name: atelie-gregor
description: Regras obrigatórias para trabalhar no Gregor, o motor de regras do Ateliê (packages/core) — domínio por 5 dimensões, desbloqueio, revisão espaçada com FSRS, sessão do dia em 4 blocos, ofensiva e XP. Use sempre que a tarefa envolver agendamento de estudo, revisão espaçada, FSRS, cálculo de domínio ou confiança de um Ofício, árvore de pré-requisitos, sessão do dia, ofensiva, XP, nível, ou qualquer arquivo dentro de packages/core — mesmo que o pedido pareça uma mudança pequena, e mesmo que a palavra "motor" ou "Gregor" não apareça no pedido.
---

# Trabalhar no Gregor

O Gregor decide o que o usuário estuda e conta o progresso dele. Um erro aqui não
quebra a tela: faz o usuário estudar a coisa errada durante semanas sem perceber,
ou perder uma ofensiva que era dele. Por isso as regras abaixo são rígidas.

Leia `docs/03-gregor.md` antes de escrever código. Leia `docs/02-ciencia.md`
quando for criar ou alterar uma regra de decisão. Use os nomes de
`docs/07-glossario.md`: o Gregor não é IA, é um motor de regras. O ticket do
Jira (chave `ATL`) diz qual regra mudar; siga `docs/11-esteira.md`.

## Contrato

```ts
planSession(state: StateSnapshot, plan: 'completa' | 'curta' | CustomPlan, rng?: Rng) -> DaySession   // CustomPlan: o plano do aluno, ajustado com motivo, nunca recusado; avisos em notices, { subjectId, text } sem o nome da matéria (D-128, D-138); no recomendado, o bloco 1 ganha a sobra dos blocos 3 e 4 e até REVIEW_FROM_NEW_MAX min do bloco 2 (nunca abaixo do mínimo das matérias que entraram; se o rodízio mudaria, só a sobra), quando sobram vencidos fora dos blocos 1 e 3 (D-150)
recommendPlan(state: StateSnapshot, mode: 'completa' | 'curta') -> StudyPlan   // a sessão do modo como escolhas: minutos reais por matéria e método (D-127)
problemRound(skill: SkillState, state: StateSnapshot, rng?: Rng) -> { roundId: ULID | null; itemIds: ULID[]; answered: number; reason: string[] }   // retoma a rodada começada; null = nova
contentNeeds(state: StateSnapshot) -> ContentNeed[]   // o que pedir à Jane: candidatos com dimensão sem conteúdo, aguardando ou não; não muda a sessão (D-136)
studyList(skill: SkillState, state: StateSnapshot, minutes: number, rng?: Rng, fixation?: FixationState[]) -> { exercises: PlannedExercise[]; reason: string[] }   // lista do bloco 2; minutes já sem a leitura
skillExercises(state: StateSnapshot, skill: SkillState, session: DaySession) -> SkillExercises   // a lista de qualquer Ofício: a do bloco 2, ou fora dele com estimatedMinutes, sem repetir os outros blocos (D-147)
splitByWeight(subjects: SplitSubject[], minutes: number, studyDays: number, { rotation?, chosen? }) -> SubjectSlice[]   // fatia de cada matéria no bloco 2; 0 min = fora hoje, com motivo
fillSlices(slices: SubjectSlice[], ordered: RankedSkill[]) -> PlacedSkill[]   // o primeiro Ofício de cada matéria na fatia, a sobra em Ofícios inteiros
mastery(skill: SkillState, now: ISODate) -> { dimensions: 0..5; applicable: 2..5; confidence: 0..1; missing: ProofKind[]; reason: string[] }
masterySummary(state) -> { overall: MasteryGroup; subjects: (MasteryGroup & { subjectId; archived })[] }   // Ofícios por estado e ⌊100 × provadas ÷ aplicáveis⌋, null sem Ofício (D-148)
isUnlocked(skill: SkillState, all: SkillState[]) -> boolean
unlocksCount(skill: SkillState, all: SkillState[]) -> number
skillStatus(skill: SkillState, all: SkillState[]) -> { status: SkillStatus; reason: string[] }   // all = todas as matérias
findCycles(graph: ReadonlyMap<ULID, readonly ULID[]>) -> ULID[][]
schedule(card: MemoryCard | null, grade: Grade, now: ISODate, timezone: string, sentAt?: ISODate) -> MemoryCard   // null = primeira revisão; now = countedAt
retrievability(card: MemoryCard, now: ISODate, timezone: string) -> 0..1
gradeOf(attempt) -> Grade | null   // aplica o teto do cartão; null = não agenda revisão
needsReview(skill: SkillState, memory: MemoryItem[], now: ISODate, timezone: string) -> boolean
evaluateProofs(skill: SkillState, history: ReviewHistory, now: ISODate, timezone: string) -> EarnedProof[]   // { kind, reviewLogId }
proofProgress(skill, history: ReviewHistory, now: ISODate, timezone: string) -> DimensionProgress[]   // barras do Praticar: as partes (done, needed) de cada critério que falta, a mesma conta da prova (D-146)
streak(attempts: Attempt[], now: ISODate, timezone: string) -> { current: number; best: number; activeToday: boolean }   // quem chama soma a prática livre, que state.attempts não traz (D-151)
freePractice(state: StateSnapshot, session: DaySession) -> { available: boolean; items: { itemId; skillId; dueAt }[]; reason: string[] }   // só com os 4 blocos pulados; já respondido, sem Explicação, matéria ativa, sem revisão hoje, dimensão provada ou revisão a FREE_PRACTICE_MIN_DAYS dias (D-151)
isFreePracticeItem(state: StateSnapshot, itemId: ULID) -> boolean   // a conferência da gravação
xpOf(attempt: Attempt, repeated?: boolean) -> number   // repeated: o item já foi acertado no dia
totalXp(attempts: Attempt[], now: ISODate, timezone: string) -> number   // posterior a now não conta
level(totalXp: number) -> { level: number; xpInLevel: number; xpToNext: number }   // xpToNext = o que falta
countedAt(attempt: { at, openedAt? }, timezone: string) -> ISODate   // o instante do dia da tentativa (D-126)
dayKeyOf(timezone: string) -> (at: ISODate) => string   // o dia do usuário em AAAA-MM-DD; a única conta do dia, também no db
```

Tipos completos em `docs/03-gregor.md`. `db` monta o `StateSnapshot`; o core nunca
consulta o banco.

## Pureza

`packages/core` não pode importar `db`, `api`, `web`, nem nada que faça I/O.

Proibido dentro de `core`:
- `new Date()` ou `Date.now()` sem argumento. A data de "agora" e o fuso entram
  como parâmetro (`state.now`, `state.timezone`). A ofensiva na virada do dia só
  é testável assim.
- `Math.random()`. Se precisar de aleatoriedade (embaralhar itens dentro de um
  Ofício), receba um gerador com semente. A ordem dos Ofícios nunca é aleatória.
- Leitura de variável de ambiente, de arquivo ou de rede.
- O que depende do fuso ou do idioma da máquina: `getDate()`, `setHours()` e
  parecidos, `toDateString()`, `toLocale*String()`, `localeCompare()`, `format()` sem data. Use
  `Intl.DateTimeFormat` com o `timezone` recebido, e `<` e `>` para ordenar texto.
- Importar `ts-fsrs` fora de `memory/fsrs-adapter.ts`.

O lint barra tudo isso, também nos testes (D-082). Escapam dele, então não use: `toString`,
`String()` e template com data (fuso da máquina), `Intl.Collator` sem idioma, data sem fuso vinda
de variável,
apelido (`const D = Date`) e `Intl.DateTimeFormat` sem `timeZone`. Nos testes,
`expectDeterministic(fn, input)`, de `src/testing/`, confere que a mesma entrada
dá a mesma saída e não é alterada.

Isso existe para uma coisa só: reproduzir uma decisão. Quando o usuário perguntar
"por que o programa me mandou estudar isso na terça", você precisa rodar a mesma
entrada e obter a mesma saída.

## Parâmetros

Todo número que influencia decisão fica em `core/src/params.ts`, nunca no meio
da lógica. Cada um leva um comentário com a origem:

```ts
/** HIPÓTESE (2026-11): duas dimensões diferentes liberam o próximo Ofício. C-14 sustenta o termo, não o valor. */
export const UNLOCK_MIN_DIMENSIONS = 2;

/** EVIDÊNCIA: docs/02-ciencia.md C-04 — feedback obrigatório. */
export const FEEDBACK_REQUIRED = true;
```

Se não souber dizer se um número é hipótese ou evidência, ele é hipótese.
Marque assim. `DaySession.params` recebe uma cópia dos valores usados. XP, curva
de nível, penalidade de erro e durações dos blocos são hipótese até haver uso
real.

## FSRS

Não reimplemente a matemática do FSRS. Use a biblioteca (`ts-fsrs`), atrás de
`core/src/memory/fsrs-adapter.ts`. Nenhum outro arquivo importa a biblioteca
direto. O dia em que a versão do algoritmo mudar, só esse arquivo muda.

O FSRS agenda **todos os itens desde o MVP**; não existem intervalos fixos. A
revisão de um Ofício vem da recuperabilidade média dos itens dele, contra
`RETENTION_TARGET`. Nunca armazene recuperabilidade: calcule a partir do tempo
decorrido.

## Explicabilidade

Toda decisão devolve `reason: string[]` (frases em português, legíveis na tela)
e `breakdown` (cada critério de ordenação). Uma saída sem motivo é um bug, mesmo
que o resultado esteja correto. Bloco pulado também tem motivo.

## Domínio: 5 dimensões, sem perder prova

Domínio é a cobertura das 5 dimensões (conceitual, fluência, problemas,
autonomia, explicação). **Liberado** = 2 dimensões diferentes, **uma delas a
Compreensão conceitual** (abre os dependentes). **Dominado** = todas as que se
aplicam: as 5, salvo as que a Jane marcou em `not_applicable` (fluência,
problemas ou explicação; conceitual e autonomia sempre se aplicam; D-043).
Confiança = dimensões ÷ as que se aplicam, menos uma penalidade temporária por
erro recente.

- O reforço traz os errados de todos os Ofícios antes de qualquer vencido (D-107), e o
  "Precisa revisar" conta por dia de calendário (D-108).
- Toda regra por dia usa o dia da tentativa (`countedAt`, `attemptDays`): a abertura do dia
  anterior até `OPENING_TOLERANCE_MINUTES` antes do envio, senão o envio (D-126). As checagens
  que evitam repetir o que ele acabou de fazer (acerto de hoje, cartões novos, Fluência e
  Explicação de hoje, "começou hoje") contam também o dia do envio (`touchesDay`).
- Erro **baixa a confiança**, nunca as dimensões, e põe o Ofício na fila de
  reforço (bloco 3). Só exercício errado conta; cartão "Errei" não (D-038).
- Prova conquistada **nunca é removida**. O decaimento é o marcador "Precisa
  revisar", vindo do FSRS.
- `correct: null` é a Explicação, que o app não corrige: nem acerto nem erro. Compare
  com `=== false` para achar erro; `!correct` a trataria como erro (D-100).
- Tentativas com `viewed_solution = true` nunca entram em domínio, em XP nem em
  erro (C-05). Elas contam para a ofensiva.
- Não simplifique isso de novo sem decisão nova em `docs/06-decisoes.md` (D-022).

## Sessão do dia

4 blocos fixos, nesta ordem: revisão pré-matéria com mini exercícios (10–15
min), matéria nova (40–50), reforço em pontos fracos (20–30), cartões (15–20).
Modos Completa (15/50/30/20, teto) e Curta (8/25/15/10). Bloco vazio é pulado,
com motivo; o tempo não é redistribuído, salvo no plano personalizado (D-129) e na fila de
revisões do recomendado (D-150, na linha de planSession), que pode levar o bloco 1 além da faixa. O bloco 2 é dividido pelo peso das matérias com Ofício
para hoje (`planner/split.ts`, D-123): fatia mínima `SUBJECT_MIN_MINUTES` (10), presa e redividida
até ninguém ficar abaixo; com mais matérias que vagas (5 na Completa, 2 na Curta), rodízio por dia
de estudo, que passa adiante quem não tem Ofício hoje e mantém quem já começou hoje; peso 0 só
numa vaga que sobrou ou na sobra. O primeiro Ofício de cada matéria entra na fatia, parcial se
preciso; quem precisa de menos cede a sobra pelo peso; o resto vai a Ofícios inteiros. Motivo sem
o nome da matéria (o Gregor não o recebe).
Ofício cujas provas que faltam estão todas paradas (Fluência com menos de 6 itens ativos, sem problemas
inéditos para a rodada, Explicação esperando a nota da Jane) fica **aguardando**: sai do bloco 2 para
`DaySession.waiting`, com causa e motivo, e o próximo entra; não é estado da Árvore (D-119, D-121;
hipótese, sem C-xx). O que pedir à Jane sai antes, em `contentNeeds`, aguardando ou não, e
inclui a dimensão sem nenhum item (`sem_itens`), que nunca faz o Ofício aguardar (D-136). A prova de Fluência pede 6 itens diferentes entre os 10 (D-121).
Depois dos cartões vencidos, o bloco 4 traz até `NEW_CARDS_PER_DAY` (5) cartões novos por dia,
de Ofícios já tentados, com o do bloco 2 primeiro; o que foi tentado hoje gasta o limite (D-120).
Cada Ofício do bloco 2 traz a lista de exercícios (`exercises`, D-122): o que falta provar, na
ordem das dimensões (a Explicação vem primeiro quando a conceitual já está provada e depois dela
ainda cabe o mínimo do dia da Fluência), o nunca feito antes, até 6 de Fluência por dia (os blocos
1 e 3 não passam desse teto), a rodada do `problemRound` com o
`roundId` dela, nada acertado hoje, cortada pelos `ITEM_MINUTES` e descontado o já feito hoje;
sobra vira prática do já provado. O exercício guardado para a fixação só entra na prova que ainda
falta, depois dos livres (D-144). Esses itens saem dos blocos 1 e 3. No dia da primeira
tentativa a fase Aprender continua contada, para o plano refeito não passar dos minutos. Vence por dia de calendário, e o que foi acertado hoje só volta amanhã (D-092). O Gregor não escolhe horário (o Planejar cria **um** evento por
sessão).

## Ofensiva e XP

- **Ofensiva:** qualquer tentativa registrada conta como um dia (certa, errada
  ou com solução vista); ler não conta; dia do fuso `America/Sao_Paulo`; sem
  proteção de dia perdido no MVP.
- **XP:** só acerto válido em exercício, prova conquistada e cartão respondido.
  No cartão de alternativas o XP vem da **tentativa** (7, 5 e 3; esgotou, 0) e
  no dissertativo é fixo (3) com o mínimo escrito, mesmo com a nota Errei; nunca da
  nota que o Márcio se dá (D-043). Erro, solução vista e leitura não dão XP;
  a exceção é o erro que completa uma prova, que dá só o bônus dela (D-088). Em exercício, só
  o primeiro acerto de cada item no dia paga os 10 (D-106).

## Provas

Os critérios das cinco provas estão em `docs/03-gregor.md`, seção 9. A prova é
calculada sobre o **histórico** do Ofício (`review_logs` e as notas da Jane em
`explanation_grades`), não sobre uma tentativa (D-043); só a Autonomia sai de
um acerto isolado. O item diz a que prova serve por `items.dimension` e pelos
campos dela (`evidence`, `category`, `expected_seconds`, `rubric_json`; D-057).
Cartão nunca conquista prova (D-037).

## Testes

Teste junto com a mudança, nunca depois. Cobertura alta em `packages/core` é
exigida pelo CI. Mínimo para qualquer alteração de regra:

1. O caso normal (fixture `packages/core/test/fixtures/seed.json`, o mesmo do
   seed do banco).
2. O usuário novo, sem nenhum histórico.
3. O caso degenerado: nenhuma tentativa, nenhum item, grafo vazio.
4. Determinismo: a mesma entrada com a mesma data dá exatamente a mesma saída.

Ofensiva e XP têm casos próprios (virada do dia em São Paulo, dia perdido, erro
sem XP, salvo o bônus da prova que ele completar, D-088). Use datas fixas nos testes. Se um teste precisa da data de hoje para
passar, o teste está errado.

## Antes de encerrar

Diga no chat: o que mudou, qual regra de decisão foi afetada, e qual linha de
`docs/02-ciencia.md` a sustenta. Se não sustenta nenhuma, diga que é hipótese.
Se a mudança for uma decisão de produto, acrescente a linha em
`docs/06-decisoes.md`.

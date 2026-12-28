# 03 · O Gregor (motor)

Especificação de `packages/core`. O Gregor responde a perguntas de regra: **dado
o estado atual, o que está dominado, o que está desbloqueado, o que estudar hoje,
quantos dias seguidos, quanto XP?** É um motor de regras, determinístico. Não é
IA, não aprende sozinho, não chama rede. No MVP ele faz seis coisas: calcular
domínio, decidir o que está desbloqueado, agendar revisões (FSRS), montar a sessão
do dia, contar a ofensiva e somar o XP.

Leia `docs/02-ciencia.md` antes de alterar qualquer regra. Cada regra abaixo
cita a linha C-xx que a sustenta ou diz "hipótese".

## Princípios não negociáveis

1. **Puro.** Sem `Date.now()`, `Math.random()`, I/O, variável de ambiente ou
   import de `db`/`web`. `now`, `timezone` e `rng` entram como parâmetro.
2. **Determinístico.** Mesma entrada, mesma data, mesma saída, byte a byte.
3. **Explicável.** Toda saída tem `reason: string[]`. Sessão sem motivo é bug.
4. **Parametrizado.** Todo número de decisão em `params.ts`, com comentário
   dizendo se é hipótese ou evidência (e qual C-xx).
5. **Domínio sem erro de leitura.** Domínio só vem de prova; leitura não conta.
6. **FSRS atrás de adaptador.** Só `memory/fsrs-adapter.ts` importa `ts-fsrs`.
7. **Prova conquistada nunca é removida.** O decaimento é a revisão
   ("precisa revisar"), não a perda de prova.

## Entrada e saída

```ts
// types.ts
export type ISODate = string; // "2026-11-19T09:00:00.000Z"
export type ULID = string;

// As 5 dimensões de domínio (D-022). Cada uma é um tipo de prova.
export type ProofKind =
  | 'conceitual' // compreensão conceitual
  | 'fluencia' // fluência procedimental
  | 'problemas' // resolução de problemas
  | 'autonomia' // sem consultar
  | 'explicacao'; // explicar com as próprias palavras

export interface Proof {
  kind: ProofKind;
  at: ISODate;
  itemId: ULID;
}

export interface SkillState {
  id: ULID;
  subjectId: ULID;
  name: string; // usado nos motivos
  depth: number; // distância da raiz na Árvore
  prereqIds: ULID[];
  notApplicable: ('fluencia' | 'problemas' | 'explicacao')[]; // marcado pela Jane (D-043)
  proofs: Proof[]; // provas conquistadas (derivado de review_logs)
  errors: ISODate[]; // exercícios válidos errados (para o reforço); cartão não entra
  estimatedMinutes: number; // 10–40, vem do conteúdo
  hasStudy: boolean; // tem texto de estudo, lido na fase Aprender (D-056)
}

// Retorno de mastery: quanto do Ofício foi provado, e quanto confiar nisso.
export interface Mastery {
  dimensions: number; // 0 a 5, só as que se aplicam
  applicable: number; // 2 a 5: 5 menos as que a Jane marcou "não se aplica"
  confidence: number; // 0 a 1
  missing: ProofKind[]; // o que falta para Dominado
  reason: string[];
}

// Estado do Ofício na Árvore. "Precisa revisar" é um marcador à parte, não um estado.
export type SkillStatus = 'bloqueado' | 'disponivel' | 'em_pratica' | 'liberado' | 'dominado';

export interface SkillStatusResult {
  status: SkillStatus;
  reason: string[];
}

export type ItemKind = 'multipla_escolha' | 'cartao' | 'aberta';
// Marcado pela Jane (D-057); null = exercício geral, só vale para a Autonomia.
export type ItemDimension = 'conceitual' | 'fluencia' | 'problemas' | 'explicacao';
export type ItemEvidence = 'reconhecimento' | 'interpretacao' | 'representacao' | 'discriminacao';
export type ItemCategory = 'rotineira' | 'nao_rotineira' | 'transferencia';

export type Grade = 1 | 2 | 3 | 4; // Errei, Difícil, Bom, Fácil

// Estado do FSRS, com os campos de memory_states. Só o adaptador os interpreta.
export interface MemoryCard {
  dueAt: ISODate; // próxima revisão
  stability: number;
  difficulty: number;
  scheduledDays: number;
  learningSteps: number;
  reps: number;
  lapses: number;
  state: 0 | 1 | 2 | 3; // New, Learning, Review, Relearning
  lastReviewAt: ISODate;
}

export interface MemoryItem {
  itemId: ULID;
  skillId: ULID;
  kind: ItemKind;
  dimension: ItemDimension | null; // cartão é sempre null
  category: ItemCategory | null; // só em item de problemas
  // null = sem revisão agendada. Não quer dizer inédito: item visto só com a
  // solução aberta também não tem cartão.
  card: MemoryCard | null;
}

// Armadilha: cartão de alternativas ligado a um exercício do mesmo Ofício (D-113, D-124).
// Fica fora de `memory`; as tentativas nela entram em `attempts` como cartão. É o teste de
// fixação do exercício de origem, na data do cartão dela (D-130).
export interface TrapItem {
  itemId: ULID;
  skillId: ULID;
  trapOf: ULID; // exercício de origem, nunca arquivado
  archived: boolean; // armadilha arquivada: sai do uso, mas liga as tentativas dela à origem
  card: MemoryCard | null; // o FSRS da armadilha; null = sem revisão agendada
}

export interface SubjectState {
  id: ULID;
  weight: number; // 0–100, soma 100
  // Encerrada: a sessão não agenda nada dela, mas os Ofícios valem como pré-requisito.
  archived: boolean;
}

// Uma tentativa registrada (de review_logs).
export interface Attempt {
  skillId: ULID;
  itemId: ULID;
  at: ISODate;
  correct: boolean | null; // null = Explicação: o app não corrige, então não é acerto nem erro
  viewedSolution: boolean;
  kind: 'exercicio' | 'cartao';
  grade: Grade | null; // só em cartão
  cardTry: 1 | 2 | 3 | null; // tentativas usadas; null em exercício e em cartão dissertativo
  writtenChars: number; // tamanho da resposta sem espaços nas pontas; 0 se não escreveu
  roundId: ULID | null; // rodada da Resolução de problemas
  proofsEarned: ProofKind[]; // provas que esta tentativa conquistou
  // Explicação sem solução vista e sem nota da Jane importada até `now`; false no resto (D-119).
  awaitingGrade: boolean;
  // Hora em que o servidor registrou a abertura da questão (D-116, D-125); ausente ou null
  // quando o app não mandou abertura, e aí vale `at`.
  openedAt?: ISODate | null;
}

export interface StateSnapshot {
  now: ISODate;
  timezone: string; // "America/Sao_Paulo"
  skills: SkillState[];
  memory: MemoryItem[]; // itens ativos, sem as armadilhas
  traps: TrapItem[]; // em ordem de itemId; sem as de origem arquivada
  subjects: SubjectState[];
  attempts: Attempt[]; // todas menos a prática livre (D-151), em ordem; alimenta XP e, com a livre, a ofensiva
}

// Notas da Jane para a Explicação, de 0 a 2 por critério.
export type RubricCriterion =
  'correcao' | 'justificativa' | 'coerencia' | 'aplicacao' | 'limitacoes';
export type RubricScores = Record<RubricCriterion, 0 | 1 | 2>;

export interface ReviewHistoryEntry {
  reviewLogId: ULID;
  itemId: ULID;
  at: ISODate;
  correct: boolean | null; // null = Explicação, como em Attempt
  viewedSolution: boolean;
  answerMs: number;
  reasoningChars: number; // tamanho do raciocínio sem espaços nas pontas; 0 se não escreveu
  roundId: ULID | null; // rodada da Resolução de problemas
  kind: ItemKind;
  dimension: ItemDimension | null;
  evidence: ItemEvidence | null; // só em item conceitual
  category: ItemCategory | null; // só em item de problemas
  expectedSeconds: number | null; // só em item de fluência; null = sem relógio
  rubric: RubricScores | null; // null = sem avaliação da Jane
  openedAt?: ISODate | null; // como em Attempt: a abertura registrada pelo servidor
}

// O histórico de um Ofício só, em ordem. Fica fora do StateSnapshot: só as provas o usam.
export type ReviewHistory = ReviewHistoryEntry[];

// Retorno de evaluateProofs: a prova e a tentativa que completou o critério.
export interface EarnedProof {
  kind: ProofKind;
  reviewLogId: ULID;
}

// Retorno de streak: a ofensiva, em dias seguidos.
export interface Streak {
  current: number; // termina hoje, ou ontem se hoje ainda não tem tentativa
  best: number; // o recorde
  activeToday: boolean;
}

// Retorno de level: a barra é xpInLevel / (xpInLevel + xpToNext).
export interface Level {
  level: number; // começa em 1
  xpInLevel: number; // já ganho neste nível
  xpToNext: number; // o que falta para o próximo, não o custo do nível
}

// Gerador com semente, em [0, 1). Só embaralha itens dentro de um Ofício.
export type Rng = () => number;

export type SessionMode = 'completa' | 'curta';
export type BlockKind = 'revisao_previa' | 'materia_nova' | 'reforco' | 'cartoes';

// Um exercício da lista do bloco 2 (D-122), na ordem em que o aluno faz.
export interface PlannedExercise {
  itemId: ULID;
  goal: ProofKind | null; // a prova que ele busca; null = prática do que já foi provado
  minutes: number; // estimado, de ITEM_MINUTES
  // Em problema: a rodada aberta do Ofício, ou null se é rodada nova (o app dá o ID, D-093).
  // null fora dos problemas.
  roundId: ULID | null;
  reason: string[];
}

export interface SessionItem {
  skillId: ULID;
  itemIds: ULID[]; // itens a praticar; no bloco 2, os de `exercises`, na mesma ordem
  minutes: number;
  // Parte de `minutes` que é a fase Aprender, antes da prova; 0 = sem a fase (D-094).
  learnMinutes: number;
  exercises: PlannedExercise[]; // a lista do bloco 2; vazia nos outros blocos
  reason: string[]; // ex.: ["3 itens vencidos há 2 dias"]
  breakdown: Record<string, number>; // cada termo da ordenação, para auditoria
}

export interface SessionBlock {
  block: 1 | 2 | 3 | 4;
  kind: BlockKind;
  minutes: number; // duração total do bloco nesta sessão
  items: SessionItem[];
  skipped: boolean; // true = bloco vazio, pulado
  reason: string[]; // sempre preenchido, inclusive quando pulado
}

export type ParamValue =
  number | boolean | string | readonly number[] | Readonly<Record<string, number>>;

// Por que um Ofício está aguardando (D-119).
export type WaitCause = 'nota_da_jane' | 'sem_problemas' | 'sem_exercicios';

// Ofício candidato ao bloco 2 sem nada que o aluno possa fazer nele hoje. Não é estado da Árvore.
export interface WaitingSkill {
  skillId: ULID;
  causes: WaitCause[]; // na ordem das dimensões
  since: ISODate | null; // hora da Explicação que espera a nota; null sem ela
  reason: string[];
}

// O que pedir à Jane para uma dimensão que falta (D-136). `sem_itens` não para o Ofício:
// não é `WaitCause` (D-119). A nota da Jane fica no aviso das Explicações, fora daqui.
export type ContentCause = 'sem_exercicios' | 'sem_problemas' | 'sem_itens';

export interface ContentNeed {
  skillId: ULID;
  waiting: boolean; // o Ofício está aguardando (fora do bloco 2)
  needs: {
    dimension: ProofKind;
    cause: ContentCause;
    lacking: number | null; // quantos de Fluência faltam; null nas outras causas
    reason: string; // o que falta, nas palavras do Gregor
  }[]; // na ordem das dimensões; nunca vazia
}

// Os métodos do plano de estudo (D-117): leitura e exercícios são o bloco 2, revisões são os
// blocos 1 e 3, cartões é o bloco 4.
export type StudyMethod = 'leitura' | 'exercicios' | 'revisoes' | 'cartoes';

// Uma escolha do plano: os minutos e o porquê.
export interface PlanChoice {
  minutes: number;
  reason: string[];
}

// Uma matéria do plano; `minutes` são os dela no bloco 2. 0 = fora hoje, com o motivo.
export interface PlanSubject extends PlanChoice {
  subjectId: ULID;
}

// O plano de estudo do dia (D-117, D-127): o recomendado, lido da sessão, ou o aplicado.
export interface StudyPlan {
  source: 'recomendado' | 'personalizado';
  minutes: number; // o total
  subjects: PlanSubject[]; // na ordem da divisão do bloco 2; as sem Ofício por último
  methods: Record<StudyMethod, PlanChoice>;
  reason: string[];
}

// O plano que o aluno monta na janela (D-117). Nada é recusado: o Gregor ajusta com motivo (D-118).
export interface CustomPlan {
  mode?: SessionMode; // de qual recomendado partir; padrão `completa`
  minutes?: number; // o total
  subjects?: { subjectId: ULID; minutes?: number }[];
  methods?: Partial<Record<StudyMethod, number>>;
}

// Um aviso do plano personalizado (D-138). `subjectId` é o da matéria escolhida de que ele fala,
// e a tela põe o nome (o Gregor não o recebe, D-123); `null` nos avisos gerais.
export interface PlanNotice {
  subjectId: ULID | null;
  text: string; // sem o nome da matéria
}

export interface DaySession {
  generatedAt: ISODate;
  mode: SessionMode;
  blocks: SessionBlock[]; // sempre 4, na ordem fixa
  waiting: WaitingSkill[]; // Ofícios fora do bloco 2 por estarem aguardando, na ordem da seção 4
  plan: StudyPlan; // o plano desta sessão: as escolhas, com os motivos
  notices: PlanNotice[]; // avisos curtos do plano personalizado; vazio na sessão do modo
  reason: string[]; // o resumo da sessão, ou "nada a estudar agora"
  params: Record<string, ParamValue>; // cópia dos params usados
}
```

`db` monta o `StateSnapshot`; `core` nunca consulta o banco. Todas as tentativas
vão no snapshot (milhares no primeiro semestre; é aceitável e mantém a função
pura).

**Inédito** é o item sem nenhuma tentativa. `card: null` não quer dizer inédito:
item visto só com a solução aberta também não tem cartão, porque só tentativa
válida agenda memória. O texto que o Márcio escreve não entra em tipo nenhum, só
o tamanho.

`awaitingGrade` tem o sentido do `ReviewOutcome.awaitingGrade` da gravação (Explicação sem
solução vista), mais a regra da nota: deixa de aguardar quando a nota da Jane, aprovada ou
reprovada, foi importada até `now` (`imports.ran_at`). `correct` continua `null` (D-100).

`openedAt` é a hora em que o servidor registrou a abertura da questão (`POST /api/openings`),
nunca a do aparelho (D-116, D-125). Vem só na tentativa enviada com a abertura; o snapshot não
põe o campo nas outras. Vale `openedAt <= at`. `ReviewHistoryEntry.openedAt` é o mesmo campo,
no histórico das provas.

**Dia da tentativa** (D-116, D-126). Toda regra que pensa em "dia" de uma tentativa usa
`countedAt(attempt, timezone)` (`calendar.ts`), pelo dia de calendário do fuso
(`attemptDays(timezone)`): é a abertura quando ela é do **dia anterior** ao do envio e veio até
`OPENING_TOLERANCE_MINUTES` (120, inclusive) antes dele; senão é o envio. Aberta às 23h50 e
enviada às 00h05, a tentativa é de ontem; aberta às 21h59 e enviada às 00h01, ou aberta às
23h59 e enviada dois dias depois, é do dia do envio. Abertura no mesmo dia não muda nada, e
nunca se puxa mais de um dia. Usam o dia da tentativa: ofensiva, XP por dia, provas (dias da
conceitual, mínimo por dia da Fluência), o FSRS (seção 3), a fase Aprender, a vez do rodízio,
o desconto do que já foi feito hoje e o "feito há N dias" da lista do bloco 2. Continuam pelo
envio (`at`): o filtro "até `now`" (D-095), a ordem das tentativas e a janela de erros recentes
(D-083).

**O dia em texto** (`dayKeyOf(timezone) -> (at) => 'AAAA-MM-DD'`, `calendar.ts`, exportado). É a
única conta do dia do usuário: `calendarDays` sai dela, e o `db` a usa no nome dos arquivos
de `imports/`, no dia do plano escolhido (`plano_do_dia`) e no hash do plano (D-099). O
formatador é criado uma vez por fuso.

As checagens que existem para **não repetir o que ele acabou de fazer** contam a tentativa
quando o dia contado **ou** o dia do envio é hoje (`touchesDay`): acerto de hoje
(`settledToday`), cota de cartões novos, teto de Fluência de hoje, Explicação de hoje e
"começou hoje" da divisão do bloco 2. Assim a resposta das 00h05 aberta às 23h50 conta ontem
para a ofensiva e também sai do plano refeito de hoje.

Limites aceitos (D-126): às 00h05 a ofensiva mostra o dia anterior mantido e
`activeToday: false`; a fase Aprender e a vez do rodízio do plano refeito depois da meia-noite
podem mudar, porque passam a ver a tentativa como de ontem. Um erro enviado às 00h05 (aberto
às 23h50) e refeito às 00h20 entra no FSRS com 1 dia decorrido, como já acontece com um erro
às 23h55 refeito às 00h20. No plano refeito às 00h10, o item das 00h05 sai da lista do bloco 2
mas não desconta os minutos, e aparece como "feito há 1 dia".

## 1. Domínio e confiança (`mastery/`)

Base: C-01, C-15, C-18.

```
mastery(skill, now) -> { dimensions: 0..5, applicable: 2..5, confidence: 0..1, missing: ProofKind[], reason: string[] }

dimensions = número de tipos de prova diferentes conquistados
applicable = 5 - dimensões que a Jane marcou "não se aplica" no Ofício (D-043)
confidence = (dimensions / applicable) * (1 - penalidadeDeErro)
penalidadeDeErro = min(ERROR_PENALTY_MAX, errosRecentes * ERROR_PENALTY_EACH)
errosRecentes    = exercícios válidos errados até `now`, há menos de ERROR_WINDOW_DAYS × 24 horas
```

- **Domínio é cobertura:** quantas das dimensões que se aplicam o Márcio já
  provou naquele Ofício. Cada dimensão só conta uma vez (`proofs` tem PK
  `(skill_id, kind)`). Só a Fluência procedimental, a Resolução de problemas e
  a Explicação podem ser marcadas "não se aplica"; Compreensão conceitual e
  Autonomia sempre se aplicam (D-043). Com as três marcadas, `applicable` é 2.
- Prova de dimensão marcada "não se aplica" não conta: se a Jane marcar uma já
  provada, `dimensions` baixa, mas a prova continua gravada e volta a contar se a
  marca sair (D-083).
- **Erro baixa a confiança, não o domínio.** O erro reduz `confidence` pela
  penalidade, que some quando a janela passa. Erro nunca diminui `dimensions`. O
  exercício errado entra no reforço (seção 5, bloco 3) e sai dele no acerto, para a fixação
  (D-130); a penalidade continua contando o erro pela janela, mesmo com o exercício em
  fixação ou já fixado: ela sai de `skill.errors`, que só serve à confiança.
- Tentativas com `viewed_solution = true` não são válidas e nunca entram em
  domínio nem em `errors` (C-05).
- A Explicação também não entra em `errors`: o app não a corrige (seção 9, D-100).
- Cartão "Errei" não entra em `errors`: esquecer cartão é o fluxo normal do
  FSRS, tratado pela revisão e pelo "Precisa revisar" (D-038).
- `ERROR_WINDOW_DAYS = 14`, `ERROR_PENALTY_EACH = 0.10`, `ERROR_PENALTY_MAX =
  0.30` (todas hipótese, D-038). Exemplo: Ofício com 3 dimensões tem confiança
  0,60; com 1 erro recente, 0,54; com 2, 0,48; com 3 ou mais, 0,42 (teto).
  Passada a janela, volta a 0,60.

**Estados do Ofício** (para a Árvore e para o Painel):

| Estado | Regra |
|---|---|
| Bloqueado | algum pré-requisito ainda não tem as provas que liberam (seção 2) |
| Disponível | pré-requisitos cumpridos, 0 dimensões |
| Em prática | 1 dimensão, ou 2 ou mais sem a Compreensão conceitual |
| Liberado | 2 ou mais dimensões diferentes, uma delas a Compreensão conceitual, e ainda falta alguma que se aplica. Abre os Ofícios que dependem dele |
| Dominado | todas as dimensões que se aplicam (as 5, salvo "não se aplica") |

`skillStatus(skill, all) -> { status, reason }` devolve o estado, com o motivo.
Quando duas linhas servem, vale a primeira: um Ofício já provado que ganha um
pré-requisito novo aparece Bloqueado, com as provas guardadas, até ele ser
cumprido (D-084). Com só 2 dimensões que se aplicam, provar as duas é Dominado
direto, sem passar por Liberado.

E um marcador à parte, que vale para qualquer estado com prova: **Precisa
revisar** (seção 3). Ele não muda o estado nem apaga dimensões.

**Domínio geral e por matéria** (D-148): `masterySummary(state) -> { overall, subjects }`
conta os Ofícios em cada estado e soma as dimensões provadas e as que se aplicam; o domínio é
⌊100 × provadas ÷ que se aplicam⌋ das somas (o do Ofício, D-041, com os Ofícios juntos),
`null` sem Ofício. A matéria arquivada aparece marcada e fica fora do geral.

Por que não usar FSRS para o domínio: FSRS mede memória de **itens**; domínio é
sobre o **Ofício**. Os dois se cruzam na revisão (seção 3), não na cobertura.

## 2. Desbloqueio (`graph/`)

Base: C-14.

```
isUnlocked(skill, all) = skill.prereqIds.every(id =>   // prereq = o Ofício de `all` com esse id
  mastery(prereq).dimensions >= UNLOCK_MIN_DIMENSIONS
  && prereq tem a prova Compreensão conceitual)
```

- `UNLOCK_MIN_DIMENSIONS = 2` (hipótese). Duas dimensões **diferentes** já
  provam que não foi um acerto isolado; essa é a defesa contra o início a frio.
- Uma das duas tem de ser a Compreensão conceitual (D-043). Sem isso, a
  Autonomia, que é fácil, mais outra dimensão fácil abririam os dependentes sem
  que o conceito tenha sido provado.
- O desbloqueio olha as **provas** do pré-requisito, não o estado dele. O bloqueio
  não desce em cascata: se A foi provado e depois ficou Bloqueado, quem depende
  de A continua aberto (D-084).
- `all` são os Ofícios de todas as matérias. Pré-requisito fora dessa lista é erro
  de quem chamou, e a função falha dizendo qual é.
- O grafo precisa ser acíclico. A importação recusa ciclo com `findCycles`, de
  `graph/validate.ts`, que devolve os grupos de Ofícios presos em ciclo; o resto do
  `core` assume DAG.
- `unlocksCount(skill, all)` = quantos Ofícios dependem diretamente dele. Entra na
  ordenação do bloco de matéria nova (seção 5).

## 3. Memória e revisão (`memory/`)

Base: C-02, C-03, C-17.

**Um agendador só: FSRS** (D-023), para todos os itens (questões e cartões).
Não existe v0 com intervalos fixos. O adaptador `fsrs-adapter.ts` expõe:

```ts
schedule(card: MemoryCard | null, grade: Grade, now: ISODate, timezone: string, sentAt?: ISODate) -> MemoryCard
retrievability(card: MemoryCard, now: ISODate, timezone: string) -> 0..1
```

- `schedule` com `null` é a primeira revisão: é assim que o cartão nasce. A data
  da próxima revisão fica só em `card.dueAt`. Revisão com data anterior à última
  falha.
- O `timezone` define o dia (D-090). O `ts-fsrs` conta os dias em UTC, que vira às
  21h de São Paulo; o adaptador entrega a ele o dia de calendário do usuário e soma
  o intervalo devolvido ao `now` de verdade.
- `now` é o instante que vale para o dia da tentativa (`countedAt`, "Entrada e saída";
  D-126): dele saem o dia, o `lastReviewAt` e o intervalo de um dia ou mais, e a revisão
  seguinte conta os dias a partir do dia da abertura. O intervalo menor que um dia (o passo
  curto de 10 minutos) conta do envio, `sentAt` (padrão: `now`), para o item nunca vencer
  antes de ter sido respondido. Quem recalcula do histórico agenda as tentativas na ordem de
  `countedAt` (empate pelo envio e pelo ID), para uma revisão nunca ficar antes da última.
- Nunca armazenar recuperabilidade; calcular do tempo decorrido, em dias de calendário
  do usuário: o marcador não muda no meio do dia (D-108).
- `memory_states` é cache de `review_logs` e pode ser reconstruído
  (`pnpm memory:rebuild`). Trocar a versão do algoritmo muda só este arquivo e
  `params.ts`.
- Meta de retenção: `RETENTION_TARGET = 0.9` (parâmetro do Márcio; hipótese
  quanto ao valor).
- Nota de um item: cartão usa a nota dada (Errei=1, Difícil=2, Bom=3, Fácil=4);
  questão usa 1 se errou e 3 se acertou (`QUESTION_GRADE_WRONG` e
  `QUESTION_GRADE_CORRECT`, hipótese). Quem dá a nota é
  `gradeOf(attempt) -> Grade | null`, que também aplica o teto do cartão (seção 7);
  o `review_logs` guarda a nota como foi dada. `null` é "não agenda revisão":
  solução vista, cartão sem nota (D-090) ou Explicação (seção 9, D-100).

**Revisão de Ofício, inclusive dominado.** A revisão do Ofício vem dos
itens dele:

```
recuperabilidadeDoOficio        = média de retrievability(itens do Ofício com cartão)
needsReview(skill, memory, now, timezone) = recuperabilidadeDoOficio < RETENTION_TARGET
```

- Item sem cartão (`card: null`) fica fora da média. Sem nenhum item com cartão, ou
  em Ofício sem prova que se aplique (D-083), `needsReview` é `false` (D-090); os itens vencidos dele
  seguem indo para a revisão pela data.
- **Vencido** é por **dia de calendário** no `timezone`: o dia de `dueAt` é hoje ou já
  passou, seja qual for a hora. O atraso conta em dias (0 = vence hoje; D-092).
- **Acerto de hoje sai da fila.** O FSRS marca a volta do primeiro acerto para 10 minutos
  depois; o item cuja última tentativa válida de hoje foi acerto só volta amanhã, se ainda
  vencer. Cartão com nota final Errei não é acerto. É de hoje a tentativa contada hoje ou
  enviada hoje (D-126).
- O bloco 1 da sessão (mini exercícios) revisa itens que não são cartão; o bloco
  4 revisa cartões. Os dois usam o mesmo FSRS.
- **Cartão novo** (D-111, D-120): cartão sem revisão agendada (`card: null`) nunca vence, então
  a sessão o traz pelo limite de cartões novos do bloco 4 (seção 5). Na primeira resposta com
  nota, `schedule(null, …)` cria o cartão, e daí em diante ele vence pela regra de sempre. Nada
  muda no FSRS nem na nota.
- **Armadilha** (D-124, D-130): o FSRS agenda cada tentativa nela, como cartão, e o snapshot
  traz o cartão em `traps[].card`, fora de `memory`. Ela não entra nos vencidos, no "Precisa
  revisar" nem nos cartões novos: só aparece como teste de fixação do exercício de origem, na
  data do cartão dela (seção 5, "Fixação"). Fora da fixação o cartão dela só espera o próximo
  ciclo.
- Passar da data só liga o marcador "Precisa revisar". As dimensões
  conquistadas ficam (princípio 7).

## 4. Ordenação simples com motivo (`planner/order.ts`)

No MVP não há fórmula de prioridade com pesos. Cada bloco da sessão ordena seus
candidatos por uma lista curta de critérios, nesta ordem, com desempate
determinístico por `id` lexicográfico. O `breakdown` guarda o valor de cada
critério usado.

Para o bloco 2 (matéria nova), os critérios são:

1. Ofício **em andamento** antes de Ofício novo (já tem ao menos uma prova que se
   aplica e ainda não é Dominado).
2. Maior `subject.weight`.
3. Maior `unlocksCount`.
4. Menor `depth` na Árvore (mais perto da raiz).

`newMaterialCandidates(state)` escolhe quem concorre: tira Bloqueado, Dominado e Ofício de
matéria arquivada. A sessão tira depois os **aguardando** (seção 5, D-119), e o próximo da
ordem entra no lugar. `orderNewMaterial(candidates, state)` só ordena; ordena também a lista
dos aguardando. O motivo separa "Ofício em
andamento" (tem prova), "Ofício já começado, ainda sem prova" e "Ofício novo, sem nenhuma
tentativa"; os dois últimos ficam juntos na ordem. A ordem não escolhe uma matéria só: o
tempo do bloco 2 é dividido pelo peso das matérias (seção 5, D-123), e na fatia de cada uma
entra o primeiro Ofício dela nesta ordem (o peso é o mesmo: valem em andamento, `unlocksCount`
e `depth`). A ordem geral decide os Ofícios inteiros que entram no tempo que sobra.

Os outros blocos (D-092):

- **Revisão (bloco 1):** pré-requisitos diretos dos Ofícios do bloco 2 (o aguardando não
  conta, porque não está no bloco); depois, o maior atraso. Dentro do Ofício, os itens mais atrasados primeiro.
- **Reforço (bloco 3):** primeiro os exercícios **no reforço** (`fixationStates`, D-130) de
  todos os Ofícios, do último erro para o mais antigo dentro de cada um; só depois os vencidos
  (D-107). Está no reforço o exercício com erro válido ainda não acertado, enquanto o último
  erro tem menos de `ERROR_WINDOW_DAYS`, e o que errou o teste de fixação ("N exercícios
  erraram o teste de fixação"). Abre o bloco o Ofício com exercício no reforço ou "Precisa
  revisar"; em cada parte, mais exercícios no reforço antes (`errosRecentes`) e depois o
  maior atraso; o mesmo Ofício pode aparecer nas duas. Item inédito nunca entra: gastaria a
  rodada de problemas.
- **Cartões (bloco 4):** primeiro os **testes de fixação** que vencem hoje (seção 5,
  "Fixação"), pelo maior atraso; depois os vencidos, pelo maior atraso; depois os **cartões novos**
  (`planner/new-cards.ts`, D-120). Ordem dos Ofícios dos novos: (1) os do bloco 2 de hoje, na
  ordem do bloco; (2) os aguardando, na ordem de `DaySession.waiting`; (3) os outros já
  tentados (inclusive Dominado), pela primeira tentativa, da mais antiga para a mais nova, com
  desempate por `id`. Dentro do Ofício, o cartão nunca tentado vem antes do já visto (só com a
  solução ou sem nota); entre os vistos, o visto há mais tempo; empate por `itemId`. O mesmo
  Ofício pode aparecer como vencido e como novo, em itens separados da sessão.

**Matéria arquivada** (`SubjectState.archived`): nada dela é agendado, em bloco nenhum. Os
Ofícios dela continuam no snapshot, porque valem como pré-requisito de outros.

A fórmula ponderada de prioridade (urgência, prazo de prova, lacuna, zona de
dificuldade) fica para depois do MVP (seção 12).

## 5. Sessão do dia (`planner/session.ts`)

```
planSession(state, plan: SessionMode | CustomPlan, rng?) -> DaySession   // com o plano em DaySession.plan
```

A sessão tem **sempre 4 blocos, nesta ordem** (D-024):

| # | Bloco | Faixa de duração | O que entra |
|---|---|---|---|
| 1 | Revisão pré-matéria com mini exercícios | 10 a 15 min (mais com a fila de revisões, D-150) | Itens que não são cartão, com revisão vencida, agrupados por Ofício. Antes, os de pré-requisitos do Ofício do bloco 2 |
| 2 | Estudo da matéria nova | 40 a 50 min | Um Ofício de cada matéria do dia, na fatia dela pelo peso, sem os aguardando; no que sobra, Ofícios inteiros pela ordem da seção 4 |
| 3 | Reforço em pontos fracos | 20 a 30 min | Exercícios no reforço (erro ainda não acertado ou teste de fixação errado) e, depois, os vencidos dos "Precisa revisar" que não couberam no bloco 1 |
| 4 | Revisão com cartões | 15 a 20 min | Testes de fixação que vencem hoje, cartões com revisão vencida e, depois, até `NEW_CARDS_PER_DAY` cartões novos por dia |

Total de 85 a 115 minutos.

Duração exata de cada bloco (hipótese, D-038). O número é um **teto**: o bloco
enche até ele e termina antes se faltar o que estudar.

| Bloco | Completa (limite superior da faixa) | Curta (metade, arredondada para cima) |
|---|---|---|
| 1 Revisão pré-matéria | 15 | 8 |
| 2 Matéria nova | 50 | 25 |
| 3 Reforço | 30 | 15 |
| 4 Cartões | 20 | 10 |
| Total | 115 | 58 |

- Os dois conjuntos ficam em `params.ts` (`BLOCK_MINUTES_FULL` e
  `BLOCK_MINUTES_SHORT`), com os valores da tabela escritos à mão, não
  calculados.
- **Bloco vazio é pulado**, com `skipped = true` e o motivo escrito (por exemplo
  "nada com revisão vencida hoje"). O tempo não é redistribuído para os outros
  blocos, com duas exceções: o plano personalizado e a fila de revisões, abaixo. No plano
  personalizado, as revisões são um método só: os minutos vão primeiro ao bloco 1 e o que ele
  não usa vai ao bloco 3 (D-128, D-129).
- **Fila de revisões** (D-150, ATL-239), só no recomendado: quando sobram exercícios vencidos
  que nem o bloco 1 nem o reforço trazem, o bloco 1 ganha **primeiro** os minutos que os
  blocos 3 e 4 não usaram e, **se ainda faltar**, até `REVIEW_FROM_NEW_MAX` minutos do bloco 2
  (6 na Completa, 3 na Curta, hipótese): antes os que o bloco 2 não usou, depois os da matéria
  nova, sem descer o teto do bloco 2 abaixo de `SUBJECT_MIN_MINUTES` por matéria que entrou
  hoje. Se, com o teto menor, o bloco 2 ficaria com outras matérias (o rodízio troca quem é
  fixa ou de quem é a vez), a fila fica só com a sobra dos blocos 3 e 4. Os blocos 3 e 4 ficam com o que já usavam, e a sessão não passa do total do
  modo. Com a fila, o bloco 1 passa da faixa da tabela (até 44 min na Completa e 26 na Curta,
  na simulação). O motivo do bloco 1 diz quantos vencidos não cabiam e de onde vieram os
  minutos; o bloco 2 diz quantos minutos cedeu; o bloco 3 ou 4 que ficou com 0 min e tinha o
  que fazer diz para onde foi o tempo (o que não tinha nada mantém esse motivo). Na simulação de 8 semanas com 85% de acerto fixo, em 5 sementes, a sobra de
  vencidos cresce bem mais devagar (12,4 por dia nas 3 últimas semanas, contra 20,8 sem a
  regra, na Completa) e as provas caem 8% na média (2% na Curta); o modelo não mede o ganho na
  memória (`planos/ATL-239-fila-de-revisoes.md`).
- **Minutos inteiros** (D-093): o corte usa o custo exato; o que aparece é o acumulado do
  bloco arredondado para cima, menos o já contado. A soma dos Ofícios é a do bloco e nunca
  passa do teto.
- O bloco 2 é calculado primeiro, porque a revisão começa pelos pré-requisitos dele. O
  reforço não repete item do bloco 1. Bloco com item de fora diz quantos ficaram.
- Itens de revisão custam `MIN_PER_MINI` minutos (hipótese, 2) e cartões
  `MIN_PER_CARD` (hipótese, 1,5). Entram até preencher o tempo do bloco.
- **Divisão pelo peso** (`planner/split.ts`, D-112, D-123): concorrem as matérias ativas com
  algum Ofício candidato (desbloqueado e não Dominado), aguardando ou não. `splitByWeight(subjects,
  minutes, studyDays, { rotation? })` decide quem entra e a fatia de cada uma, e `fillSlices(slices,
  ordered)` põe os Ofícios dentro das fatias. O plano personalizado usa as duas (D-128).
- **Vagas e piso:** cabem `floor(teto ÷ SUBJECT_MIN_MINUTES)` matérias (5 na Completa, 2 na
  Curta). Se todas as que têm Ofício para hoje cabem, todas entram. A fatia é teto × peso ÷ soma
  dos pesos de quem entra, em minutos inteiros pelo acumulado arredondado para cima, na ordem
  peso maior e depois `id`. Quem fica abaixo de `SUBJECT_MIN_MINUTES` é preso nele e o resto é
  redividido pelo peso, de novo, até ninguém ficar abaixo; a soma é o teto. Exemplos: 60/40 dá
  30 e 20 na Completa e 15 e 10 na Curta; 70/20/10 na Completa dá 30, 10 e 10; 30/30/20/10/10
  dá 10 a cada uma. Todas com peso 0: partes iguais.
- **Rodízio**, só quando há mais matérias com Ofício para hoje que vagas: fixas são as de parte
  pelo peso de ao menos o mínimo, contadas todas as matérias que concorrem (no máximo vagas −
  1); as outras se revezam nas vagas livres, na ordem peso, `id`. A vez começa em (dias de
  estudo antes de hoje × vagas livres) mod tamanho do rodízio. Dia de estudo é dia de
  calendário do fuso com alguma tentativa: dia sem estudo não gasta a vez, e a vez não muda
  enquanto as mesmas matérias concorrem; quem começou hoje continua (D-099). O rodízio conta as
  matérias aguardando, e quando a vez cai numa sem Ofício para hoje, passa para a próxima.
  **Começou hoje** a matéria com Ofício para hoje que tem hoje uma resposta de exercício num
  Ofício candidato dela, já feito antes ou não. No plano refeito ela entra primeiro, antes das
  fixas, e as fixas ficam com as vagas restantes; a fixa que fica de fora por isso ganha "fica de
  fora hoje: as vagas do bloco são das matérias já começadas hoje; volta no próximo dia de
  estudo". Exemplo: Curta 60/15/15/10; de manhã a de 60 aguarda e as duas de 15 entram pelo
  rodízio e são começadas; à tarde a de 60 volta a ter Ofício e fica de fora hoje, e as de 15
  continuam com 13 e 12. As que entram passam pela divisão com piso: na Curta com 50/30/20, a de
  50 é fixa e fica com 15, e a da vez com 10. A que entra com 0 min (teto 0, ou mais matérias que
  minutos no plano personalizado) fica de fora hoje, com "fica de fora hoje: não sobrou tempo no
  bloco para ela".
- **Limite do rodízio:** com as mesmas matérias, uma matéria com Ofício para hoje fica fora no
  máximo `ceil(tamanho do rodízio ÷ vagas livres) − 1` dias de estudo seguidos. Com 2 matérias
  nunca fica fora; com 4 na Curta (40/30/20/10), no máximo 2.
- **Peso 0** (o padrão da importação): com alguma matéria de peso, a de peso 0 não é fixa nem
  disputa o rodízio. Entra no piso só numa vaga que sobrou depois de todas as de peso; sem vaga,
  só pela sobra, com Ofício inteiro.
- **Ofícios na fatia:** o primeiro Ofício de cada matéria, na ordem da seção 4, recebe
  `min(fatia, estimatedMinutes)` e pode ser **estudo parcial** (D-038, D-123), com o motivo
  "estudo parcial: 20 de 30 min"; na sessão seguinte ele volta, porque a ordem é
  determinística. Quem precisa de menos cede a sobra às outras matérias do dia, pelo peso, até o
  que cada uma precisa, pela mesma conta inteira. O que ainda sobra vai a Ofícios **inteiros**
  que caibam, na ordem da seção 4, de qualquer matéria (também a que ficou de fora hoje): um
  segundo Ofício nunca é parcial. O bloco lista os primeiros de cada matéria e depois os da
  sobra, cada grupo na ordem da seção 4.
- **Matéria sem Ofício para hoje** (todos os candidatos aguardando): sai da conta, e a fatia
  dela vai para as outras do bloco 2 (D-118). O tempo não vai para outro bloco.
- **Motivo:** o primeiro Ofício de cada matéria ganha "30 min pelo peso 60 da matéria", "10 min,
  a fatia mínima (pelo peso seriam 7)", "vez da matéria no rodízio", "+5 min que sobraram de
  outra matéria" ou "o Ofício precisa de 25 min; os outros 5 foram para o resto do bloco"; os
  da sobra, "entra no tempo que sobrou no bloco". O `breakdown` ganha `fatia` e `rodizio`
  (1 = entrou pela vez). O Gregor não recebe o nome da matéria, então o motivo do bloco diz quem
  ficou de fora pelo primeiro Ofício dela: `matéria de "Camada de enlace": fica de fora hoje, no
  rodízio: pelo peso seriam 3 min, abaixo de 10; volta no próximo dia de estudo`, ou `matéria de
  "Sub-redes" (1 aguardando): nenhum Ofício para hoje; o tempo foi para as outras matérias`. A
  linha só aparece se a matéria não entrou nem pela sobra e o bloco não foi pulado.
- **Sem rodízio** (`rotation: false`, para o plano personalizado): todas as matérias passadas
  com Ofício para hoje entram, com piso `min(SUBJECT_MIN_MINUTES, floor(minutos ÷ matérias))`.
  Com `chosen: true`, o `weight` de cada matéria são os minutos que o aluno escolheu: a fatia é a
  parte por eles, **sem piso** (a escolha é dele, D-118), com o motivo "25 min escolhidos" ou "20
  min, na proporção dos 40 min escolhidos".
- **Fase Aprender** (D-052, D-094, D-122): Ofício do bloco 2 **sem nenhuma tentativa antes de
  hoje** (nem errada, nem de cartão, nem com solução vista; dia de calendário do fuso) e com
  texto de estudo (`hasStudy`) começa pela leitura. No dia da primeira tentativa a fase continua
  contada, com o motivo "contados no dia da primeira resposta": assim o plano refeito (D-099) não
  dá à lista os minutos da leitura já feita, e leitura, lista e o já feito hoje nunca passam dos
  minutos do Ofício. No dia seguinte, quem já tentou não vê a leitura de novo. Ela dura `LEARN_MINUTES` (10), no máximo `LEARN_MAX_SHARE` (metade) do tempo do
  Ofício na sessão, arredondado para baixo; os dois são hipótese (inferência, sem C-xx). Sai em
  `learnMinutes`, **de dentro** de `minutes`: o bloco não cresce. Sem texto, ou com tempo
  curto demais, não há fase, e o `reason` diz por quê.
- Ler não grava tentativa (D-056): a fase não dá XP, não conta para a ofensiva e não sobe
  domínio. Quem só leu vê a fase de novo na sessão seguinte. No futuro, o nivelamento
  (ATL-125) fará quem marcar "já sei" pular a fase.
- **Cartões novos** (`planner/new-cards.ts`, D-111, D-120): cartão de matéria ativa com
  `card: null` e sem tentativa hoje, de Ofício **já tentado** (a leitura da fase Aprender foi
  feita ou pulada, pela mesma regra de `triedSkillIds`). O limite de hoje é
  `max(0, NEW_CARDS_PER_DAY − newCardsTriedToday)`: `newCardsTriedToday(state)` conta os
  cartões com tentativa hoje (dia de calendário do fuso, até `now`) e sem tentativa com nota
  antes de hoje; cartão visto só com a solução ou sem nota também gasta, e volta como novo
  amanhã. Assim o plano refeito no mesmo dia (D-099) mostra só o que falta do limite.
- Os novos entram **depois dos vencidos**, na mesma conta do bloco 4 (`MIN_PER_CARD`): o
  corte pelo teto tira os novos primeiro, e o que não coube não vira crédito para amanhã. Cada
  Ofício ganha um item com `reason` "N cartões novos" e a origem ("do Ofício da matéria nova
  de hoje", "de Ofício aguardando", "de Ofício já estudado"); o `breakdown` traz
  `cartoesNovos` e `origem` (1, 2 ou 3), e a tela distingue os novos por ele.
- Bloco 4 sem vencido nem novo é pulado com "nenhum cartão vencido nem novo hoje"; no usuário
  novo, com "nenhum cartão vencido; cartões novos aparecem depois da primeira resposta".
- **Fixação** (`planner/fixation.ts`, D-113, D-130): o exercício (X) acertado no reforço vai
  para a fixação e prova que fixou por testes no bloco 4, um por dia, nas datas do FSRS do item
  de teste. Não há prazo nem intervalo fixo (D-023). `fixationStates(state)` repassa as
  tentativas até `now`, em ordem, uma vez por sessão:
  - nada → **reforço**: erro válido em X. Reforço → **fixação**: acerto válido em X (entrada no
    dia contado do acerto, D-126). Reforço → nada quando o último erro tem `ERROR_WINDOW_DAYS`
    ou mais: o erro nunca corrigido sai, como antes.
  - Fixação → reforço: erro válido em X ou erro no teste contado. Fixação → nada com
    `FIXATION_HITS` (3) acertos seguidos; o motivo do bloco 4 diz "N exercícios fixados hoje"
    no dia do último.
  - **Itens de teste de X:** as armadilhas dele (as arquivadas contam para o histórico)
    enquanto alguma está ativa; sem armadilha ativa, os exercícios ativos do mesmo Ofício e
    `dimension` tentados antes da entrada, que não sejam outro X em reforço ou fixação, e o
    próprio X. A tentativa num item comum a dois X conta para o que entrou em fixação primeiro,
    empate por `itemId`. Os testes passados são recontados pelo conjunto de hoje.
  - **Teste contado:** a 1ª tentativa válida do dia num item de teste que não toca o dia
    contado nem o dia do envio da entrada e do último teste contado (`touchesDay`, D-126): o
    acerto aberto às 23h50 e enviado às 00h05 segura os dois dias. Acerto é o exercício certo,
    ou a armadilha certa na 1ª tentativa sem a nota Errei; o acerto na 2ª ou 3ª tentativa é
    erro do teste (o FSRS dela recebe Difícil). Solução vista, Explicação e cartão sem nota não
    contam nem gastam o dia.
  - **Vencimento:** o 1º teste no dia seguinte à entrada (o maior dos dois dias dela), com ou
    sem cartão no item (o mesmo amanhã do acerto de hoje, D-092, e do cartão novo, D-120);
    depois, o dia do `dueAt` do cartão do item do último teste, já com esse teste, nunca o
    mesmo dia nem o do envio dele. Atrasado continua vencido. Se o item do último teste deixou
    de servir (arquivado, virou outro X, armadilha nova importada), vale o cartão do item novo,
    ou o dia seguinte ao último teste sem cartão.
  - **Item mostrado:** o do último teste, enquanto serve; senão a armadilha ativa nunca
    tentada, depois a tentada que o FSRS pede antes (a sem cartão primeiro); sem armadilha, o
    substituto que o FSRS pede antes (o sem cartão primeiro) e, sem substituto, o próprio X.
    Empate por `itemId`. Um item só por ciclo, e nunca o tentado hoje: sem outro, o teste fica
    para amanhã.
  - **No bloco 4:** antes dos vencidos e dos novos, um item da sessão por Ofício, Ofícios pelo
    maior atraso do teste e `id`; `reason` "N testes de fixação para hoje" (ou "há até N dias")
    e o tipo ("com armadilha", "com outro exercício do mesmo Ofício e dimensão, sem armadilha",
    "com o próprio exercício, sem armadilha nem outro exercício"); `breakdown` `{ fixacao,
    diasDeAtraso }`. O corte pelo teto tira os novos, depois os vencidos, e a fixação por
    último. O teste de Fluência num Ofício que ainda não a provou respeita o teto do dia e
    espera amanhã com o motivo dele. Só as matérias da sessão (plano personalizado, D-128);
    plano com 0 min de cartões deixa o teste esperando, sem prazo.
  - **Fora dos blocos 1 a 3 e da lista do bloco 2:** X em fixação e o item do teste dele (salvo
    na rodada de problemas, que é fixa, e na prova que ainda falta, D-144: ver a lista de
    exercícios). O domínio continua contando o erro recente de X.
  - A armadilha nunca gasta o limite de cartões novos (`newCardsTriedToday` a ignora). XP: a
    armadilha dá o de cartão (seção 7) e nunca prova; o substituto e o próprio X são exercício
    comum.
  - **Custos aceitos:** o substituto e o próprio X custam `MIN_PER_CARD` no bloco 4, e o bloco
    pode trazer um exercício (a tela busca o tipo pelo ID); com bloco de cartões pequeno, a
    fixação pode deixar vencidos de fora; o item já bem sabido espaça muito (a armadilha nova respondida
    sempre com Fácil fixa por volta do dia 76 depois da entrada; o substituto acertado 20 dias
    antes, por volta do dia 160).
- **Ofício aguardando** (`planner/waiting.ts`, D-119, D-121): uma dimensão que falta está
  **parada** em três casos. A Fluência procedimental, quando o Ofício tem menos de
  `FLUENCY_MIN_DISTINCT_ITEMS` (6) itens de fluência ativos, porque a prova pede 6 diferentes
  (seção 9): "Fluência procedimental: sem exercícios diferentes para a prova", seguido de
  "faltam N exercícios de Fluência: peça à Jane". Os ativos são os de `state.memory`, que
  `activeFluencyItems(skill, state)` devolve. A Resolução de problemas, quando `problemRound`
  não fecha uma rodada ("Resolução de problemas: sem problemas novos", seguido do motivo da
  rodada, como "faltam problemas inéditos: 1 de transferência", para a Jane saber o que
  gerar); "sem nenhum problema" e "esgotados" dão a mesma causa. A Explicação, quando a
  tentativa de Explicação mais recente do Ofício sem solução vista tem `awaitingGrade`
  ("Explicação: esperando a nota da Jane"); todas as tentativas do snapshot valem, sem filtrar
  por `now`. A Compreensão conceitual e a Autonomia nunca param: dá para praticar repetindo
  itens. `stalledDimensions(skill, state)` devolve as paradas, com a causa, o motivo e, na
  Fluência, quantos itens faltam (`lacking`; `null` nas outras).
- O Ofício fica **aguardando** quando **todas** as dimensões que faltam estão paradas. Sai do
  bloco 2 e vai para `DaySession.waiting`, com as causas na ordem das dimensões
  (`sem_exercicios`, `sem_problemas`, `nota_da_jane`), a hora da Explicação pendente em
  `since` (`null` sem ela) e o motivo. Se sobra uma dimensão que dá para fazer, ele fica no
  bloco 2 e o `reason` dele ganha a linha da dimensão parada.
  Como a Compreensão conceitual e a Autonomia sempre se aplicam e nunca param, o aguardando já
  abriu os dependentes (seção 2).
- **Aguardando não é estado da Árvore**: é marca da sessão, como "precisa revisar". A
  revisão e o reforço do Ofício seguem normais. Quando a nota chega (aprovada ou reprovada) ou
  entram problemas inéditos ou exercícios de Fluência, o snapshot muda, o plano do dia é refeito (D-099) e o Ofício
  volta à ordem como antes.
- O bloco 2 com Ofícios aguardando diz quantos ficaram de fora.
- **O que pedir à Jane** (`planner/content-needs.ts`, D-136): `contentNeeds(state) ->
  ContentNeed[]` dá um pedido por candidato ao bloco 2 com algo a pedir, **aguardando ou não**:
  o aviso sai assim que uma dimensão que falta para por falta de conteúdo, sem esperar o Ofício
  aguardar. Cada pedido lista as necessidades na ordem das dimensões: `sem_exercicios` (Fluência
  com menos de 6 ativos, com `lacking` e "faltam 4 exercícios diferentes de Fluência
  procedimental"), `sem_problemas` (o motivo da rodada, como "faltam problemas inéditos: 1 de
  transferência") e `sem_itens`: dimensão que falta com 0 itens ativos dela ("sem exercícios de
  Compreensão conceitual", "sem exercícios de Explicação"; na Autonomia, 0 exercícios fora da
  Explicação, e cartão não conta: "sem exercícios para a Autonomia (fora da Explicação)"). A
  causa específica vence `sem_itens`, sem repetir a dimensão; a Explicação que espera a nota da
  Jane não entra (vai no aviso das Explicações, no `db`); dimensão marcada "não se aplica" não
  falta. `waiting` marca o Ofício aguardando. Ordem: os aguardando na ordem de
  `DaySession.waiting`, depois os outros na ordem do bloco 2 (seção 4); não olha o plano
  escolhido. `sem_itens` **não para o Ofício**: não entra em `stalledDimensions`, em
  `checkWaiting` nem em `WaitCause`, e a sessão não muda (D-119).
- **Limite conhecido:** fora a Fluência, dimensão sem nenhum item cadastrado (a Compreensão
  conceitual, a Autonomia ou a Explicação) não para o Ofício, que continua no bloco 2; o aviso
  dela vem de `contentNeeds` (D-136). A Fluência para com 0 a 5 itens ativos (D-121). Item de Fluência arquivado ainda conta
  para a prova, que olha o histórico, mas não conta para o bloco 2, que olha só os ativos:
  com 6 ativos, um arquivado pode deixar o Ofício aguardando até a Jane mandar outro.
- **Lista de exercícios do bloco 2** (`planner/study-list.ts`, D-115, D-122):
  `studyList(skill, state, minutes, rng?) -> { exercises, reason }` monta, para cada Ofício
  do bloco 2, a lista em `SessionItem.exercises` (e os mesmos IDs, na mesma ordem, em
  `itemIds`). `minutes` são os de exercício, já sem a fase Aprender: a sessão passa
  `minutes − learnMinutes`, e quem chamar com outra fatia decide a leitura. Cada exercício
  traz a prova que busca (`goal`), os minutos, o `roundId` em problema e o `reason`; as linhas
  gerais vão para o `reason` do Ofício.
- **O que falta provar vem primeiro**, nas dimensões que faltam e não estão paradas, na ordem
  canônica: Compreensão conceitual, Fluência procedimental, Resolução de problemas,
  Autonomia, Explicação. Exceção: com a Compreensão conceitual já provada, a Explicação vem
  primeiro, para a nota da Jane chegar enquanto o aluno pratica o resto, se depois dela ainda
  cabem `min(FLUENCY_MIN_PER_DAY, teto de Fluência que sobra hoje, itens de Fluência)`
  exercícios de Fluência (ou a Fluência não está na lista); o `reason` diz "Explicação
  primeiro".
- Dentro da dimensão, o item **nunca feito** antes do já feito; entre os feitos, o de
  tentativa mais antiga; empate pelo ID. Item acertado hoje não entra (D-092,
  `settledToday`), e cada item entra uma vez só.
  - Compreensão conceitual: os itens conceituais. O Gregor não sabe a evidência do item
    (`MemoryItem` não traz `evidence`), então a lista não escolhe a evidência que falta.
  - Fluência: os itens ativos (`activeFluencyItems`), até `FLUENCY_WINDOW −
    FLUENCY_MIN_PER_DAY` (6) por dia, menos os exercícios válidos de Fluência já feitos hoje:
    é o que um dia pode pôr na janela de 10 junto com os 4 de outro. A ordem pelo nunca feito
    e pela tentativa mais antiga não repete item enquanto há outro.
  - Resolução de problemas: os itens de `problemRound(skill, state)`, sem `rng`, na ordem que
    ele devolve, com o `roundId` da rodada aberta (`null` se é nova). A sessão só lista: não
    gera `roundId` nem reserva problema; a tela confirma a rodada em `/api/round` (D-102).
    Rodada cortada pelos minutos fica pela metade e é completada no dia seguinte com o mesmo
    `roundId` (D-100); o motivo diz "entram 2 de 5 problemas da rodada".
  - Autonomia: qualquer acerto válido em exercício a conquista, e a Explicação nunca (D-100).
    Se a lista já tem outro exercício, o motivo diz que um acerto nela conquista a Autonomia;
    senão entra um item para ela, o geral antes, depois outro exercício (nunca problema
    inédito).
  - Explicação: `EXPLANATIONS_PER_DAY` (1) por dia; nenhuma se já houve uma hoje.
- **Guardado para a fixação volta quando a prova falta** (D-144): X em fixação e o item do teste
  dele entram na Compreensão conceitual, na Fluência e, sem outro exercício, na Autonomia que
  faltam, **depois dos livres** e dentro do mesmo teto e dos mesmos minutos; entre eles, os X com
  armadilha ativa antes. O `reason` diz "guardado para a fixação: volta porque esta prova ainda
  falta". Sem isso, um Ofício com poucos exercícios ficava semanas sem nada para a prova, sem
  aguardar nem avisar a Jane. Com armadilha, fazer X aqui não é teste: o acerto não muda a data e o
  erro o devolve ao reforço. **Custo aceito:** sem armadilha, o acerto aqui é o teste contado do
  dia, antes da data do FSRS, e a fixação pode acabar mais cedo; a revisão de X segue no FSRS.
  Provada a dimensão, ele sai da lista, também da prática.
- **Corte pelos minutos:** cada exercício custa `ITEM_MINUTES` pela dimensão do item
  (conceitual 2, fluência 2, problemas 5, explicação 10, geral 2; hipótese). Entra o que cabe
  e pula o que não cabe, como os Ofícios do bloco 2. O plano refeito no mesmo dia (D-099)
  desconta dos minutos os `ITEM_MINUTES` dos exercícios válidos de hoje no Ofício, de qualquer
  bloco, nunca abaixo de 0 ("N min já feitos hoje"), para o bloco acabar.
- **Sobra vira prática** (`goal: null`): exercícios das dimensões já provadas (conceitual,
  fluência, problemas já tentados) e os gerais, pela mesma ordem. Nunca problema inédito
  (gastaria a rodada), Explicação, cartão, item vencido hoje ou errado na janela do reforço:
  esses ficam nos blocos 1 e 3. Se ainda sobra, o `reason` diz "sobram N min"; os minutos do
  Ofício não mudam. Sem nada para as provas, o motivo diz "nenhum exercício para as provas
  que faltam" e a prática enche o tempo.
- **Blocos 1 e 3 sem os itens do bloco 2:** o que está na lista sai dos vencidos do bloco 1 e
  do reforço, e é feito no bloco 2. O exercício em fixação e o item do teste dele só entram
  na lista para a prova que ainda falta (D-130, D-144).
- **O teto da Fluência vale para o dia todo:** num Ofício que ainda não provou a Fluência, os
  blocos 1 e 3 só trazem de Fluência o que falta para os 6 de hoje, contados os feitos hoje, a
  lista do bloco 2 e, para o reforço, o que o bloco 1 já traz: o 7º tiraria da janela o mínimo
  de outro dia e impediria a prova. O resto volta amanhã, e o motivo do bloco diz "Ofício X: N
  exercícios de Fluência para amanhã, pelo teto de 6 por dia".
- **Limites conhecidos:** num Ofício de 10 min, a Explicação (10) ocupa o dia inteiro e fica
  para depois das outras dimensões, que sempre cabem antes. A fatia mínima da divisão
  (`SUBJECT_MIN_MINUTES`, 10) é o tamanho da Explicação: a matéria presa no piso só a faz num dia
  sem a fase Aprender, depois das outras dimensões. Ofício com
  dimensão sem item cadastrado ocupa o bloco só com a prática (limite da D-119). Exercício
  de hoje feito no bloco 1, no 3 ou no 4 (o substituto ou o próprio exercício, no teste de
  fixação) também desconta do bloco 2 e marca a matéria como "começou hoje"; a armadilha, que é
  cartão, não.
- `rng` só embaralha a ordem dos **itens dentro** de um Ofício, nunca a ordem dos
  Ofícios. Vem com semente. O corte pelo teto vem antes do sorteio: `rng` não muda quais
  itens entram. Na lista do bloco 2, só troca de lugar os itens nunca feitos de uma mesma
  dimensão (o empate) e os da rodada de problemas.
- Toda entrada ganha `reason` em português, legível na tela. Exemplo:
  `["3 itens vencidos há 2 dias", "pré-requisito de Regra da cadeia"]`.

Casos de borda obrigatórios:

- Usuário novo (zero tentativas): blocos 1, 3 e 4 pulados; o bloco 2 segue a divisão pelo
  peso, com o primeiro Ofício de cada matéria, sem passar do teto. Depois da primeira resposta,
  o plano refeito (D-099) já traz os cartões novos daquele Ofício. Exemplo, com pesos 60 e 40:
  dois Ofícios de 30 min ficam com 30 e 20 na Completa e 15 e 10 na Curta (D-123).
- Nenhum Ofício disponível nem em andamento: bloco 2 pulado com motivo.
- Ofício com menos de 6 exercícios de Fluência ativos e a Fluência por provar: a Fluência
  fica parada (`sem_exercicios`); com outra dimensão possível ele segue no bloco 2 com a
  linha no motivo, e com tudo parado fica aguardando. Com 0 itens de fluência e a Compreensão
  conceitual por fazer, como nos Ofícios do seed, o motivo ganha "faltam 6 exercícios de
  Fluência: peça à Jane".
- Todos os candidatos aguardando: bloco 2 pulado com "nenhum Ofício para estudar: N
  aguardando", e `waiting` com todos; os blocos 1, 3 e 4 seguem normais. O tempo do bloco 2
  não vai para outro bloco.
- Tudo Dominado, nada vencido nem cartão novo: sessão com os 4 blocos pulados e um `reason`
  geral ("nada a estudar agora"). Ofício Dominado com cartão nunca respondido ainda traz o
  bloco 4.
- `mode` curta com bloco 1, 3 ou 4 que, pela metade, não comporta nenhum item:
  bloco pulado com motivo. O bloco 2 nunca é pulado por falta de tempo: vale o
  estudo parcial.

### Exercícios de qualquer Ofício (`skillExercises`, D-142, D-147)

`skillExercises(state, skill, session) -> SkillExercises` dá a lista de um Ofício que a Fila
de hoje abre. No bloco 2 de `session`, a lista e os minutos dele, iguais aos da sessão
(`inSession: true`). Fora do bloco 2, a mesma regra do `studyList` com os minutos do Ofício
(`estimatedMinutes`, D-142) e a fase Aprender do bloco 2 (`planLearning`; a leitura escolhida
do plano personalizado só existe no bloco 2), sem os itens que os outros blocos da sessão já
trazem e com o teto de Fluência do dia contando esses itens (D-122): a lista não repete item
nem empurra o 7º de Fluência, e o motivo diz o que ficou de fora. Quem chama confere se o
Ofício existe, se a matéria não está arquivada e se ele não está bloqueado. A lista muda a cada
resposta: a tela pede de novo.

### Plano recomendado (`planner/plan.ts`, D-117, D-127)

```
recommendPlan(state, mode: SessionMode) -> StudyPlan
```

É o que a janela de montar o estudo abre preenchido: a sessão do modo lida como escolhas
editáveis. Os minutos são os **reais** da sessão, não os tetos: com 3 exercícios vencidos, as
revisões são 6 min, não 45.

- **Métodos:** leitura = soma de `learnMinutes` do bloco 2 (a fase Aprender); exercícios =
  bloco 2 − leitura; revisões = bloco 1 + bloco 3 (o reforço é rever o que já foi estudado);
  cartões = bloco 4. O total é a soma, igual à da sessão.
- **Matérias:** as da divisão do bloco 2, na ordem dela (peso maior, depois `subjectId`), com
  os minutos que cada uma tem no bloco, pelos Ofícios dela. O motivo é o da fatia ("30 min
  pelo peso 60 da matéria"); quando os Ofícios mudam a conta, ganha "no bloco: 25 min, pelos
  Ofícios que couberam" ou "N min no tempo que sobrou no bloco". A matéria em descanso no
  rodízio vem com 0 min e o motivo do rodízio, para a janela mostrar que ela existe. Matéria
  sem nenhum Ofício candidato, ou arquivada, não entra.
- **Motivos:** cada método diz de onde veio ("6 min de revisão pré-matéria", "reforço: nenhum
  ponto fraco para reforçar hoje", "11 min de cartões: 7 cartões em 4 Ofícios"); o `reason` do
  plano diz o modo e o total.
- `planSession(state, mode)` devolve o mesmo plano em `DaySession.plan`, com `notices: []`.
  `recommendPlan` só lê a sessão do modo: não muda bloco nenhum. Completa e Curta são os dois
  pontos de partida.

### Plano personalizado (`planner/custom-plan.ts`, D-117, D-118, D-128, D-129)

```
planSession(state, plan: CustomPlan, rng?) -> DaySession   // DaySession.plan.source = 'personalizado'
```

O plano que o aluno monta na janela (ex.: 30 min de Cálculo e História, 15 de leitura e 15 de
exercícios). **Nunca é recusado:** o que não vale é ajustado para o mais próximo válido, com o
motivo em `plan.reason` ou na escolha; o que ficou de fora vira aviso em `notices`.

- **Ponto de partida:** `mode` (padrão `completa`; valor estranho vira `completa`) diz de qual
  recomendado partir, e vai em `DaySession.mode`. "Começar" sem mexer manda só o modo
  (`planSession(state, mode)`), sem `CustomPlan`; no `db`, só o modo não apaga a escolha de
  hoje (D-139).
- **Ajustes, antes de montar:** minutos não numéricos, não finitos ou negativos viram 0; frações
  vão para baixo; acima de `PLAN_MAX_MINUTES` (240, hipótese) viram o teto. Método ausente com
  algum método dado = 0. Nenhum método dado, ou todos 0 = os minutos do recomendado,
  escalados ao total escolhido (`byWeight`). Total ausente ou 0 = a soma dos métodos; métodos
  que não somam o total são escalados a ele ("métodos ajustados de 40 para 30 min"). Total e
  métodos que dão 0 = o recomendado. O total é cortado em `PLAN_MAX_MINUTES` depois da soma.
- **Matérias:** repetida (vale a primeira), inexistente, arquivada ou com 0 min sai, com o
  motivo num aviso com o `subjectId` e o texto sem o nome ("arquivada, sai do plano"; D-138);
  o arredondamento e o corte dos minutos dela vão do mesmo jeito, sem rótulo, no motivo da
  matéria em `plan.subjects`. A tela põe o nome pelo `subjectId` (o de `options`; a matéria
  que não existe ganha um nome genérico). Lista vazia depois disso = as matérias do recomendado (com o rodízio dele). Os minutos
  por matéria só valem se todas as escolhidas têm; então são o peso da divisão, sem piso (D-123
  não vale para eles). Sem eles, a divisão é pelo peso da matéria, com piso, sem rodízio. O
  peso do estado continua na ordem do bloco 2.
- **Igual ao recomendado:** se, depois dos ajustes, o total, os métodos e as matérias (sem as
  de 0 min; onde há minutos, os mesmos) são os do recomendado do mesmo modo, a sessão é a do
  modo, com `source: 'recomendado'` e sem avisos, fora os de matéria escolhida que saiu
  (repetida, inexistente, arquivada, valor inválido; a desmarcada com 0 min não avisa). Assim a
  escolha só de uma matéria arquivada ainda diz por que caiu no recomendado. A comparação vem antes de os minutos virarem
  peso, e o recomendado comparado é montado sem `rng`.
- **Orçamento por método:** leitura + exercícios = teto do bloco 2; revisões = blocos 1 e 3:
  todos os minutos de revisões são o teto do bloco 1, que usa só o que as revisões vencidas
  precisam, e o resto é o teto do bloco 3, o reforço (D-129; só nesse sentido: o 3 é calculado
  depois). O motivo do bloco 3 diz quantos minutos sobraram das vencidas ("2 dos 6 min de
  revisões, os que as vencidas do bloco 1 não usaram") ou que todos ficaram com elas. Cartões =
  bloco 4. Método com 0 min: o bloco é pulado com "fora do plano escolhido: 0 min de
  revisões".
- **Só as matérias escolhidas:** os candidatos do bloco 2, o reforço e os cartões são filtrados
  por elas; a revisão pré-matéria também traz os pré-requisitos diretos dos Ofícios do bloco 2,
  de qualquer matéria. O estado não muda: o limite de cartões novos do dia (D-120), os
  `unlocks` da ordem e os pré-requisitos contam todas as matérias.
- **Leitura:** os minutos de leitura vão para os Ofícios do bloco 2 com texto, já começados ou
  não, pelos minutos de cada um (`byWeight`), sem `LEARN_MINUTES` nem `LEARN_MAX_SHARE` (a
  escolha é dele). Ofício já começado ganha "releitura: 6 min de leitura escolhidos"; o
  respondido hoje pela primeira vez, "fase Aprender: 6 min de leitura escolhidos, contados no
  dia da primeira resposta". A leitura de um Ofício nunca passa dos minutos dele; o que não
  couber, ou a leitura sem nenhum Ofício com texto, fica nos exercícios do bloco 2, com aviso. No plano recomendado, a fase Aprender
  segue a regra de cima.
- **`DaySession.plan`:** os métodos como ficaram depois dos ajustes, com o motivo de cada um
  ("15 min escolhidos", "ajustado de 30 para 23 min, pelo tempo total", "0 min: método não
  escolhido"); as matérias com os minutos que cada uma tem no bloco 2, como no recomendado, e a
  escolhida sem Ofício candidato com 0 min e o motivo.
- **Avisos** (`notices: PlanNotice[]`, D-138), curtos e sem bloquear nada, cada um com o
  `subjectId` da matéria de que fala (`null` nos gerais) e o texto sem o nome: as matérias
  escolhidas que saíram (acima); a soma das matérias diferente de leitura +
  exercícios; matéria escolhida sem Ofício para hoje (`subjectId` e "nenhum Ofício disponível
  hoje", ou o motivo da fatia); leitura que não coube; o que o recomendado
  do mesmo modo traria nos blocos 1, 3 e 4 e ficou de fora, separado por causa: de matéria
  fora do plano ("2 cartões ficaram de fora, de matéria fora do plano: inclua a matéria para
  revê-los") ou por falta de minutos ("4 exercícios de revisão ficaram de fora: com 8 min de
  revisões eles entram"). Os testes de fixação do bloco 4 são contados à parte dos cartões ("2
  cartões e 1 teste de fixação ficaram de fora: com 5 min de cartões eles entram"). O N é o
  menor número de minutos do método com que todos os de fora entram: o Gregor refaz os blocos
  com mais minutos, a partir do que a sessão já traz mais o custo dos que faltam, até caberem
  todos (D-129); se nem o teto do plano os traz, o aviso diz "nem com mais minutos de revisões
  eles entram hoje". Sessão menor que o tempo escolhido ("sobram 6 min"); os minutos de um
  método que ainda deixa itens de fora não contam como sobra (são a fração que não comporta
  mais um item), e o aviso diz "fora das revisões".
- **O plano vale o dia (D-099):** mesma entrada, mesma sessão. O Gregor não guarda o plano: quem
  grava é o banco, com o `CustomPlan` recebido no hash (D-128).

O Planejar (Google Agenda) transforma a sessão em **um** evento: para hoje, com os blocos
descritos no texto; para dia futuro, só com o modo e a duração (D-141). O Gregor não escolhe
horário no MVP.

### Prática livre (`planner/free-practice.ts`, D-140, D-151)

Quando a sessão do dia não tem mais nada (os 4 blocos pulados), o aluno ainda pode praticar, e
a prática conta como estudo do dia para a ofensiva. Nada mais muda.

```
freePractice(state, session) -> { available, items: { itemId, skillId, dueAt }[], reason }
isFreePracticeItem(state, itemId) -> boolean
```

- **Quando:** só com os 4 blocos de `session` pulados (D-118: nunca é barreira nem atalho).
  Senão, `available: false` e "a sessão de hoje ainda tem o que fazer".
- **Itens:** já respondidos antes (nada inédito, nenhum problema novo), sem Explicação, de
  matéria não arquivada e que não vencem hoje (o que vence é da sessão). E "já provado ou de
  intervalo longo": a dimensão do item já tem prova no Ofício, ou a revisão está a
  `FREE_PRACTICE_MIN_DAYS` dias ou mais (7, hipótese), para a prática não deixar a revisão
  mais fácil do que o FSRS espera. Cartões entram. O que vence mais cedo primeiro, até
  `FREE_PRACTICE_ITEMS` (10, hipótese).
- **O que a resposta muda:** só a ofensiva. O erro não baixa a confiança nem manda ao reforço, a
  resposta não muda a próxima revisão e o acerto não dá XP (D-140). Também não dá prova, não
  conta no acerto de hoje (D-092), na fixação (D-130), na cota de cartões novos (D-120), no
  teto de Fluência, na vez do rodízio (D-123) nem na fase Aprender.
- **Como:** o banco marca a tentativa (`review_logs.free_practice`) e as duas leituras que
  alimentam o Gregor a deixam de fora (`getStateSnapshot` e `selectLogs`, D-151). Nenhuma
  regra do Gregor precisa saber da prática livre; quem calcula a ofensiva a soma de volta.

## 6. Ofensiva (`streak/`)

Base: C-16.

```
streak(attempts, now, timezone) -> { current, best, activeToday }
```

- **Qualquer tentativa registrada conta** como um dia: certa, errada ou com a
  solução vista. **Ler material não conta** (D-013).
- O dia é o calendário do `timezone` (`America/Sao_Paulo`). `now` entra como
  parâmetro; o Gregor nunca olha o relógio.
- O dia de cada tentativa é o dia da tentativa ("Entrada e saída", D-126): aberta às 23h50 e
  enviada às 00h05, conta ontem, e a ofensiva não perde o dia. Às 00h05 ela mostra o dia
  anterior mantido, com `activeToday: false`.
- Tentativa enviada depois de `now` não conta, como nas provas e nos erros (D-095).
- **Prática livre** (D-140, D-151): quem chama soma as tentativas de prática livre à lista;
  só a ofensiva as vê. O `StateSnapshot.attempts` vem sem elas (ver seção 5).
- `current` = dias consecutivos terminando hoje; se hoje ainda não tem
  tentativa, conta a sequência que terminou ontem (o dia de hoje ainda não
  acabou). `best` = maior sequência da história. Sem proteção de dia perdido no
  MVP (D-027): perdeu um dia inteiro, `current` volta a zero e o `best` fica.

## 7. XP e nível (`xp/`)

Base: nenhuma (hipótese de produto; D-021).

```
xpOf(attempt) -> number
totalXp(attempts, now, timezone) -> number   // a soma; tentativa enviada depois de `now` não conta
level(totalXp) -> { level, xpInLevel, xpToNext }
```

`xpToNext` é o que falta para o próximo nível, não o custo dele (D-096).

"No dia" (D-106) é o dia da tentativa ("Entrada e saída", D-126): o acerto das 00h05 aberto às
23h50 é do dia anterior, e não paga de novo se o item já tinha sido acertado naquele dia.

Dão XP: acerto **válido** em exercício, prova conquistada, cartão respondido
(o XP vem das **tentativas** ou do texto escrito, nunca da nota que o Márcio se
dá; D-043). Não dão XP: tentativa errada, cartão com as tentativas esgotadas,
tentativa com solução vista, leitura. Redação corrigida dá XP, mas fica para
depois do MVP.

**Acerto rápido (D-081).** Acerto válido em menos de `FAST_ANSWER_MS` sem
raciocínio escrito dá os 10 XP como qualquer outro; só não conquista a Autonomia
(seção 9). Na Fluência a rapidez é o esperado.

**Cartão (D-043).** O Márcio responde antes de ver o verso: por **alternativas**
(o sistema corrige; alternativa errada trava e ele tenta outra) ou por **texto**
(dissertativa). Depois dá a nota (Errei, Difícil, Bom, Fácil) que alimenta o
FSRS, mas com um **teto** vindo do resultado: acertou na 1ª tentativa, qualquer
nota; na 2ª ou na 3ª, no máximo Difícil; esgotou as tentativas, só Errei
(`CARD_MAX_TRIES = 3`, `CARD_GRADE_CAP_BY_TRY` e `CARD_GRADE_CAP_EXHAUSTED`). Na
dissertativa não há como corrigir: o XP é fixo, se escreveu o mínimo de
caracteres (`CARD_WRITTEN_MIN_CHARS = 20`), e a nota só agenda a revisão. Por isso o
dissertativo com o mínimo escrito dá os 3 XP **mesmo com a nota Errei**.

Tabela inicial (**hipótese**, D-038):

Quando a tentativa que completa uma prova é um erro (seção 8), ela dá só os 40 do
bônus, sem os 10 do acerto: a prova foi ganha pelo conjunto (D-088). A Explicação
aprovada também dá só os 40, porque o app não a corrige (D-100).

| Evento | XP | `params.ts` |
|---|---|---|
| Acerto válido em exercício, só o primeiro de cada item no dia (D-106) | 10 | `XP_CORRECT` |
| Prova conquistada (bônus; soma ao acerto, se a tentativa foi certa) | 40 | `XP_PROOF_BONUS` |
| Cartão de alternativas, acerto na 1ª tentativa | 7 | `XP_CARD_TRY_1` |
| Cartão de alternativas, acerto na 2ª tentativa | 5 | `XP_CARD_TRY_2` |
| Cartão de alternativas, acerto na 3ª tentativa | 3 | `XP_CARD_TRY_3` |
| Cartão dissertativo, com o mínimo escrito | 3 | `XP_CARD_WRITTEN` |

(Na D-038 o XP do cartão era 3, 5 e 7 pela nota Difícil, Bom e Fácil; a D-043
trocou a base pela tentativa. Os valores são os mesmos, então o XP total
estimado não muda.)

A armadilha, teste de fixação (seção 5, D-130), é cartão de alternativas: dá 7, 5 ou 3 pela
tentativa, nada se esgotou, e nunca prova (D-037, D-124). O teste com outro exercício ou com o
próprio exercício é exercício comum (10 XP no primeiro acerto do dia, provas como sempre).

Curva de níveis: subir do nível `n` para `n + 1` custa `LEVEL_COST_STEP * n`
XP, com `LEVEL_COST_STEP = 100` (hipótese, D-038): nível 1 → 2 custa 100,
2 → 3 custa 200, e assim por diante. Chegar ao nível `N` custa, no total,
`50 * N * (N - 1)` XP. Todo mundo começa no nível 1.

Estimativa usada para aprovar os valores (conta de 2026-11-20, não medição):
uma sessão Completa em ritmo, com uns 75% de acerto, dá cerca de 330 XP; a
Curta, 165. Uma semana com 5 Completas e 2 Curtas dá cerca de 2.000 XP: nível 6
na primeira semana, 13 no primeiro mês, 32 no semestre e 46 no ano. Rever com
o XP real de `review_logs` depois de algumas semanas.

**Re-estimativa com as provas da D-043** (D-060, conta de 2026-11-24, não
medição; todas as premissas são hipótese). O XP de uma sessão é limitado pelo
**tempo** dos blocos, não pelo número de provas: o que a D-043 muda é o bônus de
prova (mais raro) e o XP do cartão (agora pela tentativa). Premissas, iguais nos
três cenários, para a comparação ser justa:

- **Tentativas por Completa:** 27 exercícios (blocos 1 a 3, 95 min a ~3,5 min
  cada) e 16 cartões (bloco 4, 20 min a ~1,25 min). A Curta é a metade.
- **Cartão:** na D-038, média de 5 XP (Difícil, Bom e Fácil). Na D-043, metade
  de alternativas (70% de acerto na 1ª tentativa = 7, 20% na 2ª = 5, 5% na 3ª =
  3, 5% esgotam = 0; média 6,05) e metade dissertativos (3 fixos): média de 4,5.
- **Bônus de prova:** cada Ofício rende 5 provas de 40 XP. Antes: 1 prova por
  sessão, em média. Agora, um Ofício típico leva 2 a 3 semanas até Dominado
  (D-043): com 3 Ofícios andando juntos, são 1,2 Ofícios por semana e 1 prova
  por sessão (base); com 2, são 0,8 e 0,67 (pessimista).
- **Acerto:** 75% (D-038) no cenário base; 60% no pessimista, porque os itens
  não rotineiros, de transferência e de discriminação são mais difíceis.
- Semana: 5 Completas e 2 Curtas. Semestre: 25 semanas.

| Cenário | Completa | Curta | Semana | 1ª semana | 1 mês | semestre | ano |
|---|---|---|---|---|---|---|---|
| D-038 refeita com este modelo | 322 | 161 | 1.935 | nível 6 | 13 | 31 | 45 |
| D-043, base | 314 | 157 | 1.887 | nível 6 | 13 | 31 | 44 |
| D-043, pessimista | 261 | 130 | 1.565 | nível 6 | 12 | 28 | 40 |

A D-038 refeita dá 322 por Completa contra os cerca de 330 da conta original, e
níveis 31 e 45 contra 32 e 46: a diferença é arredondamento, então o modelo
reproduz a conta anterior. **Resultado:** os valores da D-038 (`XP_CORRECT`,
`XP_PROOF_BONUS`, `XP_CARD_*`, `LEVEL_COST_STEP`) **ficam como estão**: a
projeção base perde 2% por sessão e o pior caso perde 19%, e em todos os cenários
o Márcio chega ao nível 6 na primeira semana. Dois pontos que a conta não pega:
na primeira semana as provas fáceis (a Autonomia) saem rápido e o bônus pode ser
maior do que na média; e o bônus da Explicação só chega quando a Jane avalia, ou
seja, atrasa, mas não se perde. Rever com o XP real de `review_logs` depois de
algumas semanas, como já estava previsto.

Benefícios por nível ficam para depois. O XP total é derivado de
`review_logs` e `proofs`; não há tabela de XP (`docs/04-dados.md`).

## 8. Registro de prova (fora do core, mas o core define o contrato)

`db` chama, dentro de uma transação:

```
recordReview(log: ReviewLog) ->
  1. append em review_logs
  2. se válido (não viewed_solution): memory.schedule(...) -> memory_states
  3. se o histórico preenche um critério de prova (seção 9): grava proof no skill
```

O `core` expõe `evaluateProofs(skill, history, now, timezone) -> EarnedProof[]`
(`{ kind, reviewLogId }`), que olha o **histórico** do Ofício (`review_logs` do
Ofício, mais as avaliações da Jane em `explanation_grades`) e devolve as provas que passaram a estar conquistadas
(D-043). A prova deixou de ser decidida por uma tentativa: quase todas pedem
várias, em dias diferentes. O resultado continua derivado do log, então o
`pnpm memory:rebuild` chega às mesmas provas. Ele só acrescenta as que faltam, e só
com `--apply` (D-091, `docs/04-dados.md`).

Quem grava é `recordReview` (`packages/db/src/queries/record-review.ts`, D-101), com a
mesma conta do `memory:rebuild`. Ele só grava as provas que **a tentativa enviada**
completou; a que faltava de antes segue para o `memory:rebuild`.

O `reviewLogId` diz qual tentativa conquistou a prova e vai para
`proofs.review_log_id`. Se mais de uma serve, vale a primeira que completou o
critério, e um erro posterior não a desfaz. O `timezone` define os dias de
calendário, como na ofensiva.

Quem chama precisa saber (D-085):

- A tentativa que completa o critério **pode ser um erro**: o 5º problema de uma
  rodada com os 4 anteriores certos, ou o 10º exercício da Fluência com 9 acertos.
  A prova é do conjunto, então o passo 3 não olha se a tentativa foi certa.
- O histórico é de um Ofício só, em ordem de data e, no empate, de ID. Tentativa
  posterior a `now` não conta; nota da Jane posterior a `now` entra como `null`.
- Só saem provas que o Ofício ainda não tem. Para recalcular do zero, passar
  `proofs: []`.
- Chamar a cada tentativa ou uma vez no fim dá o mesmo resultado, menos na
  Explicação: a nota chega depois, e se a segunda explicação for avaliada antes da
  primeira, o recálculo aponta a primeira. A prova é a mesma.

A importação das notas da Jane também chama `evaluateProofs`, na mesma
transação, porque a prova Explicação nasce ali e não na tentativa
(`docs/04-dados.md`, D-057).

## 9. Critérios de prova

Todos os números desta seção são **hipótese** (D-043, C-19), ficam em
`params.ts` e serão revistos com o uso real. Em todas, tentativa com
`viewed_solution = true` não vale (C-05).

| Prova (dimensão) | Critério | Base |
|---|---|---|
| Autonomia | um acerto válido em exercício, com `answerMs >= FAST_ANSWER_MS` (3.000) ou raciocínio escrito (mínimo `REASONING_MIN_CHARS = 15`). É a dimensão de entrada: a única que um acerto isolado conquista | C-01, C-05, C-06 |
| Compreensão conceitual | acertos válidos em itens conceituais de pelo menos `CONCEPT_MIN_EVIDENCES = 3` das 4 evidências (`reconhecimento`, `interpretacao`, `representacao`, `discriminacao`), com a **discriminação obrigatória**, em pelo menos `CONCEPT_MIN_DAYS = 2` dias de calendário diferentes; o último registro de cada evidência usada tem de ser acerto. A `interpretacao` é de múltipla escolha ("qual reformulação mantém o significado?"), para não repetir a Explicação | C-18, C-19 |
| Fluência procedimental | `FLUENCY_MIN_CORRECT = 9` acertos nos últimos `FLUENCY_WINDOW = 10` exercícios de procedimento, sem ajuda, em pelo menos `FLUENCY_MIN_DAYS = 2` dias diferentes e no mínimo `FLUENCY_MIN_PER_DAY = 4` por dia, com pelo menos `FLUENCY_MIN_DISTINCT_ITEMS = 6` itens diferentes entre os da janela. Item com `expected_seconds` só conta como acerto até `FLUENCY_TIME_FACTOR = 2` vezes esse tempo; item sem tempo esperado não tem relógio | C-10, C-19, D-114 |
| Resolução de problemas | um conjunto de 5 problemas **inéditos** no Ofício (`PROBLEM_ROUND`: 2 rotineiros, 2 não rotineiros, 1 de transferência), sem ajuda; `PROBLEM_MIN_CORRECT = 4` acertos, com a **transferência obrigatória**. Quem reprova gasta os 5 itens e recebe outros | C-08, C-19 |
| Explicação | item com rubrica e pergunta complementar, avaliado pela Jane (fora do app, depois importado): 5 critérios de 0 a 2 (Correção, Justificativa, Coerência, Aplicação, Limitações); soma `EXPLAIN_MIN_TOTAL = 8` de 10, Correção e Justificativa em 2, Coerência e Aplicação pelo menos 1, Limitações pelo menos 0 (`EXPLAIN_MIN_SCORES`). Sem avaliação, fica "aguardando avaliação" e não conta | C-07, C-19 |

Pontos de desenho:

- **Fluência por dia:** os 4 por dia são **exercícios**, certos ou não, dentro da
  janela dos últimos 10. Com 9 feitos e 9 certos, já vale. Acerto acima do tempo
  ocupa lugar na janela e não conta como acerto (D-085).
- **Fluência variada** (D-114, D-121): os 6 diferentes também são exercícios, certos ou não,
  contados por item dentro da mesma janela. Repetir um item ocupa lugar na janela e pode
  empurrar para fora um acerto antigo; 10 respostas ao mesmo item não provam. O exercício que
  completa os 6 diferentes pode ser um erro, como o 10º da janela. Prova já gravada não é
  recalculada, então a conquistada repetindo continua (D-091). Ofício com menos de 6 itens
  de fluência ativos tem a Fluência parada (seção 5).
- **Dias da Compreensão conceitual:** saem dos acertos das evidências cujo último
  registro é acerto (D-085).
- **Dia nas provas** (D-126): os dias da conceitual e o mínimo por dia da Fluência contam o dia
  da tentativa ("Entrada e saída"), como a ofensiva. A ordem do histórico continua pelo envio.
- **Rodada de problemas:** só vale a primeira tentativa em item nunca tentado, e
  item visto só com a solução já não é inédito. As categorias têm de fechar 2, 2 e
  1. Ver a solução de qualquer item invalida a rodada inteira (D-085).
- **A ordem de verificação deixou de existir.** Cada prova olha o próprio
  histórico; uma tentativa pode contar para mais de uma (um acerto conceitual
  também pode ser a Autonomia). A regra antiga "uma tentativa conquista no
  máximo uma prova" foi retirada junto com a exceção do `focus`.
- **O Gregor monta o conjunto da Resolução:** escolhe 5 itens inéditos com a
  composição pedida (pela `category` do item) e só avalia quando os 5 foram
  respondidos. As 5 tentativas levam o mesmo `review_logs.round_id`, gerado
  pelo app quando o conjunto é montado (D-057). Quantos itens o Ofício precisa
  ter está em `docs/09-schema-importacao.md` (ATL-165).
  Quem monta é `problemRound(skill, state, rng?) -> { roundId, itemIds, answered, reason }`
  (D-093). A sessão lista a rodada no bloco 2 (seção 5, D-122), sem reservar nada; quem
  confirma é `/api/round`, quando o Márcio começa os problemas do Ofício (D-102). Lista vazia
  traz o motivo (já provada, não se aplica, faltam inéditos).
- **Rodada interrompida** (D-100): não é preciso guardar os itens. `problemRound` olha a
  rodada mais recente do Ofício (`Attempt.roundId`): com menos de 5 itens respondidos e
  nenhuma solução vista, devolve o `roundId` dela e só o que falta em cada categoria. Como a
  escolha é sempre a do menor ID, são os mesmos problemas que faltavam, a não ser que um
  tenha sido respondido fora da rodada ou que tenha entrado conteúdo novo; a prova vale do
  mesmo jeito. Conta a primeira tentativa em cada item. `roundId: null` é rodada nova.
- **O app não corrige a Explicação** (D-100): `correct` dela é sempre `null`, nem acerto nem
  erro, antes e depois da nota. Ela não dá os 10 XP, não baixa a confiança, não entra no
  reforço, não agenda revisão e não conquista a Autonomia; conta para a ofensiva. Aprovada
  pela Jane, dá a prova e os 40 XP dela. Reprovada, a dimensão só continua faltando.
- **Explicação sem IA no Gregor:** o core recebe as notas da rubrica já
  prontas (`rubric` com os 5 valores, ou `null` sem avaliação). O app exporta as
  explicações pendentes, a Jane avalia fora dele e o JSON de notas entra pela importação.
- **"Não se aplica":** a Jane marca no Ofício as dimensões que não fazem
  sentido (Fluência em Filosofia, por exemplo). Dominado exige todas as que se
  aplicam; a Compreensão conceitual e a Autonomia sempre se aplicam.
- **Marcação dos itens:** os campos (`items.dimension`, `evidence`,
  `category`, `expected_seconds`, `followup`, `rubric_json` e
  `skills.not_applicable_json`) estão no `docs/04-dados.md` (D-057). O tamanho
  mínimo do banco por Ofício fica no `docs/09-schema-importacao.md` (ATL-165).
  O validador avisa quando um Ofício não tem itens para fechar alguma dimensão,
  sem recusar.

**Progresso por dimensão** (D-146, ATL-241): `proofProgress(skill, history, now, timezone)
-> DimensionProgress[]` dá as barras do Praticar. Cada critério devolve as **partes**
(`key`, `done`, `needed`, `exact`), e a prova vale quando todas estão cumpridas (`isMet`):
a barra e a prova são a mesma conta. Partes: Autonomia `acerto_autonomo`; Compreensão
conceitual `evidencias`, `discriminacao`, `dias`; Fluência `acertos` (na janela de 10),
`dias` (com 4 ou mais), `itens_diferentes`; Resolução `rotineira`, `nao_rotineira`,
`transferencia` (exatas: sobrar também não cumpre), `acertos`, `transferencia_certa`;
Explicação `nota` (a soma) e `minimos` (critérios no mínimo), da avaliação que mais chega
perto, e `awaitingGrade` com as que aguardam a Jane. Dimensão já provada volta como provada,
sem partes (um erro depois não desfaz a prova). Na Resolução a barra olha a rodada mais
recente de problemas, como `problemRound`; rodada reprovada ou com solução vista volta a
zero. Dimensão que não se aplica não aparece.

Só exercício (`multipla_escolha` ou `aberta`) conquista prova. Cartão nunca
conquista, porque a nota do cartão é autoavaliação (D-037). Cartão continua
dando XP (seção 7) e sendo agendado pelo FSRS (seção 3). O tipo de prova que o
modal oferece depende da dimensão que falta e do item.

## 10. `params.ts`

Um arquivo, exportações nomeadas, cada uma com comentário. Onde não há C-xx (XP,
nível, cartão e duração dos blocos), o comentário cita a decisão:

```ts
/** HIPÓTESE (2026-11): duas dimensões diferentes liberam o próximo Ofício. C-14 sustenta o termo, não o valor. */
export const UNLOCK_MIN_DIMENSIONS = 2;
/** EVIDÊNCIA: C-04. Validador recusa item sem explicação. */
export const FEEDBACK_REQUIRED = true;
```

Lista: `UNLOCK_MIN_DIMENSIONS`, `RETENTION_TARGET`, `ERROR_WINDOW_DAYS`,
`ERROR_PENALTY_EACH`, `ERROR_PENALTY_MAX`, `FAST_ANSWER_MS`,
`REASONING_MIN_CHARS`, `CONCEPT_MIN_EVIDENCES`, `CONCEPT_MIN_DAYS`,
`FLUENCY_WINDOW`, `FLUENCY_MIN_CORRECT`, `FLUENCY_MIN_DAYS`,
`FLUENCY_MIN_PER_DAY`, `FLUENCY_MIN_DISTINCT_ITEMS`, `FLUENCY_TIME_FACTOR`, `PROBLEM_ROUND`,
`PROBLEM_MIN_CORRECT`, `EXPLAIN_MIN_TOTAL`, `EXPLAIN_MIN_SCORES`,
`QUESTION_GRADE_WRONG`, `QUESTION_GRADE_CORRECT`, `CARD_MAX_TRIES`,
`CARD_GRADE_CAP_BY_TRY`, `CARD_GRADE_CAP_EXHAUSTED`, `BLOCK_MINUTES_FULL`,
`BLOCK_MINUTES_SHORT`, `MIN_PER_MINI`, `MIN_PER_CARD`, `LEARN_MINUTES`,
`LEARN_MAX_SHARE`, `NEW_CARDS_PER_DAY`, `FIXATION_HITS`, `SUBJECT_MIN_MINUTES`, `PLAN_MAX_MINUTES`, `ITEM_MINUTES`, `EXPLANATIONS_PER_DAY`,
`OPENING_TOLERANCE_MINUTES`, `XP_CORRECT`,
`XP_PROOF_BONUS`, `XP_CARD_TRY_1`, `XP_CARD_TRY_2`, `XP_CARD_TRY_3`,
`XP_CARD_WRITTEN`, `CARD_WRITTEN_MIN_CHARS`,
`LEVEL_COST_STEP`, `FEEDBACK_REQUIRED`.

Valores que as outras seções não trazem: `FAST_ANSWER_MS = 3000` (C-06, D-042),
`CARD_WRITTEN_MIN_CHARS = 20` (D-043) e `OPENING_TOLERANCE_MINUTES = 120` (hipótese, D-116,
D-126: a abertura que conta é depois das 22h e o envio antes das 2h).

`DaySession.params` recebe uma cópia desses valores. Mudou parâmetro, sessões
antigas continuam auditáveis.

## 11. Testes (`packages/core/src`)

O teste fica ao lado do código, em `src` (D-031). Só o fixture fica fora, em
`packages/core/test/fixtures`. A forma dele é conferida em
`packages/core/src/fixture.test.ts`; quem o gera é o `db`
(`pnpm db:export-fixture`, `docs/04-dados.md`).

Cobertura alta nesta pasta é obrigatória no CI (`docs/11-esteira.md`). Mínimo
para qualquer mudança de regra, com datas fixas:

1. Caso normal (seed de duas matérias, grafo com pré-requisito, revisões
   vencidas).
2. Usuário novo, zero histórico.
3. Degenerado: nenhuma tentativa, lista vazia, grafo vazio.
4. Determinismo: `planSession(x)` deep-equals `planSession(x)` e, com `rng`
   semeado, ordem de itens idêntica.

Mais: ciclo no grafo; cada critério de prova; `viewed_solution` não altera
domínio nem XP; erro baixa a confiança mas não as dimensões; bloco vazio é
pulado com motivo; modo curta divide as faixas; ofensiva na virada do dia (23h59
e 00:01 em São Paulo, com datas fixas) e com dia perdido; XP de cada evento e
nenhum XP para erro, salvo o bônus da prova que ele completar (D-088); mudança de `params` altera `breakdown` mas não quebra o
determinismo.

## 12. O que o Gregor não faz (e por quê)

- **Não gera conteúdo.** Isso é a Jane (`docs/09-schema-importacao.md`).
- **Não usa IA para planejar.** Caro, lento, não determinístico, impossível de
  depurar. D-003 em `docs/06-decisoes.md`.
- **Não escolhe horário** no MVP: o Márcio escolhe, o Planejar cria o evento.
- **Não aprende os parâmetros sozinho.** São revisados à mão, olhando
  `breakdown` e `review_logs` depois de algumas semanas de uso.

## 13. Evolução prevista

| Quando | Mudança no core |
|---|---|
| MVP | domínio por 5 dimensões com provas sobre o histórico, Explicação avaliada pela Jane (importada), desbloqueio, FSRS, sessão do dia, ofensiva, XP |
| Depois do MVP | prazo de prova na ordenação; plano da semana (`planWeek`); fórmula de prioridade com pesos; intercalação (C-12) e zona de dificuldade (C-13); proteção de ofensiva; benefícios por nível; sessão em etapas com relógio |
| Futuro | recalibração de parâmetros a partir de `review_logs` |

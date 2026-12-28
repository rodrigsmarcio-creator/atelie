import { attemptDays } from '../calendar';
import {
  CONCEPT_MIN_DAYS,
  CONCEPT_MIN_EVIDENCES,
  EXPLAIN_MIN_SCORES,
  EXPLAIN_MIN_TOTAL,
  FAST_ANSWER_MS,
  FLUENCY_MIN_CORRECT,
  FLUENCY_MIN_DAYS,
  FLUENCY_MIN_DISTINCT_ITEMS,
  FLUENCY_MIN_PER_DAY,
  FLUENCY_TIME_FACTOR,
  FLUENCY_WINDOW,
  PROBLEM_MIN_CORRECT,
  PROBLEM_ROUND,
  REASONING_MIN_CHARS,
} from '../params';
import type {
  EarnedProof,
  ISODate,
  ItemCategory,
  ItemEvidence,
  Proof,
  ProofKind,
  ReviewHistory,
  ReviewHistoryEntry,
  RubricCriterion,
  SkillState,
} from '../types';
import { applicableDimensions } from './mastery';

// Critérios das 5 provas (docs/03-gregor.md, seção 9; D-043, D-085; C-05 a C-10, C-18, C-19).

// Tentativa em exercício, com o dia da tentativa no fuso do usuário (`attemptDays`, D-126).
type Exercise = ReviewHistoryEntry & { day: number };

// Uma parte de um critério: quanto já foi feito e quanto ele pede. `exact`: tem de dar
// exatamente o pedido (as categorias da rodada de problemas; sobrar também não cumpre).
export interface ProofPart {
  key: ProofPartKey;
  done: number;
  needed: number;
  exact: boolean;
}

export type ProofPartKey =
  | 'acerto_autonomo'
  | 'evidencias'
  | 'discriminacao'
  | 'dias'
  | 'acertos'
  | 'itens_diferentes'
  | 'rotineira'
  | 'nao_rotineira'
  | 'transferencia'
  | 'transferencia_certa'
  | 'nota'
  | 'minimos';

// As partes do critério com as tentativas feitas até ali. O critério está cumprido quando
// todas estão (`isMet`): a prova e a barra do Praticar saem da mesma conta (ATL-241).
type Criterion = (exercises: readonly Exercise[]) => ProofPart[];

const part = (key: ProofPartKey, done: number, needed: number, exact = false): ProofPart => ({
  key,
  done,
  needed,
  exact,
});
const flag = (key: ProofPartKey, yes: boolean): ProofPart => part(key, yes ? 1 : 0, 1);

/** Todas as partes cumpridas. */
export const isMet = (parts: readonly ProofPart[]): boolean =>
  parts.every(({ done, needed, exact }) => (exact ? done === needed : done >= needed));

const isValid = (exercise: Exercise) => !exercise.viewedSolution;

function countBy<T>(values: readonly T[]): Map<T, number> {
  const counts = new Map<T, number>();
  for (const value of values) counts.set(value, (counts.get(value) ?? 0) + 1);
  return counts;
}

const autonomy: Criterion = (exercises) => [
  flag(
    'acerto_autonomo',
    exercises.some(
      (e) =>
        isValid(e) &&
        e.correct &&
        (e.answerMs >= FAST_ANSWER_MS || e.reasoningChars >= REASONING_MIN_CHARS),
    ),
  ),
];

// Só contam as evidências cujo último registro é acerto; os dias saem dos acertos delas.
const concept: Criterion = (exercises) => {
  const attempts = exercises.filter((e) => isValid(e) && e.dimension === 'conceitual');
  const lastByEvidence = new Map(attempts.map((e) => [e.evidence, e.correct]));
  const hits = attempts.filter((e) => e.correct && lastByEvidence.get(e.evidence) === true);
  const evidences = new Set<ItemEvidence>();
  for (const { evidence } of hits) if (evidence !== null) evidences.add(evidence);
  return [
    part('evidencias', evidences.size, CONCEPT_MIN_EVIDENCES),
    flag('discriminacao', evidences.has('discriminacao')),
    part('dias', new Set(hits.map((e) => e.day)).size, CONCEPT_MIN_DAYS),
  ];
};

const isWithinTime = (e: Exercise) =>
  e.expectedSeconds === null || e.answerMs <= FLUENCY_TIME_FACTOR * e.expectedSeconds * 1000;

// O mínimo por dia e os itens diferentes contam exercícios, certos ou não (D-043, D-121).
// Acerto lento e item repetido ocupam lugar na janela; acerto lento não é acerto.
const fluency: Criterion = (exercises) => {
  const recent = exercises
    .filter((e) => isValid(e) && e.dimension === 'fluencia')
    .slice(-FLUENCY_WINDOW);
  const perDay = countBy(recent.map((e) => e.day));
  const fullDays = [...perDay.values()].filter((count) => count >= FLUENCY_MIN_PER_DAY);
  return [
    part('acertos', recent.filter((e) => e.correct && isWithinTime(e)).length, FLUENCY_MIN_CORRECT),
    part('dias', fullDays.length, FLUENCY_MIN_DAYS),
    part('itens_diferentes', new Set(recent.map((e) => e.itemId)).size, FLUENCY_MIN_DISTINCT_ITEMS),
  ];
};

const CATEGORIES = Object.entries(PROBLEM_ROUND) as [ItemCategory, number][];

// As partes da rodada `roundId`: nenhuma feita sem rodada, ou se uma solução foi vista nela.
function roundParts(exercises: readonly Exercise[], roundId: string | null): ProofPart[] {
  const round =
    roundId === null
      ? []
      : exercises.filter((e) => e.roundId === roundId && e.dimension === 'problemas');
  // Ver uma solução invalida a rodada inteira.
  const valid = round.every(isValid) ? round : [];
  // Inédito = primeira tentativa no item em todo o histórico, dentro ou fora da rodada.
  const fresh = valid.filter((e) => exercises.find((other) => other.itemId === e.itemId) === e);
  const perCategory = countBy(fresh.map((e) => e.category));
  const hits = fresh.filter((e) => e.correct);
  return [
    ...CATEGORIES.map(([category, size]) =>
      part(category, perCategory.get(category) ?? 0, size, true),
    ),
    part('acertos', hits.length, PROBLEM_MIN_CORRECT),
    flag(
      'transferencia_certa',
      hits.some((e) => e.category === 'transferencia'),
    ),
  ];
}

// Olha a rodada da tentativa mais recente: é a única que ela pode completar.
const problems: Criterion = (exercises) => roundParts(exercises, exercises.at(-1)?.roundId ?? null);

const RUBRIC_MINIMUMS = Object.entries(EXPLAIN_MIN_SCORES) as [RubricCriterion, number][];

// A Explicação avaliada que mais chega perto: mais critérios no mínimo, depois a maior soma.
// Se alguma cumpre os dois, a escolhida também cumpre.
const explanation: Criterion = (exercises) => {
  const scored = exercises.flatMap((e) => {
    if (!isValid(e) || e.dimension !== 'explicacao' || e.rubric === null) return [];
    const { rubric } = e;
    return [
      {
        minimums: RUBRIC_MINIMUMS.filter(([criterion, min]) => rubric[criterion] >= min).length,
        total: RUBRIC_MINIMUMS.reduce((sum, [criterion]) => sum + rubric[criterion], 0),
      },
    ];
  });
  const best = scored.reduce(
    (a, b) => (b.minimums > a.minimums || (b.minimums === a.minimums && b.total > a.total) ? b : a),
    { minimums: 0, total: 0 },
  );
  return [
    part('nota', best.total, EXPLAIN_MIN_TOTAL),
    part('minimos', best.minimums, RUBRIC_MINIMUMS.length),
  ];
};

const CRITERIA: Record<ProofKind, Criterion> = {
  conceitual: concept,
  fluencia: fluency,
  problemas: problems,
  autonomia: autonomy,
  explicacao: explanation,
};

// Os exercícios até `now`, com o dia da tentativa no fuso.
function exercisesOf(history: ReviewHistory, now: ISODate, timezone: string): Exercise[] {
  const dayOf = attemptDays(timezone);
  return history
    .filter((entry) => entry.kind !== 'cartao' && Date.parse(entry.at) <= Date.parse(now))
    .map((entry) => ({ ...entry, day: dayOf(entry) }));
}

/**
 * As provas que o histórico conquistou e o Ofício ainda não tem, cada uma com a
 * tentativa que completou o critério. Essa tentativa pode ser um erro, e um erro
 * posterior não desfaz a prova (D-085).
 *
 * `history` é de um Ofício só, em ordem de data e, no empate, de ID. Para
 * recalcular do zero, passe o Ofício com `proofs: []`. Quem monta o histórico
 * deixa `rubric: null` na nota posterior a `now`.
 */
export function evaluateProofs(
  skill: Pick<SkillState, 'notApplicable'> & { proofs: readonly Pick<Proof, 'kind'>[] },
  history: ReviewHistory,
  now: ISODate,
  timezone: string,
): EarnedProof[] {
  const exercises = exercisesOf(history, now, timezone);
  return applicableDimensions(skill)
    .filter((kind) => !skill.proofs.some((proof) => proof.kind === kind))
    .flatMap((kind) => {
      const completing = exercises.find((_, i) => isMet(CRITERIA[kind](exercises.slice(0, i + 1))));
      return completing === undefined ? [] : [{ kind, reviewLogId: completing.reviewLogId }];
    });
}

/** O progresso de uma dimensão que se aplica ao Ofício (ATL-241). */
export interface DimensionProgress {
  dimension: ProofKind;
  proven: boolean; // prova gravada; um erro depois não a desfaz (D-085)
  parts: ProofPart[]; // vazio quando provada
  awaitingGrade: number; // Explicações válidas ainda sem nota da Jane; 0 nas outras
}

// A barra da Resolução olha a rodada mais recente entre as tentativas de problema, como
// `problemRound`: um exercício de outra dimensão no meio não a zera. Rodada fechada sem a
// prova (5 respondidos em qualquer composição, ou uma solução vista) já não completa: a
// próxima começa do zero.
function currentRoundParts(exercises: readonly Exercise[]): ProofPart[] {
  const latest = exercises.findLast((e) => e.dimension === 'problemas' && e.roundId !== null);
  const parts = roundParts(exercises, latest?.roundId ?? null);
  // Fechada como em `problemRound`: os 5 respondidos, em qualquer composição.
  const answered = parts.filter((p) => p.exact).reduce((sum, { done }) => sum + done, 0);
  const size = CATEGORIES.reduce((sum, [, n]) => sum + n, 0);
  return answered >= size && !isMet(parts) ? roundParts(exercises, null) : parts;
}

/**
 * Quanto já foi feito e quanto falta em cada dimensão que se aplica (as barras do Praticar,
 * `docs/05-atelie.md`), com a mesma conta dos critérios de prova: a barra cheia na dimensão
 * que falta é a prova que `evaluateProofs` conquista. A dimensão já provada volta como
 * provada, sem conta. `history` e `now` como em `evaluateProofs`.
 */
export function proofProgress(
  skill: Pick<SkillState, 'notApplicable'> & { proofs: readonly Pick<Proof, 'kind'>[] },
  history: ReviewHistory,
  now: ISODate,
  timezone: string,
): DimensionProgress[] {
  const exercises = exercisesOf(history, now, timezone);
  return applicableDimensions(skill).map((dimension) => {
    if (skill.proofs.some((proof) => proof.kind === dimension)) {
      return { dimension, proven: true, parts: [], awaitingGrade: 0 };
    }
    const parts =
      dimension === 'problemas' ? currentRoundParts(exercises) : CRITERIA[dimension](exercises);
    const awaitingGrade =
      dimension === 'explicacao'
        ? exercises.filter((e) => isValid(e) && e.dimension === 'explicacao' && e.rubric === null)
            .length
        : 0;
    return { dimension, proven: false, parts, awaitingGrade };
  });
}

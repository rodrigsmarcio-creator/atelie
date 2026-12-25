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

// Diz se o critério está cumprido com as tentativas feitas até ali.
type Criterion = (exercises: readonly Exercise[]) => boolean;

const isValid = (exercise: Exercise) => !exercise.viewedSolution;

function countBy<T>(values: readonly T[]): Map<T, number> {
  const counts = new Map<T, number>();
  for (const value of values) counts.set(value, (counts.get(value) ?? 0) + 1);
  return counts;
}

const autonomy: Criterion = (exercises) =>
  exercises.some(
    (e) =>
      isValid(e) &&
      e.correct &&
      (e.answerMs >= FAST_ANSWER_MS || e.reasoningChars >= REASONING_MIN_CHARS),
  );

// Só contam as evidências cujo último registro é acerto; os dias saem dos acertos delas.
const concept: Criterion = (exercises) => {
  const attempts = exercises.filter((e) => isValid(e) && e.dimension === 'conceitual');
  const lastByEvidence = new Map(attempts.map((e) => [e.evidence, e.correct]));
  const hits = attempts.filter((e) => e.correct && lastByEvidence.get(e.evidence) === true);
  const evidences = new Set<ItemEvidence>();
  for (const { evidence } of hits) if (evidence !== null) evidences.add(evidence);
  return (
    evidences.size >= CONCEPT_MIN_EVIDENCES &&
    evidences.has('discriminacao') &&
    new Set(hits.map((e) => e.day)).size >= CONCEPT_MIN_DAYS
  );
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
  return (
    recent.filter((e) => e.correct && isWithinTime(e)).length >= FLUENCY_MIN_CORRECT &&
    fullDays.length >= FLUENCY_MIN_DAYS &&
    new Set(recent.map((e) => e.itemId)).size >= FLUENCY_MIN_DISTINCT_ITEMS
  );
};

// Olha a rodada da tentativa mais recente: é a única que ela pode completar.
const problems: Criterion = (exercises) => {
  const roundId = exercises.at(-1)?.roundId ?? null;
  if (roundId === null) return false;
  const round = exercises.filter((e) => e.roundId === roundId && e.dimension === 'problemas');
  if (!round.every(isValid)) return false; // ver uma solução invalida a rodada inteira

  // Inédito = primeira tentativa no item em todo o histórico, dentro ou fora da rodada.
  const fresh = round.filter((e) => exercises.find((other) => other.itemId === e.itemId) === e);
  const perCategory = countBy(fresh.map((e) => e.category));
  const categories = Object.entries(PROBLEM_ROUND) as [ItemCategory, number][];
  const hits = fresh.filter((e) => e.correct);
  return (
    categories.every(([category, size]) => perCategory.get(category) === size) &&
    hits.length >= PROBLEM_MIN_CORRECT &&
    hits.some((e) => e.category === 'transferencia')
  );
};

const explanation: Criterion = (exercises) =>
  exercises.some((e) => {
    if (!isValid(e) || e.dimension !== 'explicacao' || e.rubric === null) return false;
    const { rubric } = e;
    const minimums = Object.entries(EXPLAIN_MIN_SCORES) as [RubricCriterion, number][];
    const total = minimums.reduce((sum, [criterion]) => sum + rubric[criterion], 0);
    return (
      total >= EXPLAIN_MIN_TOTAL && minimums.every(([criterion, min]) => rubric[criterion] >= min)
    );
  });

const CRITERIA: Record<ProofKind, Criterion> = {
  conceitual: concept,
  fluencia: fluency,
  problemas: problems,
  autonomia: autonomy,
  explicacao: explanation,
};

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
  const dayOf = attemptDays(timezone);
  const exercises: Exercise[] = history
    .filter((entry) => entry.kind !== 'cartao' && Date.parse(entry.at) <= Date.parse(now))
    .map((entry) => ({ ...entry, day: dayOf(entry) }));

  return applicableDimensions(skill)
    .filter((kind) => !skill.proofs.some((proof) => proof.kind === kind))
    .flatMap((kind) => {
      const completing = exercises.find((_, i) => CRITERIA[kind](exercises.slice(0, i + 1)));
      return completing === undefined ? [] : [{ kind, reviewLogId: completing.reviewLogId }];
    });
}

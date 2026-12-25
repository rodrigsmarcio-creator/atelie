import { attemptDays, type TimedAttempt } from '../calendar';
import {
  CARD_WRITTEN_MIN_CHARS,
  LEVEL_COST_STEP,
  XP_CARD_TRY_1,
  XP_CARD_TRY_2,
  XP_CARD_TRY_3,
  XP_CARD_WRITTEN,
  XP_CORRECT,
  XP_PROOF_BONUS,
} from '../params';
import type { Attempt, ISODate, Level } from '../types';

// XP e nível (docs/03-gregor.md, seção 7). Sem base científica: hipótese de produto (D-021).

type ScoredAttempt = Pick<
  Attempt,
  'kind' | 'correct' | 'viewedSolution' | 'cardTry' | 'writtenChars' | 'proofsEarned'
>;

const XP_BY_TRY = { 1: XP_CARD_TRY_1, 2: XP_CARD_TRY_2, 3: XP_CARD_TRY_3 } as const;

// Nunca pela nota que o Márcio se dá (D-043). Sem alternativas (`cardTry` nulo) não há como
// corrigir: vale ter escrito o mínimo, e `correct` não decide.
function cardXp({ cardTry, correct, writtenChars }: ScoredAttempt): number {
  if (cardTry === null) return writtenChars >= CARD_WRITTEN_MIN_CHARS ? XP_CARD_WRITTEN : 0;
  return correct ? XP_BY_TRY[cardTry] : 0;
}

type Hit = Pick<Attempt, 'itemId' | 'at' | 'openedAt' | 'kind' | 'correct' | 'viewedSolution'>;

// Cartão tem tabela própria e fica fora da regra de um acerto por dia.
const isExerciseHit = (attempt: Hit) =>
  attempt.kind === 'exercicio' && attempt.correct === true && !attempt.viewedSolution;

/**
 * O item já tinha um acerto neste dia do usuário, enviado antes desta tentativa (D-106). O dia
 * é o da tentativa (`attemptDays`, D-126).
 */
export function isRepeatedHit(
  attempt: Pick<Attempt, 'itemId'> & TimedAttempt,
  history: readonly Hit[],
  timezone: string,
): boolean {
  const dayOf = attemptDays(timezone);
  return history.some(
    (other) =>
      other.itemId === attempt.itemId &&
      isExerciseHit(other) &&
      Date.parse(other.at) < Date.parse(attempt.at) &&
      dayOf(other) === dayOf(attempt),
  );
}

/**
 * O XP de uma tentativa. Solução vista não dá nada (C-05). O erro que completa uma prova dá
 * só o bônus dela (D-088), e a Explicação aprovada também, porque o app não a corrige (D-100).
 * Com `repeated`, o exercício já acertado no dia não paga o acerto de novo (D-106).
 */
export function xpOf(attempt: ScoredAttempt, repeated = false): number {
  if (attempt.viewedSolution) return 0;
  if (attempt.kind === 'cartao') return cardXp(attempt);
  const hit = attempt.correct && !repeated ? XP_CORRECT : 0;
  return hit + attempt.proofsEarned.length * XP_PROOF_BONUS;
}

/**
 * A soma até `now`: tentativa enviada depois não conta, como na ofensiva (D-095, D-096). O
 * acerto paga uma vez por item e dia da tentativa (`attemptDays`, D-106, D-126).
 */
export function totalXp(
  attempts: readonly (ScoredAttempt & Pick<Attempt, 'itemId'> & TimedAttempt)[],
  now: ISODate,
  timezone: string,
): number {
  const dayOf = attemptDays(timezone);
  const paid = new Set<string>(); // item e dia que já pagaram o acerto
  return attempts
    .filter(({ at }) => Date.parse(at) <= Date.parse(now))
    .sort((a, b) => Date.parse(a.at) - Date.parse(b.at))
    .reduce((sum, attempt) => {
      const key = `${attempt.itemId} ${dayOf(attempt)}`;
      const gained = xpOf(attempt, paid.has(key));
      if (isExerciseHit(attempt)) paid.add(key);
      return sum + gained;
    }, 0);
}

/** Subir do nível n para o n + 1 custa n × LEVEL_COST_STEP (D-038). Começa no nível 1. */
export function level(total: number): Level {
  let current = 1;
  let xpInLevel = total;
  while (xpInLevel >= current * LEVEL_COST_STEP) {
    xpInLevel -= current * LEVEL_COST_STEP;
    current += 1;
  }
  return { level: current, xpInLevel, xpToNext: current * LEVEL_COST_STEP - xpInLevel };
}

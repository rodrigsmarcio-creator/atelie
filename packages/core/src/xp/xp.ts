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

/**
 * O XP de uma tentativa. Solução vista não dá nada (C-05). O erro que completa uma prova dá
 * só o bônus dela (D-088), e a Explicação aprovada também, porque o app não a corrige (D-100).
 */
export function xpOf(attempt: ScoredAttempt): number {
  if (attempt.viewedSolution) return 0;
  if (attempt.kind === 'cartao') return cardXp(attempt);
  return (attempt.correct ? XP_CORRECT : 0) + attempt.proofsEarned.length * XP_PROOF_BONUS;
}

/** A soma até `now`: tentativa posterior não conta, como na ofensiva (D-095, D-096). */
export function totalXp(
  attempts: readonly (ScoredAttempt & Pick<Attempt, 'at'>)[],
  now: ISODate,
): number {
  return attempts
    .filter(({ at }) => Date.parse(at) <= Date.parse(now))
    .reduce((sum, attempt) => sum + xpOf(attempt), 0);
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

import {
  CARD_GRADE_CAP_BY_TRY,
  CARD_GRADE_CAP_EXHAUSTED,
  QUESTION_GRADE_CORRECT,
  QUESTION_GRADE_WRONG,
  RETENTION_TARGET,
} from '../params';
import { provenDimensions } from '../mastery/mastery';
import type { Attempt, Grade, ISODate, MemoryItem, SkillState } from '../types';
import { retrievability } from './fsrs-adapter';

// Nota de cada tentativa e revisão do Ofício (docs/03-gregor.md, seções 3 e 7).

type GradedAttempt = Pick<Attempt, 'kind' | 'correct' | 'viewedSolution' | 'grade' | 'cardTry'>;

// O teto vem do resultado, não do que o Márcio achou (D-043). Sem alternativas
// (`cardTry` nulo) não há como corrigir, então não há teto.
function gradeCap({ correct, cardTry }: GradedAttempt): Grade {
  if (cardTry === null) return 4;
  return correct
    ? (CARD_GRADE_CAP_BY_TRY[cardTry - 1] ?? CARD_GRADE_CAP_EXHAUSTED)
    : CARD_GRADE_CAP_EXHAUSTED;
}

/**
 * A nota que a tentativa vale para o FSRS; `null` é "não agenda revisão": solução
 * vista (C-05), cartão sem nota (D-090) ou Explicação, que o app não corrige (D-100).
 */
export function gradeOf(attempt: GradedAttempt): Grade | null {
  if (attempt.viewedSolution) return null;
  if (attempt.kind === 'exercicio') {
    if (attempt.correct === null) return null;
    return attempt.correct ? QUESTION_GRADE_CORRECT : QUESTION_GRADE_WRONG;
  }
  if (attempt.grade === null) return null;
  return Math.min(attempt.grade, gradeCap(attempt)) as Grade;
}

/**
 * O marcador "Precisa revisar": a recuperabilidade média dos itens do Ofício com
 * cartão está abaixo da meta. Só em Ofício com prova que se aplica (D-083); nunca tira prova.
 */
export function needsReview(
  skill: Pick<SkillState, 'id' | 'proofs' | 'notApplicable'>,
  memory: readonly MemoryItem[],
  now: ISODate,
  timezone: string,
): boolean {
  if (provenDimensions(skill).length === 0) return false;
  const values = memory.flatMap((item) =>
    item.skillId === skill.id && item.card !== null
      ? [retrievability(item.card, now, timezone)]
      : [],
  );
  if (values.length === 0) return false;
  return values.reduce((sum, value) => sum + value, 0) / values.length < RETENTION_TARGET;
}

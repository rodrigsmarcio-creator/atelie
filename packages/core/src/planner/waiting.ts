import { applicableDimensions, DIMENSION_NAMES, provenDimensions } from '../mastery/mastery';
import type {
  Attempt,
  ProofKind,
  SkillState,
  StateSnapshot,
  WaitCause,
  WaitingSkill,
} from '../types';
import { problemRound } from './round';

// Ofício aguardando (docs/03-gregor.md, seção 5; D-119): candidato ao bloco 2 que não tem
// nada que o aluno possa fazer nele hoje. É marca da sessão, não estado da Árvore.

export type StalledDimensions = Partial<Record<ProofKind, { cause: WaitCause; reason: string[] }>>;

/**
 * A Explicação que conta para a espera: a tentativa de Explicação mais recente do Ofício
 * sem solução vista. Todas as tentativas do snapshot valem, sem filtrar por `now`, como na
 * rodada de problemas. Se ela não espera a nota (foi reprovada), o aluno pode tentar de novo.
 */
function latestExplanation(skill: SkillState, { attempts }: StateSnapshot): Attempt | undefined {
  return attempts.findLast(
    (attempt) =>
      attempt.skillId === skill.id &&
      attempt.kind === 'exercicio' &&
      attempt.correct === null && // a Explicação (D-100)
      !attempt.viewedSolution,
  );
}

function missingDimensions(skill: SkillState): ProofKind[] {
  const proven = provenDimensions(skill);
  return applicableDimensions(skill).filter((kind) => !proven.includes(kind));
}

/**
 * As dimensões que faltam provar e que o aluno não consegue avançar hoje: a Explicação que
 * espera a nota da Jane e a Resolução de problemas sem problemas inéditos para uma rodada.
 * As outras dimensões nunca param: dá para praticar repetindo itens.
 */
export function stalledDimensions(skill: SkillState, state: StateSnapshot): StalledDimensions {
  const missing = missingDimensions(skill);
  const stalled: StalledDimensions = {};
  if (missing.includes('problemas')) {
    const round = problemRound(skill, state);
    if (round.itemIds.length === 0) {
      stalled.problemas = {
        cause: 'sem_problemas',
        reason: [`${DIMENSION_NAMES.problemas}: sem problemas novos`, ...round.reason],
      };
    }
  }
  if (missing.includes('explicacao') && latestExplanation(skill, state)?.awaitingGrade === true) {
    stalled.explicacao = {
      cause: 'nota_da_jane',
      reason: [`${DIMENSION_NAMES.explicacao}: esperando a nota da Jane`],
    };
  }
  return stalled;
}

export interface WaitCheck {
  waiting: WaitingSkill | null; // null = o Ofício tem o que fazer hoje
  notes: string[]; // as dimensões paradas, para o motivo do Ofício que fica no bloco
}

/** Aguardando quando todas as dimensões que faltam estão paradas. */
export function checkWaiting(skill: SkillState, state: StateSnapshot): WaitCheck {
  const missing = missingDimensions(skill);
  const stalled = stalledDimensions(skill, state);
  const entries = missing.flatMap((kind) => {
    const stall = stalled[kind];
    return stall === undefined ? [] : [stall];
  });
  const notes = entries.flatMap((stall) => stall.reason);
  if (missing.length === 0 || entries.length < missing.length) return { waiting: null, notes };
  return {
    waiting: {
      skillId: skill.id,
      causes: entries.map((stall) => stall.cause),
      since:
        stalled.explicacao === undefined ? null : (latestExplanation(skill, state)?.at ?? null),
      reason: notes,
    },
    notes,
  };
}

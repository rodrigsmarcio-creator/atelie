import { applicableDimensions, DIMENSION_NAMES, provenDimensions } from '../mastery/mastery';
import { FLUENCY_MIN_DISTINCT_ITEMS } from '../params';
import type {
  Attempt,
  MemoryItem,
  ProofKind,
  SkillState,
  StateSnapshot,
  WaitCause,
  WaitingSkill,
} from '../types';
import { plural } from './order';
import { problemRound } from './round';

// Ofício aguardando (docs/03-gregor.md, seção 5; D-119): candidato ao bloco 2 que não tem
// nada que o aluno possa fazer nele hoje. É marca da sessão, não estado da Árvore.

// `lacking`: quantos itens de Fluência faltam para a prova (D-121); `null` nas outras causas.
export type StalledDimensions = Partial<
  Record<ProofKind, { cause: WaitCause; lacking: number | null; reason: string[] }>
>;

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

/**
 * Os itens de Fluência do Ofício no banco de questões de hoje (`state.memory` só traz os
 * ativos). A prova conta o histórico inteiro, com itens já arquivados; aqui só os ativos.
 */
export function activeFluencyItems(skill: SkillState, { memory }: StateSnapshot): MemoryItem[] {
  return memory.filter((item) => item.skillId === skill.id && item.dimension === 'fluencia');
}

/** As dimensões que se aplicam e ainda não foram provadas, na ordem canônica. */
export function missingDimensions(skill: SkillState): ProofKind[] {
  const proven = provenDimensions(skill);
  return applicableDimensions(skill).filter((kind) => !proven.includes(kind));
}

/**
 * As dimensões que faltam provar e que o aluno não consegue avançar hoje: a Fluência com
 * menos itens ativos que os diferentes que a prova pede (D-121), a Resolução de problemas sem
 * problemas inéditos para uma rodada e a Explicação que espera a nota da Jane. A Compreensão
 * conceitual e a Autonomia nunca param: dá para praticar repetindo itens.
 */
export function stalledDimensions(skill: SkillState, state: StateSnapshot): StalledDimensions {
  const missing = missingDimensions(skill);
  const stalled: StalledDimensions = {};
  if (missing.includes('fluencia')) {
    const lacking = FLUENCY_MIN_DISTINCT_ITEMS - activeFluencyItems(skill, state).length;
    if (lacking > 0) {
      stalled.fluencia = {
        cause: 'sem_exercicios',
        lacking,
        reason: [
          `${DIMENSION_NAMES.fluencia}: sem exercícios diferentes para a prova`,
          `${lacking === 1 ? 'falta' : 'faltam'} ${plural(lacking, 'exercício', 'exercícios')} de Fluência: peça à Jane`,
        ],
      };
    }
  }
  if (missing.includes('problemas')) {
    const round = problemRound(skill, state);
    if (round.itemIds.length === 0) {
      stalled.problemas = {
        cause: 'sem_problemas',
        lacking: null,
        // Depois do título, o motivo da rodada: o que falta, por categoria.
        reason: [`${DIMENSION_NAMES.problemas}: sem problemas novos`, ...round.reason],
      };
    }
  }
  if (missing.includes('explicacao') && latestExplanation(skill, state)?.awaitingGrade === true) {
    stalled.explicacao = {
      cause: 'nota_da_jane',
      lacking: null,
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

import { DIMENSION_NAMES } from '../mastery/mastery';
import type { ContentNeed, MemoryItem, ProofKind, SkillState, StateSnapshot } from '../types';
import { newMaterialCandidates, orderNewMaterial, plural } from './order';
import { checkWaiting, missingDimensions, stalledDimensions } from './waiting';

// O que pedir à Jane (docs/03-gregor.md, seção 5; D-136): cada candidato ao bloco 2 com uma
// dimensão que falta parada por falta de conteúdo, aguardando ou não. Só avisa: quem decide se
// o Ofício sai do bloco 2 continua sendo `checkWaiting` (D-119).

type Need = ContentNeed['needs'][number];

// Os itens ativos que servem a cada dimensão. A Autonomia vem de qualquer exercício que não
// seja a Explicação; cartão nunca prova (D-037).
const servesDimension: Partial<Record<ProofKind, (item: MemoryItem) => boolean>> = {
  conceitual: (item) => item.dimension === 'conceitual',
  autonomia: (item) => item.kind !== 'cartao' && item.dimension !== 'explicacao',
  explicacao: (item) => item.dimension === 'explicacao',
};

const NO_ITEMS: Partial<Record<ProofKind, string>> = {
  conceitual: `sem exercícios de ${DIMENSION_NAMES.conceitual}`,
  autonomia: `sem exercícios para a ${DIMENSION_NAMES.autonomia} (fora da Explicação)`,
  explicacao: `sem exercícios de ${DIMENSION_NAMES.explicacao}`,
};

function needsOf(skill: SkillState, state: StateSnapshot): Need[] {
  const stalled = stalledDimensions(skill, state);
  const own = state.memory.filter((item) => item.skillId === skill.id);
  return missingDimensions(skill).flatMap((dimension): Need[] => {
    const stall = stalled[dimension];
    // A causa específica vence `sem_itens`; a nota da Jane vai no aviso das Explicações.
    if (stall?.cause === 'sem_exercicios') {
      const lacking = stall.lacking ?? 0;
      return [
        {
          dimension,
          cause: 'sem_exercicios',
          lacking,
          reason: `${lacking === 1 ? 'falta' : 'faltam'} ${plural(lacking, 'exercício diferente', 'exercícios diferentes')} de ${DIMENSION_NAMES.fluencia}`,
        },
      ];
    }
    if (stall?.cause === 'sem_problemas') {
      // Depois do título vem o motivo da rodada: o que falta, por categoria.
      const reason = stall.reason.slice(1).join('; ');
      return [{ dimension, cause: 'sem_problemas', lacking: null, reason }];
    }
    if (stall !== undefined) return [];
    const serves = servesDimension[dimension];
    const reason = NO_ITEMS[dimension];
    if (serves === undefined || reason === undefined || own.some(serves)) return [];
    return [{ dimension, cause: 'sem_itens', lacking: null, reason }];
  });
}

/**
 * Um pedido por candidato com algo a pedir: os aguardando na ordem de `DaySession.waiting`,
 * depois os outros na ordem do bloco 2 (seção 4). Não olha o plano escolhido: falta conteúdo
 * de qualquer jeito.
 */
export function contentNeeds(state: StateSnapshot): ContentNeed[] {
  const checked = newMaterialCandidates(state).map((skill) => ({
    skill,
    waiting: checkWaiting(skill, state).waiting !== null,
  }));
  const ordered = (waiting: boolean) =>
    orderNewMaterial(
      checked.filter((entry) => entry.waiting === waiting).map(({ skill }) => skill),
      state,
    ).map(({ skill }) => ({ skill, waiting }));
  return [...ordered(true), ...ordered(false)].flatMap(({ skill, waiting }) => {
    const needs = needsOf(skill, state);
    return needs.length === 0 ? [] : [{ skillId: skill.id, waiting, needs }];
  });
}

import type { SkillState, SkillStatus, StateSnapshot, ULID } from '../types';
import { applicableDimensions, provenDimensions } from './mastery';
import { skillStatus } from './status';

// Domínio geral e por matéria, para o Painel e a Ficha (ATL-243, D-041, D-148).

export interface MasteryGroup {
  skills: number;
  byStatus: Record<SkillStatus, number>; // quantos Ofícios em cada estado
  proven: number; // dimensões provadas, somando os Ofícios
  applicable: number; // dimensões que se aplicam, somando os Ofícios
  percent: number | null; // ⌊100 × proven ÷ applicable⌋; null sem Ofício
}

export interface MasterySummary {
  overall: MasteryGroup; // só as matérias ativas
  subjects: (MasteryGroup & { subjectId: ULID; archived: boolean })[];
}

function groupOf(skills: readonly SkillState[], all: readonly SkillState[]): MasteryGroup {
  const byStatus: Record<SkillStatus, number> = {
    bloqueado: 0,
    disponivel: 0,
    em_pratica: 0,
    liberado: 0,
    dominado: 0,
  };
  let proven = 0;
  let applicable = 0;
  for (const skill of skills) {
    byStatus[skillStatus(skill, all).status]++;
    proven += provenDimensions(skill).length;
    applicable += applicableDimensions(skill).length;
  }
  return {
    skills: skills.length,
    byStatus,
    proven,
    applicable,
    // O domínio do Ofício é provadas ÷ que se aplicam, arredondado para baixo (D-041); na
    // matéria, a mesma conta com as somas: um Ofício de 2 dimensões pesa menos que um de 5.
    percent: applicable === 0 ? null : Math.floor((100 * proven) / applicable),
  };
}

/**
 * O domínio por matéria e o geral. A matéria arquivada aparece marcada e fica fora do geral;
 * os estados usam todos os Ofícios, porque o pré-requisito pode estar em outra matéria.
 */
export function masterySummary(state: Pick<StateSnapshot, 'skills' | 'subjects'>): MasterySummary {
  const archived = new Set(state.subjects.filter((s) => s.archived).map((s) => s.id));
  const ofSubject = (id: ULID) => state.skills.filter((skill) => skill.subjectId === id);
  return {
    overall: groupOf(
      state.skills.filter((skill) => !archived.has(skill.subjectId)),
      state.skills,
    ),
    subjects: state.subjects.map((subject) => ({
      subjectId: subject.id,
      archived: subject.archived,
      ...groupOf(ofSubject(subject.id), state.skills),
    })),
  };
}

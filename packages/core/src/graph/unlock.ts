import { provenDimensions } from '../mastery/mastery';
import { UNLOCK_MIN_DIMENSIONS } from '../params';
import type { SkillState } from '../types';

// Desbloqueio por pré-requisito (docs/03-gregor.md, seção 2; C-14).

/**
 * O Ofício tem as provas que abrem os dependentes: 2 dimensões, uma delas a
 * Compreensão conceitual (D-043). Olha as provas, não o estado dele (D-084).
 */
export function opensDependents(skill: SkillState): boolean {
  const proven = provenDimensions(skill);
  return proven.length >= UNLOCK_MIN_DIMENSIONS && proven.includes('conceitual');
}

/** Os pré-requisitos que ainda não abrem este Ofício. `all` = Ofícios de todas as matérias. */
export function pendingPrereqs(skill: SkillState, all: readonly SkillState[]): SkillState[] {
  return skill.prereqIds
    .map((id) => {
      const prereq = all.find((candidate) => candidate.id === id);
      if (prereq === undefined) {
        throw new Error(`Pré-requisito ${id} do Ofício "${skill.name}" não está na lista recebida`);
      }
      return prereq;
    })
    .filter((prereq) => !opensDependents(prereq));
}

export function isUnlocked(skill: SkillState, all: readonly SkillState[]): boolean {
  return pendingPrereqs(skill, all).length === 0;
}

/** Quantos Ofícios dependem diretamente deste. */
export function unlocksCount(skill: SkillState, all: readonly SkillState[]): number {
  return all.filter((other) => other.prereqIds.includes(skill.id)).length;
}

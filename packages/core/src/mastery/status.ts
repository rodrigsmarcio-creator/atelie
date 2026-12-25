import { opensDependents, pendingPrereqs } from '../graph/unlock';
import { UNLOCK_MIN_DIMENSIONS } from '../params';
import type { SkillState, SkillStatusResult } from '../types';
import { applicableDimensions, provenDimensions } from './mastery';

/**
 * Estado do Ofício (docs/03-gregor.md, seção 1). Bloqueado vem primeiro, mesmo
 * com provas (D-084). `all` = Ofícios de todas as matérias.
 */
export function skillStatus(skill: SkillState, all: readonly SkillState[]): SkillStatusResult {
  const pending = pendingPrereqs(skill, all);
  if (pending.length > 0) {
    const names = pending.map((prereq) => prereq.name).join(', ');
    return { status: 'bloqueado', reason: [`falta liberar o pré-requisito: ${names}`] };
  }

  const proven = provenDimensions(skill);
  const applicable = applicableDimensions(skill);
  const progress = `${proven.length} de ${applicable.length} dimensões provadas`;

  if (proven.length === 0) {
    const open = skill.prereqIds.length === 0 ? 'sem pré-requisitos' : 'pré-requisitos cumpridos';
    return { status: 'disponivel', reason: [open, progress] };
  }
  if (proven.length === applicable.length) return { status: 'dominado', reason: [progress] };
  if (opensDependents(skill)) return { status: 'liberado', reason: [progress] };

  // Com só 2 dimensões que se aplicam, a próxima prova já leva a Dominado.
  const goal = applicable.length > UNLOCK_MIN_DIMENSIONS ? 'liberar' : 'dominar';
  const missing = proven.includes('conceitual')
    ? `para ${goal}, falta chegar a ${UNLOCK_MIN_DIMENSIONS} dimensões`
    : `para ${goal}, falta a Compreensão conceitual`;
  return { status: 'em_pratica', reason: [progress, missing] };
}

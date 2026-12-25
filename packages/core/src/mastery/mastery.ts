import { DAY_MS } from '../calendar';
import { ERROR_PENALTY_EACH, ERROR_PENALTY_MAX, ERROR_WINDOW_DAYS } from '../params';
import type { ISODate, Mastery, ProofKind, SkillState } from '../types';

// Domínio e confiança de um Ofício (docs/03-gregor.md, seção 1; C-01, C-15, C-18).

// As 5 dimensões, na ordem em que o doc as apresenta, com o nome que aparece na tela.
export const DIMENSION_NAMES: Record<ProofKind, string> = {
  conceitual: 'Compreensão conceitual',
  fluencia: 'Fluência procedimental',
  problemas: 'Resolução de problemas',
  autonomia: 'Autonomia',
  explicacao: 'Explicação',
};
const ALL_DIMENSIONS = Object.keys(DIMENSION_NAMES) as ProofKind[];

/** As dimensões que contam para o Ofício: as 5, menos as marcadas "não se aplica" (D-043). */
export function applicableDimensions(skill: Pick<SkillState, 'notApplicable'>): ProofKind[] {
  const excluded: readonly ProofKind[] = skill.notApplicable;
  return ALL_DIMENSIONS.filter((kind) => !excluded.includes(kind));
}

/** As dimensões já provadas, entre as que se aplicam. Cada uma conta uma vez. */
export function provenDimensions(skill: Pick<SkillState, 'proofs' | 'notApplicable'>): ProofKind[] {
  return applicableDimensions(skill).filter((kind) => skill.proofs.some((p) => p.kind === kind));
}

/** Aconteceu até `now`, há menos de ERROR_WINDOW_DAYS × 24 horas (D-083). */
export function isRecentError(at: ISODate, now: ISODate): boolean {
  const age = Date.parse(now) - Date.parse(at);
  return age >= 0 && age < ERROR_WINDOW_DAYS * DAY_MS;
}

export function countRecentErrors(errors: readonly ISODate[], now: ISODate): number {
  return errors.filter((at) => isRecentError(at, now)).length;
}

/** O erro recente baixa a confiança, nunca as dimensões provadas (D-022, D-038). */
export function mastery(skill: SkillState, now: ISODate): Mastery {
  const applicable = applicableDimensions(skill);
  const proven = provenDimensions(skill);
  const missing = applicable.filter((kind) => !proven.includes(kind));
  const recentErrors = countRecentErrors(skill.errors, now);
  const penalty = Math.min(ERROR_PENALTY_MAX, recentErrors * ERROR_PENALTY_EACH);

  const reason = [`${proven.length} de ${applicable.length} dimensões provadas`];
  if (missing.length > 0) {
    reason.push(`falta provar: ${missing.map((kind) => DIMENSION_NAMES[kind]).join(', ')}`);
  }
  if (recentErrors > 0) {
    const errors = recentErrors === 1 ? '1 erro' : `${recentErrors} erros`;
    reason.push(`confiança reduzida por ${errors} nos últimos ${ERROR_WINDOW_DAYS} dias`);
  }

  return {
    dimensions: proven.length,
    applicable: applicable.length,
    confidence: (proven.length / applicable.length) * (1 - penalty),
    missing,
    reason,
  };
}

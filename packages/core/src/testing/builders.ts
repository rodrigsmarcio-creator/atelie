import type { ISODate, ProofKind, SkillState } from '../types';

// Montagem de estados para os testes do core. Fora do `index.ts`.

export const NOW: ISODate = '2026-12-15T15:00:00.000Z';

export const ALL_PROOFS: ProofKind[] = [
  'conceitual',
  'fluencia',
  'problemas',
  'autonomia',
  'explicacao',
];

/** Um Ofício sem histórico; `proofs` recebe só os tipos de prova conquistados. */
export function makeSkill(
  overrides: Partial<Omit<SkillState, 'proofs'>> & { proofs?: readonly ProofKind[] } = {},
): SkillState {
  const { proofs = [], ...rest } = overrides;
  const id = rest.id ?? 'A';
  return {
    id,
    subjectId: 'materia',
    name: `Ofício ${id}`,
    depth: 1,
    prereqIds: [],
    notApplicable: [],
    errors: [],
    estimatedMinutes: 20,
    ...rest,
    proofs: proofs.map((kind) => ({ kind, at: '2026-12-01T15:00:00.000Z', itemId: 'item' })),
  };
}

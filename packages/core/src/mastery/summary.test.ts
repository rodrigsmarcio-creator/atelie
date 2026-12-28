import { describe, expect, test } from 'vitest';
import { makeSkill } from '../testing/builders';
import { masterySummary } from './summary';

// Domínio geral e por matéria (ATL-243, D-148).

const subjects = [
  { id: 'calc', weight: 100, archived: false },
  { id: 'redes', weight: 100, archived: false },
  { id: 'velha', weight: 100, archived: true },
  { id: 'vazia', weight: 100, archived: false },
];

describe('masterySummary', () => {
  const skills = [
    makeSkill({
      id: 'A',
      subjectId: 'calc',
      proofs: ['conceitual', 'fluencia', 'problemas', 'autonomia', 'explicacao'],
    }),
    // 2 dimensões que se aplicam, as 2 provadas: Dominado.
    makeSkill({
      id: 'B',
      subjectId: 'calc',
      notApplicable: ['fluencia', 'problemas', 'explicacao'],
      proofs: ['conceitual', 'autonomia'],
    }),
    makeSkill({ id: 'C', subjectId: 'calc', prereqIds: ['D'] }), // D não liberou: Bloqueado
    makeSkill({ id: 'D', subjectId: 'redes', proofs: ['autonomia'] }),
    makeSkill({ id: 'E', subjectId: 'velha', proofs: ['conceitual', 'autonomia'] }),
  ];
  const summary = masterySummary({ skills, subjects });

  test('por matéria: estados e domínio pelas somas, arredondado para baixo', () => {
    const calc = summary.subjects.find(({ subjectId }) => subjectId === 'calc');
    expect(calc).toMatchObject({
      archived: false,
      skills: 3,
      byStatus: { bloqueado: 1, disponivel: 0, em_pratica: 0, liberado: 0, dominado: 2 },
      proven: 7,
      applicable: 12,
      percent: 58, // 7 ÷ 12 = 58,3
    });
    expect(summary.subjects.find(({ subjectId }) => subjectId === 'redes')).toMatchObject({
      byStatus: { em_pratica: 1 },
      percent: 20,
    });
  });

  test('matéria sem Ofício: domínio nulo, e não divide por zero', () => {
    expect(summary.subjects.find(({ subjectId }) => subjectId === 'vazia')).toMatchObject({
      skills: 0,
      proven: 0,
      applicable: 0,
      percent: null,
    });
  });

  test('a arquivada aparece marcada e fica fora do geral', () => {
    expect(summary.subjects.find(({ subjectId }) => subjectId === 'velha')).toMatchObject({
      archived: true,
      percent: 40,
    });
    expect(summary.overall).toMatchObject({ skills: 4, proven: 8, applicable: 17, percent: 47 });
    expect(Object.values(summary.overall.byStatus).reduce((a, b) => a + b, 0)).toBe(4);
  });

  test('sem nada: geral nulo', () => {
    expect(masterySummary({ skills: [], subjects: [] })).toEqual({
      overall: {
        skills: 0,
        byStatus: { bloqueado: 0, disponivel: 0, em_pratica: 0, liberado: 0, dominado: 0 },
        proven: 0,
        applicable: 0,
        percent: null,
      },
      subjects: [],
    });
  });
});

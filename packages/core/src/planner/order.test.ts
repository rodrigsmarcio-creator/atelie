import { describe, expect, test } from 'vitest';
import { ALL_PROOFS, makeAttempt, makeSkill, makeState, NOW } from '../testing/builders';
import type { ProofKind, SkillState, StateSnapshot } from '../types';
import {
  newMaterialCandidates,
  orderCards,
  orderNewMaterial,
  orderReinforcement,
  orderReview,
} from './order';
import type { SkillQueue } from './queue';

const ids = (entries: readonly { skill: SkillState }[]) => entries.map(({ skill }) => skill.id);

const SUBJECTS = [
  { id: 'materia', weight: 60, archived: false },
  { id: 'leve', weight: 40, archived: false },
];
// Com uma tentativa, vale a ordem geral.
const withHistory = (skills: SkillState[]): StateSnapshot =>
  makeState({
    skills,
    subjects: SUBJECTS,
    attempts: [makeAttempt('x', '2026-12-01T15:00:00.000Z')],
  });
const order = (skills: SkillState[]) => orderNewMaterial(skills, withHistory(skills));

describe('newMaterialCandidates', () => {
  const root = makeSkill({ id: 'R', proofs: ['conceitual', 'autonomia'] });

  test('tira bloqueado e Dominado; fica disponível, em prática e liberado', () => {
    const skills = [
      root, // liberado
      makeSkill({ id: 'aberto', prereqIds: ['R'] }),
      makeSkill({ id: 'pratica', proofs: ['autonomia'] }),
      makeSkill({ id: 'fechado', prereqIds: ['pratica'] }),
      makeSkill({ id: 'dominado', proofs: ALL_PROOFS }),
    ];
    const found = newMaterialCandidates(withHistory(skills)).map((skill) => skill.id);
    expect(found).toEqual(['R', 'aberto', 'pratica']);
  });

  test('matéria arquivada sai, mas o Ofício dela continua valendo como pré-requisito', () => {
    const skills = [{ ...root, subjectId: 'velha' }, makeSkill({ id: 'B', prereqIds: ['R'] })];
    const state = makeState({
      skills,
      subjects: [...SUBJECTS, { id: 'velha', weight: 0, archived: true }],
    });
    expect(newMaterialCandidates(state).map((skill) => skill.id)).toEqual(['B']);
  });
});

describe('orderNewMaterial', () => {
  test('em andamento antes de novo, mesmo com peso menor', () => {
    const skills = [makeSkill(), makeSkill({ id: 'B', subjectId: 'leve', proofs: ['autonomia'] })];
    expect(ids(order(skills))).toEqual(['B', 'A']);
  });

  test('prova de dimensão que não se aplica não põe o Ofício em andamento', () => {
    const proofs: ProofKind[] = ['fluencia'];
    const skills = [makeSkill(), makeSkill({ id: 'B', proofs, notApplicable: ['fluencia'] })];
    const ordered = order(skills);
    expect(ids(ordered)).toEqual(['A', 'B']);
    expect(ordered[1]?.breakdown.emAndamento).toBe(0);
  });

  test('depois: peso, quantos libera, profundidade e id', () => {
    const skills = [
      makeSkill({ id: 'leve', subjectId: 'leve', depth: 1 }),
      makeSkill({ id: 'fundo', depth: 3 }),
      makeSkill({ id: 'raso-b', depth: 2 }),
      makeSkill({ id: 'raso-a', depth: 2 }),
      makeSkill({ id: 'libera', depth: 4 }),
      makeSkill({ id: 'filho', depth: 5, prereqIds: ['libera'] }),
    ];
    expect(ids(order(skills))).toEqual(['libera', 'raso-a', 'raso-b', 'fundo', 'filho', 'leve']);
    expect(ids(order([...skills].reverse()))).toEqual(ids(order(skills)));
  });

  test('cada um sai com o valor dos critérios e o motivo', () => {
    const [first] = order([makeSkill({ id: 'P' }), makeSkill({ id: 'F', prereqIds: ['P'] })]);
    expect(first?.breakdown).toEqual({ emAndamento: 0, peso: 60, unlocks: 1, depth: 1 });
    expect(first?.reason).toEqual([
      'Ofício novo, sem nenhuma tentativa',
      'peso da matéria: 60',
      'pré-requisito de 1 Ofício',
    ]);
  });

  test('o motivo separa o novo, o já começado e o em andamento', () => {
    const skills = [
      makeSkill({ id: 'novo' }),
      makeSkill({ id: 'começado' }),
      makeSkill({ id: 'provado', proofs: ['autonomia'] }),
    ];
    const attempts = ['começado', 'provado'].map((skillId) => makeAttempt('x', NOW, { skillId }));
    const ordered = orderNewMaterial(skills, { ...withHistory(skills), attempts });
    expect(Object.fromEntries(ordered.map((e) => [e.skill.id, e.reason[0]]))).toEqual({
      novo: 'Ofício novo, sem nenhuma tentativa',
      começado: 'Ofício já começado, ainda sem prova',
      provado: 'Ofício em andamento',
    });
  });

  test('usuário novo: o melhor de cada matéria antes dos demais', () => {
    const skills = [
      makeSkill({ id: 'A1' }),
      makeSkill({ id: 'A2' }),
      makeSkill({ id: 'B1', subjectId: 'leve' }),
    ];
    const state = { ...withHistory(skills), attempts: [] };
    const ordered = orderNewMaterial(skills, state);
    expect(ids(ordered)).toEqual(['A1', 'B1', 'A2']);
    expect(ordered.map((entry) => entry.breakdown.primeiroDaMateria)).toEqual([1, 1, 0]);
    // Com a primeira tentativa, volta a ordem geral.
    expect(ids(order(skills))).toEqual(['A1', 'A2', 'B1']);
  });

  test('matéria fora do snapshot falha com o nome do Ofício', () => {
    expect(() => order([makeSkill({ subjectId: 'sumiu' })])).toThrow('Ofício A');
  });

  test('sem candidatos: lista vazia', () => {
    expect(order([])).toEqual([]);
  });
});

const queue = (id: string, overrides: Partial<SkillQueue> = {}): SkillQueue => ({
  skill: makeSkill({ id }),
  dueExercises: [],
  dueCards: [],
  wrongItems: [],
  recentErrors: 0,
  needsReview: false,
  ...overrides,
});
const late = (itemId: string, daysLate: number) => ({ itemId, daysLate });

describe('revisão (blocos 1 e 4)', () => {
  test('pré-requisito do bloco 2 antes do mais atrasado; depois atraso e id', () => {
    const queues = [
      queue('atrasado', { dueExercises: [late('a', 9)] }),
      queue('y', { dueExercises: [late('y', 2)] }),
      queue('x', { dueExercises: [late('x', 2)] }),
      queue('base', { dueExercises: [late('b1', 1), late('b2', 0)] }),
      queue('nada'),
    ];
    const next = makeSkill({ id: 'N', name: 'Regra da cadeia', prereqIds: ['base'] });
    const ordered = orderReview(queues, [next]);
    expect(ids(ordered)).toEqual(['base', 'atrasado', 'x', 'y']);
    expect(ordered[0]).toMatchObject({
      itemIds: ['b1', 'b2'],
      breakdown: { preRequisito: 1, diasDeAtraso: 1, vencidos: 2 },
      reason: ['2 exercícios vencidos há até 1 dia', 'pré-requisito de Regra da cadeia'],
    });
  });

  test('cartões: maior atraso antes', () => {
    const ordered = orderCards([
      queue('hoje', { dueCards: [late('h', 0)] }),
      queue('velho', { dueCards: [late('v', 3)] }),
      queue('nada'),
    ]);
    expect(ids(ordered)).toEqual(['velho', 'hoje']);
    expect(ordered.map((entry) => entry.reason)).toEqual([
      ['1 cartão vencido há até 3 dias'],
      ['1 cartão vencido para hoje'],
    ]);
  });
});

describe('reforço (bloco 3)', () => {
  test('mais erros antes; depois os "Precisa revisar", pelo atraso; empate por id', () => {
    const queues = [
      queue('rev1', { needsReview: true, dueExercises: [late('r1', 2)] }),
      queue('rev9', { needsReview: true, dueExercises: [late('r9', 9)] }),
      queue('b', { recentErrors: 1, wrongItems: ['b'] }),
      queue('a', { recentErrors: 1, wrongItems: ['a'] }),
      queue('tres', { recentErrors: 3, wrongItems: ['t'] }),
      queue('sem-marcador', { dueExercises: [late('s', 30)] }),
    ];
    expect(ids(orderReinforcement(queues, new Set()))).toEqual(['tres', 'a', 'b', 'rev9', 'rev1']);
  });

  test('com erro recente, o vencido entra mesmo sem errado e sem "Precisa revisar"', () => {
    const queues = [queue('A', { recentErrors: 1, dueExercises: [late('d', 1)] })];
    expect(orderReinforcement(queues, new Set())[0]?.itemIds).toEqual(['d']);
  });

  test('errados e depois vencidos, sem repetir nem usar o que já está no bloco 1', () => {
    const queues = [
      queue('A', {
        recentErrors: 2,
        needsReview: true,
        wrongItems: ['e1', 'e2', 'usado'],
        dueExercises: [late('usado', 5), late('v', 3), late('e2', 1)],
      }),
      queue('B', { needsReview: true, dueExercises: [late('usado-b', 1)] }),
    ];
    const ordered = orderReinforcement(queues, new Set(['usado', 'usado-b']));
    expect(ordered.map(({ itemIds }) => itemIds)).toEqual([['e1', 'e2'], ['v']]);
    expect(ordered[1]).toMatchObject({
      breakdown: { errosRecentes: 2, precisaRevisar: 1, diasDeAtraso: 3 },
      reason: ['2 erros recentes', 'precisa revisar', '1 exercício vencido há até 3 dias'],
    });
  });

  test('os errados de todos os Ofícios vêm antes de qualquer vencido', () => {
    const queues = [
      queue('A', { recentErrors: 2, wrongItems: ['a1'], dueExercises: [late('av', 9)] }),
      queue('B', { recentErrors: 1, wrongItems: ['b1'], dueExercises: [late('bv', 1)] }),
    ];
    const ordered = orderReinforcement(queues, new Set());
    expect(ordered.flatMap(({ itemIds }) => itemIds)).toEqual(['a1', 'b1', 'av', 'bv']);
  });
});

import { describe, expect, test } from 'vitest';
import { DAY_MS } from '../calendar';
import { makeAttempt, makeSkill, makeState, NOW } from '../testing/builders';
import { expectDeterministic } from '../testing/expect-deterministic';
import type { SessionBlock, SkillState, StateSnapshot } from '../types';
import { planSession } from './session';

// A divisão do bloco 2 pelo peso, vista pela sessão (D-123): os dias de estudo do rodízio, o
// plano refeito no mesmo dia e o motivo de quem fica de fora.

const daysAgo = (days: number) => new Date(Date.parse(NOW) - days * DAY_MS).toISOString();
const studiedOn = (...days: number[]) =>
  days.map((day) => makeAttempt(`x${day}`, daysAgo(day), { skillId: 'x' }));

const subjects = [
  { id: 'a', weight: 50, archived: false },
  { id: 'b', weight: 30, archived: false },
  { id: 'c', weight: 20, archived: false },
];
const skills = (minutes: Partial<Record<string, number>> = {}): SkillState[] =>
  ['A1', 'B1', 'C1'].map((id) =>
    makeSkill({ id, subjectId: id[0]?.toLowerCase() ?? '', estimatedMinutes: minutes[id] ?? 30 }),
  );
const studyBlock = (state: StateSnapshot): SessionBlock => {
  const block = planSession(state, 'curta').blocks[1];
  if (block === undefined) throw new Error('sem o bloco 2');
  return block;
};
const minutesOf = (state: StateSnapshot) =>
  studyBlock(state).items.map((item) => [item.skillId, item.minutes]);

describe('rodízio na Curta, com 50/30/20', () => {
  test('a fixa e a da vez; quem fica de fora tem o motivo no bloco, pelo primeiro Ofício', () => {
    const state = makeState({ subjects, skills: skills(), attempts: studiedOn(1) });
    expect(minutesOf(state)).toEqual([
      ['A1', 15],
      ['C1', 10],
    ]);
    const block = studyBlock(state);
    expect(block.reason).toEqual([
      '2 Ofícios para estudar',
      'matéria de "Ofício B1": fica de fora hoje, no rodízio: pelo peso seriam 7 min, abaixo de 10; volta no próximo dia de estudo',
    ]);
    expect(block.items[1]).toMatchObject({ breakdown: { fatia: 10, rodizio: 1 } });
    expect(block.items[1]?.reason).toContain('vez da matéria no rodízio');
  });

  test('a vez anda por dia de estudo: dia sem estudo não gasta a vez', () => {
    const turn = (...days: number[]) =>
      minutesOf(makeState({ subjects, skills: skills(), attempts: studiedOn(...days) }));
    expect(turn(3)).toEqual(turn(1)); // dois dias parados no meio: ainda o 2º dia de estudo
    expect(turn(3, 1)).toEqual([
      ['A1', 15],
      ['B1', 10],
    ]);
  });

  test('plano refeito no meio do dia: quem já começou hoje continua, mesmo com o rodízio mudando', () => {
    // De manhã a vez é da C. Ela responde um exercício do C1 e entra a matéria d (peso 25):
    // o rodízio passa a ser b, d, c, e a vez cairia na d.
    const morning = makeState({ subjects, skills: skills(), attempts: studiedOn(1) });
    expect(minutesOf(morning).map(([id]) => id)).toEqual(['A1', 'C1']);
    const withD = {
      ...morning,
      subjects: [...subjects, { id: 'd', weight: 25, archived: false }],
      skills: [...morning.skills, makeSkill({ id: 'D1', subjectId: 'd', estimatedMinutes: 30 })],
    };
    expect(minutesOf(withD).map(([id]) => id)).toEqual(['A1', 'D1']);
    const answered = {
      ...withD,
      attempts: [...withD.attempts, makeAttempt('C1-i1', daysAgo(1 / 24), { skillId: 'C1' })],
    };
    expect(minutesOf(answered)).toEqual([
      ['A1', 15],
      ['C1', 10],
    ]);
  });

  test('plano refeito: começou hoje também quem repetiu um exercício já feito antes', () => {
    // O C1 já tinha o exercício C1-i1 feito ontem; hoje o aluno o responde de novo.
    const yesterday = [makeAttempt('C1-i1', daysAgo(1), { skillId: 'C1' })];
    const morning = makeState({ subjects, skills: skills(), attempts: yesterday });
    expect(minutesOf(morning).map(([id]) => id)).toEqual(['A1', 'C1']);
    const withD = {
      ...morning,
      subjects: [...subjects, { id: 'd', weight: 25, archived: false }],
      skills: [...morning.skills, makeSkill({ id: 'D1', subjectId: 'd', estimatedMinutes: 30 })],
    };
    expect(minutesOf(withD).map(([id]) => id)).toEqual(['A1', 'D1']);
    const answered = {
      ...withD,
      attempts: [...yesterday, makeAttempt('C1-i1', daysAgo(1 / 24), { skillId: 'C1' })],
    };
    expect(minutesOf(answered).map(([id]) => id)).toEqual(['A1', 'C1']);
  });

  test('a de fora que entra pela sobra, com Ofício inteiro, não ganha a linha de fora', () => {
    const state = makeState({
      subjects,
      skills: skills({ A1: 10, B1: 5, C1: 10 }),
      attempts: studiedOn(1),
    });
    expect(minutesOf(state)).toEqual([
      ['A1', 10],
      ['C1', 10],
      ['B1', 5],
    ]);
    const block = studyBlock(state);
    expect(block.reason).toEqual(['3 Ofícios para estudar']);
    expect(block.items[2]?.reason).toContain('entra no tempo que sobrou no bloco');
  });

  test('determinismo', () => {
    expectDeterministic(
      (state: StateSnapshot) => planSession(state, 'curta'),
      makeState({ subjects, skills: skills(), attempts: studiedOn(2, 1) }),
    );
  });
});

test('matéria sem Ofício para hoje: a fatia vai para a outra, e o bloco diz qual aguarda', () => {
  const state = makeState({
    subjects: [
      { id: 'a', weight: 60, archived: false },
      { id: 'b', weight: 40, archived: false },
    ],
    skills: [
      makeSkill({ id: 'A1', subjectId: 'a', estimatedMinutes: 40 }),
      makeSkill({
        id: 'B1',
        subjectId: 'b',
        proofs: ['conceitual', 'fluencia', 'problemas', 'autonomia'],
      }),
    ],
    attempts: [
      makeAttempt('B1-x1', daysAgo(1), {
        skillId: 'B1',
        correct: null,
        awaitingGrade: true,
      }),
    ],
  });
  const session = planSession(state, 'completa');
  expect(session.waiting.map((w) => w.skillId)).toEqual(['B1']);
  expect(session.blocks[1]?.items.map((item) => [item.skillId, item.minutes])).toEqual([
    ['A1', 40],
  ]);
  expect(session.blocks[1]?.reason).toEqual([
    '1 Ofício para estudar',
    '1 Ofício aguardando, fora do bloco',
    'matéria de "Ofício B1" (1 aguardando): nenhum Ofício para hoje; o tempo foi para as outras matérias',
  ]);
});

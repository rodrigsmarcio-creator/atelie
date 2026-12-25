import { describe, expect, test } from 'vitest';
import fixture from '../../test/fixtures/seed.json';
import { DAY_MS } from '../calendar';
import { makeAttempt, makeSkill, makeState, NOW } from '../testing/builders';
import { expectDeterministic } from '../testing/expect-deterministic';
import type { DaySession, StateSnapshot, StudyPlan } from '../types';
import { recommendPlan, planSession } from './session';

// O plano recomendado (D-117, D-127): os minutos reais da sessão do modo, como escolhas.

const seed = fixture as StateSnapshot;
const CAL = 'SEEDCAL0000000000000000000';
const RED = 'SEEDRED0000000000000000000';

const minutesOf = (session: DaySession, kind: string) =>
  session.blocks.find((block) => block.kind === kind)?.minutes ?? -1;

// Toda escolha tem motivo; o total é a soma dos métodos e a soma das matérias é o bloco 2.
function expectConsistent(plan: StudyPlan, session: DaySession) {
  const { leitura, exercicios, revisoes, cartoes } = plan.methods;
  expect(plan.minutes).toBe(
    leitura.minutes + exercicios.minutes + revisoes.minutes + cartoes.minutes,
  );
  expect(leitura.minutes + exercicios.minutes).toBe(minutesOf(session, 'materia_nova'));
  expect(revisoes.minutes).toBe(
    minutesOf(session, 'revisao_previa') + minutesOf(session, 'reforco'),
  );
  expect(cartoes.minutes).toBe(minutesOf(session, 'cartoes'));
  expect(plan.subjects.reduce((sum, s) => sum + s.minutes, 0)).toBe(
    minutesOf(session, 'materia_nova'),
  );
  for (const choice of [...Object.values(plan.methods), ...plan.subjects]) {
    expect(choice.reason.length).toBeGreaterThan(0);
  }
  expect(plan.reason.length).toBeGreaterThan(0);
}

describe.each(['completa', 'curta'] as const)('com o seed, modo %s', (mode) => {
  test('o plano é o da sessão do modo, sem avisos', () => {
    const session = planSession(seed, mode);
    expect(session.plan).toEqual(recommendPlan(seed, mode));
    expect(session.plan.source).toBe('recomendado');
    expect(session.notices).toEqual([]);
    expectConsistent(session.plan, session);
  });

  test('determinístico', () => {
    expectDeterministic((state) => recommendPlan(state, mode), seed);
  });
});

test('Completa do seed: os minutos reais, não os tetos', () => {
  const plan = recommendPlan(seed, 'completa');
  // O I02 de Máximos e mínimos, acertado depois do erro, saiu do reforço para a fixação, e o
  // teste dele está nos cartões (D-130).
  expect(plan.minutes).toBe(68);
  expect(plan.methods).toEqual({
    leitura: { minutes: 0, reason: ['nenhum Ofício da matéria nova com fase Aprender hoje'] },
    exercicios: { minutes: 50, reason: ['50 min de exercícios em 2 Ofícios da matéria nova'] },
    revisoes: {
      minutes: 6,
      reason: ['6 min de revisão pré-matéria', 'reforço: nenhum ponto fraco para reforçar hoje'],
    },
    cartoes: { minutes: 12, reason: ['12 min de cartões: 8 cartões em 4 Ofícios'] },
  });
  // A fatia de Cálculo é 30, mas o Ofício precisa de 25: os outros 5 vão para Redes.
  expect(plan.subjects).toEqual([
    {
      subjectId: CAL,
      minutes: 25,
      reason: ['30 min pelo peso 60 da matéria', 'no bloco: 25 min, pelos Ofícios que couberam'],
    },
    {
      subjectId: RED,
      minutes: 25,
      reason: ['20 min pelo peso 40 da matéria', 'no bloco: 25 min, pelos Ofícios que couberam'],
    },
  ]);
  expect(plan.reason).toEqual(['plano recomendado da sessão Completa: 68 min']);
});

test('Curta do seed: 15 e 10 pelo peso', () => {
  const plan = recommendPlan(seed, 'curta');
  expect(plan.subjects.map((s) => [s.subjectId, s.minutes])).toEqual([
    [CAL, 15],
    [RED, 10],
  ]);
  expect(plan.minutes).toBe(40);
});

test('usuário novo com texto: a fase Aprender é a leitura', () => {
  const subjects = [
    { id: 'calc', weight: 60, archived: false },
    { id: 'hist', weight: 40, archived: false },
  ];
  const state = makeState({
    subjects,
    skills: [
      makeSkill({ id: 'C1', subjectId: 'calc', estimatedMinutes: 30, hasStudy: true }),
      makeSkill({ id: 'H1', subjectId: 'hist', estimatedMinutes: 30, hasStudy: true }),
    ],
  });
  const session = planSession(state, 'completa');
  expect(session.plan.methods.leitura).toEqual({
    minutes: 20,
    reason: ['20 min de leitura na fase Aprender, em 2 Ofícios'],
  });
  expect(session.plan.methods.exercicios.minutes).toBe(30);
  expect(session.plan.methods.revisoes.reason).toEqual([
    'revisão pré-matéria: nenhum exercício com revisão vencida hoje',
    'reforço: nenhum ponto fraco para reforçar hoje',
  ]);
  expectConsistent(session.plan, session);
});

test('a matéria em descanso no rodízio vem com 0 min e o motivo', () => {
  const daysAgo = (days: number) => new Date(Date.parse(NOW) - days * DAY_MS).toISOString();
  const state = makeState({
    subjects: [
      { id: 'a', weight: 50, archived: false },
      { id: 'b', weight: 30, archived: false },
      { id: 'c', weight: 20, archived: false },
    ],
    skills: ['A1', 'B1', 'C1'].map((id) =>
      makeSkill({ id, subjectId: id[0]?.toLowerCase() ?? '', estimatedMinutes: 30 }),
    ),
    attempts: [makeAttempt('x', daysAgo(1), { skillId: 'x' })],
  });
  const plan = recommendPlan(state, 'curta');
  expect(plan.subjects.map((s) => [s.subjectId, s.minutes])).toEqual([
    ['a', 15],
    ['b', 0],
    ['c', 10],
  ]);
  expect(plan.subjects[1]?.reason).toEqual([
    'fica de fora hoje, no rodízio: pelo peso seriam 7 min, abaixo de 10; volta no próximo dia de estudo',
  ]);
});

test('nada a estudar: tudo 0, cada escolha com o motivo', () => {
  const session = planSession(makeState(), 'completa');
  expect(session.plan.minutes).toBe(0);
  expect(session.plan.subjects).toEqual([]);
  expect(session.plan.methods.exercicios.reason).toEqual([
    'nenhum Ofício disponível nem em andamento',
  ]);
  expect(session.plan.methods.leitura.reason).toEqual(['nenhum Ofício na matéria nova hoje']);
  expectConsistent(session.plan, session);
});

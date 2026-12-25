import { describe, expect, test } from 'vitest';
import { makeAttempt, makeItem, makeSkill, makeState, NOW } from '../testing/builders';
import { expectDeterministic } from '../testing/expect-deterministic';
import type { Attempt, StateSnapshot } from '../types';
import { buildQueues, dueItems, type SkillQueue } from './queue';

// 15/12, 12h em São Paulo.
const YESTERDAY = '2026-12-14T15:00:00.000Z';

function queueOf(overrides: Partial<StateSnapshot>): SkillQueue {
  const [queue] = buildQueues(makeState({ skills: [makeSkill()], ...overrides }));
  if (queue === undefined) throw new Error('sem fila');
  return queue;
}

describe('vencido por dia de calendário', () => {
  const due = (now: string, dueAt: string, timezone = 'America/Sao_Paulo') =>
    queueOf({ now, timezone, memory: [makeItem('a', { dueAt })] }).dueExercises;

  // Em dia UTC, os dois primeiros casos dariam o contrário.
  test('às 22h de hoje, na sessão das 9h de hoje: entra', () => {
    expect(due('2026-12-15T12:00:00.000Z', '2026-12-16T01:00:00.000Z')).toEqual([
      { itemId: 'a', daysLate: 0 },
    ]);
  });

  test('às 10h de amanhã, na sessão das 22h de hoje: não entra', () => {
    expect(due('2026-12-16T01:00:00.000Z', '2026-12-16T13:00:00.000Z')).toEqual([]);
  });

  test('o atraso é em dias de calendário, não em blocos de 24 horas', () => {
    // Venceu às 22h de ontem, sessão às 9h de hoje.
    expect(due('2026-12-15T12:00:00.000Z', '2026-12-15T01:00:00.000Z')[0]?.daysLate).toBe(1);
  });

  test('o fuso vem do snapshot', () => {
    expect(due('2026-12-15T12:00:00.000Z', '2026-12-16T01:00:00.000Z', 'UTC')).toEqual([]);
  });
});

test('separa cartão de exercício, do mais atrasado para o menos, com empate por itemId', () => {
  const old = '2026-12-10T15:00:00.000Z';
  const queue = queueOf({
    memory: [
      makeItem('c', { dueAt: YESTERDAY }),
      makeItem('b', { dueAt: YESTERDAY }),
      makeItem('z', { dueAt: old }),
      makeItem('k', { dueAt: old, kind: 'cartao' }),
      makeItem('sem-cartao'),
    ],
  });
  expect(queue.dueExercises.map((d) => d.itemId)).toEqual(['z', 'b', 'c']);
  expect(queue.dueCards).toEqual([{ itemId: 'k', daysLate: 5 }]);
});

describe('acerto de hoje', () => {
  const dueToday = (attempts: Attempt[], kind: 'aberta' | 'cartao' = 'aberta') => {
    const queue = queueOf({ memory: [makeItem('a', { dueAt: NOW, kind })], attempts });
    return queue.dueExercises.length + queue.dueCards.length;
  };
  const card = { kind: 'cartao', cardTry: 1 } as const;

  test.each([
    ['acertou hoje: sai', [makeAttempt('a', '2026-12-15T14:00:00.000Z')], 0],
    // 00h30 de hoje em São Paulo.
    ['acertou logo depois da meia-noite: sai', [makeAttempt('a', '2026-12-15T03:30:00.000Z')], 0],
    // 22h de ontem em São Paulo, já dia 15 em UTC.
    ['acertou ontem à noite: fica', [makeAttempt('a', '2026-12-15T01:00:00.000Z')], 1],
    ['errou hoje: fica', [makeAttempt('a', '2026-12-15T14:00:00.000Z', { correct: false })], 1],
    [
      'acertou e depois errou: volta',
      [
        makeAttempt('a', '2026-12-15T13:00:00.000Z'),
        makeAttempt('a', '2026-12-15T14:00:00.000Z', { correct: false }),
      ],
      1,
    ],
    [
      'viu a solução depois de acertar: continua fora',
      [
        makeAttempt('a', '2026-12-15T13:00:00.000Z'),
        makeAttempt('a', '2026-12-15T14:00:00.000Z', { correct: false, viewedSolution: true }),
      ],
      0,
    ],
    ['só viu a solução: fica', [makeAttempt('a', NOW, { viewedSolution: true })], 1],
    ['tentativa posterior a now não conta', [makeAttempt('a', '2026-12-15T16:00:00.000Z')], 1],
  ])('%s', (_name, attempts, expected) => {
    expect(dueToday(attempts)).toBe(expected);
  });

  test('cartão: Difícil sai, Errei fica', () => {
    expect(dueToday([makeAttempt('a', NOW, { ...card, grade: 2 })], 'cartao')).toBe(0);
    expect(dueToday([makeAttempt('a', NOW, { ...card, grade: 1 })], 'cartao')).toBe(1);
  });
});

describe('exercícios errados', () => {
  const wrong = (itemId: string, at: string, overrides: Partial<Attempt> = {}) =>
    makeAttempt(itemId, at, { correct: false, ...overrides });

  test('do erro mais novo para o mais antigo, com empate por itemId, uma vez cada', () => {
    const queue = queueOf({
      memory: ['a', 'b', 'c'].map((id) => makeItem(id)),
      attempts: [
        wrong('a', '2026-12-05T15:00:00.000Z'),
        wrong('c', '2026-12-10T15:00:00.000Z'),
        wrong('b', '2026-12-10T15:00:00.000Z'),
        wrong('a', '2026-12-12T15:00:00.000Z'),
      ],
    });
    expect(queue.wrongItems).toEqual(['a', 'b', 'c']);
  });

  test('fora: cartão, solução vista, fora da janela, arquivado e o já acertado hoje', () => {
    const queue = queueOf({
      memory: ['k', 'v', 'velho', 'hoje'].map((id) => makeItem(id)),
      attempts: [
        wrong('k', YESTERDAY, { kind: 'cartao', grade: 1, cardTry: 3 }),
        wrong('v', YESTERDAY, { viewedSolution: true }),
        wrong('velho', '2026-12-01T15:00:00.000Z'), // 14 dias exatos
        wrong('arquivado', YESTERDAY),
        wrong('hoje', YESTERDAY),
        makeAttempt('hoje', '2026-12-15T14:00:00.000Z'),
      ],
    });
    expect(queue.wrongItems).toEqual([]);
  });
});

test('erros recentes contam os exercícios no reforço, só com erro da janela de 14 dias', () => {
  // `skill.errors` fica só para a confiança: o reforço sai das tentativas (D-130).
  const wrong = (itemId: string, at: string) => makeAttempt(itemId, at, { correct: false });
  const queue = queueOf({
    skills: [makeSkill({ errors: [YESTERDAY, YESTERDAY, YESTERDAY] })],
    memory: ['velho', 'novo'].map((id) => makeItem(id)),
    attempts: [wrong('velho', '2026-12-01T15:00:00.000Z'), wrong('novo', YESTERDAY)], // 14 dias exatos
  });
  expect(queue.recentErrors).toBe(1);
  expect(queue.wrongItems).toEqual(['novo']);
});

test('matéria arquivada não tem fila', () => {
  const state = makeState({
    skills: [makeSkill(), makeSkill({ id: 'B', subjectId: 'velha' })],
    subjects: [
      { id: 'materia', weight: 50, archived: false },
      { id: 'velha', weight: 50, archived: true },
    ],
  });
  expect(buildQueues(state).map((queue) => queue.skill.id)).toEqual(['A']);
});

test('determinístico', () => {
  expectDeterministic(
    buildQueues,
    makeState({ skills: [makeSkill()], memory: [makeItem('a', { dueAt: YESTERDAY })] }),
  );
});

test('dueItems junta exercícios e cartões de todos os Ofícios, do mais atrasado para o menos', () => {
  const state = makeState({
    skills: [makeSkill(), makeSkill({ id: 'B' })],
    memory: [
      makeItem('hoje', { dueAt: '2026-12-15T23:00:00.000Z' }),
      makeItem('cartao', { kind: 'cartao', dueAt: '2026-12-10T15:00:00.000Z' }),
      { ...makeItem('outro', { dueAt: '2026-12-13T15:00:00.000Z' }), skillId: 'B' },
      makeItem('amanha', { dueAt: '2026-12-16T15:00:00.000Z' }),
    ],
  });
  expect(dueItems(state)).toEqual([
    { itemId: 'cartao', daysLate: 5 },
    { itemId: 'outro', daysLate: 2 },
    { itemId: 'hoje', daysLate: 0 },
  ]);
});

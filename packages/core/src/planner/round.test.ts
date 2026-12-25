import { describe, expect, test } from 'vitest';
import { evaluateProofs } from '../mastery/proof';
import { makeAttempt, makeItem, makeSkill, makeState, NOW, seededRng } from '../testing/builders';
import { expectDeterministic } from '../testing/expect-deterministic';
import type { Attempt, ItemCategory, ReviewHistoryEntry, SkillState } from '../types';
import { problemRound } from './round';

const problem = (id: string, category: ItemCategory) =>
  makeItem(id, { dimension: 'problemas', category });
// Um de sobra em cada categoria, fora de ordem.
const memory = [
  problem('t2', 'transferencia'),
  problem('t1', 'transferencia'),
  problem('r3', 'rotineira'),
  problem('r1', 'rotineira'),
  problem('r2', 'rotineira'),
  problem('n3', 'nao_rotineira'),
  problem('n2', 'nao_rotineira'),
  problem('n1', 'nao_rotineira'),
  makeItem('geral'),
  { ...problem('r0', 'rotineira'), skillId: 'B' },
];
const round = (skill: SkillState = makeSkill(), attempts: Attempt[] = []) =>
  problemRound(skill, makeState({ skills: [skill], memory, attempts }));
const AT = '2026-12-10T15:00:00.000Z';

test('5 inéditos do Ofício, na composição 2, 2 e 1', () => {
  expect(round()).toEqual({
    roundId: null,
    answered: 0,
    itemIds: ['r1', 'r2', 'n1', 'n2', 't1'],
    reason: ['rodada de 5 problemas inéditos'],
  });
});

test('item já tentado não é inédito, nem o que só teve a solução vista', () => {
  const attempts = [
    makeAttempt('r1', AT),
    makeAttempt('t1', AT, { correct: false, viewedSolution: true }),
  ];
  expect(round(makeSkill(), attempts).itemIds).toEqual(['r2', 'r3', 'n1', 'n2', 't2']);
});

test('sem inéditos suficientes: nenhuma rodada, dizendo o que falta', () => {
  const attempts = ['r1', 'r2', 't1', 't2'].map((id) => makeAttempt(id, AT));
  expect(round(makeSkill(), attempts)).toEqual({
    roundId: null,
    answered: 0,
    itemIds: [],
    reason: ['faltam problemas inéditos: 1 rotineiro, 1 de transferência'],
  });
});

test('já provada ou não se aplica: nenhuma rodada', () => {
  expect(round(makeSkill({ proofs: ['problemas'] }))).toEqual({
    roundId: null,
    answered: 0,
    itemIds: [],
    reason: ['Resolução de problemas já provada'],
  });
  expect(round(makeSkill({ notApplicable: ['problemas'] }))).toEqual({
    roundId: null,
    answered: 0,
    itemIds: [],
    reason: ['Resolução de problemas não se aplica a este Ofício'],
  });
});

test('o sorteio muda só a ordem, e a mesma semente dá a mesma rodada', () => {
  const state = makeState({ skills: [makeSkill()], memory });
  const orders = [1, 2, 3, 4].map((n) => problemRound(makeSkill(), state, seededRng(n)).itemIds);
  for (const order of orders) expect([...order].sort()).toEqual(['n1', 'n2', 'r1', 'r2', 't1']);
  expect(new Set(orders.map((order) => order.join())).size).toBeGreaterThan(1);
  expectDeterministic((input) => problemRound(makeSkill(), input, seededRng(7)), state);
});

describe('rodada começada', () => {
  const inRound = (id: string, overrides: Partial<Attempt> = {}) =>
    makeAttempt(id, AT, { roundId: 'R', ...overrides });
  const FULL = ['r1', 'r2', 'n1', 'n2', 't1'];

  test.each([1, 2, 3, 4])('com %i respondidos, faltam os outros da mesma rodada', (n) => {
    // Em qualquer ordem de resposta, certa ou errada.
    for (const order of [FULL, [...FULL].reverse()]) {
      const attempts = order.slice(0, n).map((id, i) => inRound(id, { correct: i % 2 === 0 }));
      expect(round(makeSkill(), attempts)).toEqual({
        roundId: 'R',
        answered: n,
        itemIds: FULL.filter((id) => !order.slice(0, n).includes(id)),
        reason: [`rodada começada: ${n} de 5 respondidos`],
      });
    }
  });

  test('com as 5 respostas, a próxima é nova', () => {
    const extra = [...memory, problem('n4', 'nao_rotineira'), problem('r4', 'rotineira')];
    const state = makeState({
      skills: [makeSkill()],
      memory: extra,
      attempts: FULL.map((id) => inRound(id)),
    });
    expect(problemRound(makeSkill(), state)).toMatchObject({
      roundId: null,
      answered: 0,
      itemIds: ['r3', 'r4', 'n3', 'n4', 't2'],
    });
  });

  test('item repetido conta uma vez só', () => {
    const attempts = [inRound('r1'), inRound('r1'), inRound('r1')];
    expect(round(makeSkill(), attempts)).toMatchObject({
      roundId: 'R',
      answered: 1,
      itemIds: ['r2', 'n1', 'n2', 't1'],
    });
  });

  test('problema respondido fora da rodada é trocado por outro inédito', () => {
    const attempts = [inRound('r1'), makeAttempt('n1', AT)];
    expect(round(makeSkill(), attempts)).toMatchObject({
      roundId: 'R',
      answered: 1,
      itemIds: ['r2', 'n2', 'n3', 't1'],
    });
  });

  test('solução vista encerra a rodada: a próxima é nova, com 5 inéditos', () => {
    const attempts = [inRound('r1'), inRound('n1', { correct: false, viewedSolution: true })];
    expect(round(makeSkill(), attempts)).toMatchObject({
      roundId: null,
      answered: 0,
      itemIds: ['r2', 'r3', 'n2', 'n3', 't1'],
    });
  });

  test('item respondido que foi arquivado encerra a rodada', () => {
    expect(round(makeSkill(), [inRound('sumiu')])).toMatchObject({ roundId: null, answered: 0 });
  });

  test('vale a mais recente, e a de outro Ofício não conta', () => {
    const attempts = [
      inRound('r1', { roundId: 'antiga' }),
      inRound('r2', { roundId: 'nova' }),
      inRound('r0', { roundId: 'outra', skillId: 'B' }),
    ];
    expect(round(makeSkill(), attempts)).toMatchObject({ roundId: 'nova', answered: 1 });
  });

  test('sem inéditos para terminar: nenhum item, dizendo o que falta', () => {
    const attempts = [inRound('r1'), makeAttempt('t1', AT), makeAttempt('t2', AT)];
    expect(round(makeSkill(), attempts)).toMatchObject({
      itemIds: [],
      reason: ['faltam problemas inéditos: 1 de transferência'],
    });
  });

  test('a rodada retomada conquista a prova quando se completa', () => {
    const history = FULL.map((id, i): ReviewHistoryEntry => {
      const item = memory.find(({ itemId }) => itemId === id);
      return {
        reviewLogId: `log-${id}`,
        itemId: id,
        at: new Date(Date.parse(AT) + i * 86_400_000).toISOString(),
        correct: id !== 'r1',
        viewedSolution: false,
        answerMs: 10_000,
        reasoningChars: 0,
        roundId: 'R',
        kind: 'aberta',
        dimension: 'problemas',
        evidence: null,
        category: item?.category ?? null,
        expectedSeconds: null,
        rubric: null,
      };
    });
    const proofs = evaluateProofs(makeSkill(), history, NOW, 'America/Sao_Paulo');
    expect(proofs).toContainEqual({ kind: 'problemas', reviewLogId: 'log-t1' });
  });
});

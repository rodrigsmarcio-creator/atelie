import { expect, test } from 'vitest';
import { makeAttempt, makeItem, makeSkill, makeState, seededRng } from '../testing/builders';
import { expectDeterministic } from '../testing/expect-deterministic';
import type { Attempt, ItemCategory, SkillState } from '../types';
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
    itemIds: [],
    reason: ['faltam problemas inéditos: 1 rotineiro, 1 de transferência'],
  });
});

test('já provada ou não se aplica: nenhuma rodada', () => {
  expect(round(makeSkill({ proofs: ['problemas'] }))).toEqual({
    itemIds: [],
    reason: ['Resolução de problemas já provada'],
  });
  expect(round(makeSkill({ notApplicable: ['problemas'] }))).toEqual({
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

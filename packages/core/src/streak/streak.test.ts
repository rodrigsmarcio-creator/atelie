import { describe, expect, test } from 'vitest';
import fixture from '../../test/fixtures/seed.json';
import { makeAttempt, NOW } from '../testing/builders';
import { expectDeterministic } from '../testing/expect-deterministic';
import type { Attempt, StateSnapshot } from '../types';
import { streak } from './streak';

const SP = 'America/Sao_Paulo';
const NONE = { current: 0, best: 0, activeToday: false };
const at = (iso: string, overrides: Partial<Attempt> = {}) => makeAttempt('a', iso, overrides);
/** Uma tentativa ao meio-dia de São Paulo em cada dia de dezembro de 2026; hoje é dia 15. */
const onDays = (...days: number[]) =>
  days.map((day) => at(`2026-12-${String(day).padStart(2, '0')}T15:00:00.000Z`));
const count = (attempts: Attempt[], now = NOW) => streak(attempts, now, SP);

test('nenhuma tentativa: tudo zero', () => {
  expect(count([])).toEqual(NONE);
});

describe('o dia é o de São Paulo', () => {
  test('23h59 e 00h01 são dois dias', () => {
    const attempts = [at('2026-12-15T02:59:00.000Z'), at('2026-12-15T03:01:00.000Z')];
    expect(count(attempts)).toEqual({ current: 2, best: 2, activeToday: true });
  });

  test('a virada do dia em UTC não separa', () => {
    const attempts = [at('2026-12-14T23:59:00.000Z'), at('2026-12-15T00:01:00.000Z')];
    expect(count(attempts)).toEqual({ current: 1, best: 1, activeToday: false });
  });

  test('à meia-noite o dia deixa de estar ativo, e a sequência continua', () => {
    const attempts = onDays(14, 15);
    expect(count(attempts, '2026-12-16T02:59:00.000Z')).toEqual({
      current: 2,
      best: 2,
      activeToday: true,
    });
    expect(count(attempts, '2026-12-16T03:01:00.000Z')).toEqual({
      current: 2,
      best: 2,
      activeToday: false,
    });
  });

  test('atravessa mês e ano', () => {
    const attempts = [
      at('2026-12-30T15:00:00.000Z'),
      at('2026-12-31T15:00:00.000Z'),
      at('2027-01-01T15:00:00.000Z'),
    ];
    expect(count(attempts, '2027-01-01T16:00:00.000Z').current).toBe(3);
  });
});

test.each([
  ['hoje sem tentativa: conta até ontem', [12, 13, 14], 3, 3, false],
  ['um dia inteiro perdido zera a atual e guarda o recorde', [11, 12, 13], 0, 3, false],
  ['volta hoje depois da falha: recomeça do 1', [11, 12, 13, 15], 1, 3, true],
  ['o recorde pode ser a atual', [10, 13, 14, 15], 3, 3, true],
  ['várias no mesmo dia contam um', [15, 15, 15], 1, 1, true],
  ['fora de ordem', [15, 13, 14], 3, 3, true],
])('%s', (_name, days, current, best, activeToday) => {
  expect(count(onDays(...days))).toEqual({ current, best, activeToday });
});

test.each<[string, Partial<Attempt>]>([
  ['errada', { correct: false }],
  ['com solução vista', { viewedSolution: true }],
  ['de cartão com nota Errei', { kind: 'cartao', correct: false, grade: 1 }],
])('uma tentativa %s conta', (_name, overrides) => {
  expect(count([at(NOW, overrides)])).toEqual({ current: 1, best: 1, activeToday: true });
});

test('tentativa posterior a now não conta, nem no mesmo dia', () => {
  expect(count([at('2026-12-15T15:00:00.001Z'), ...onDays(16, 17)])).toEqual(NONE);
  expect(count(onDays(14, 15, 16))).toEqual({ current: 2, best: 2, activeToday: true });
});

test('com o seed: 7 dias, recorde de 14, determinístico', () => {
  const seed = fixture as StateSnapshot;
  const run = (state: StateSnapshot) => streak(state.attempts, state.now, state.timezone);
  expect(run(seed)).toEqual({ current: 7, best: 14, activeToday: true });
  expectDeterministic(run, seed);
});

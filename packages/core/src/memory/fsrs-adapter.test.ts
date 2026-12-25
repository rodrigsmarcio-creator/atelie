import { describe, expect, test } from 'vitest';
import { expectDeterministic } from '../testing/expect-deterministic';
import type { Grade, ISODate, MemoryCard } from '../types';
import { MEMORY_ALGO_VERSION, retrievability, schedule } from './fsrs-adapter';

const SP = 'America/Sao_Paulo';
const START = '2026-12-01T15:00:00.000Z'; // meio-dia em São Paulo
const DAY_MS = 86_400_000;
const plusDays = (at: ISODate, days: number) =>
  new Date(Date.parse(at) + days * DAY_MS).toISOString();

// Uma revisão depois da outra, cada uma com a data e a nota.
function review(steps: readonly [ISODate, Grade][], timezone = SP): MemoryCard {
  let card: MemoryCard | null = null;
  for (const [at, grade] of steps) card = schedule(card, grade, at, timezone);
  if (card === null) throw new Error('sem revisão');
  return card;
}

test('a versão do algoritmo é a da biblioteca instalada', () => {
  expect(MEMORY_ALGO_VERSION).toBe('fsrs-5.4.2');
});

describe('schedule', () => {
  test('a primeira revisão cria o cartão', () => {
    expect(schedule(null, 3, START, SP)).toEqual({
      dueAt: '2026-12-01T15:10:00.000Z',
      stability: 2.3065,
      difficulty: 2.11810397,
      scheduledDays: 0,
      learningSteps: 1,
      reps: 1,
      lapses: 0,
      state: 1,
      lastReviewAt: START,
    });
  });

  test('nota melhor na primeira revisão: volta mais tarde', () => {
    const due = ([1, 2, 3, 4] as const).map((grade) => schedule(null, grade, START, SP).dueAt);
    expect(due).toEqual([...due].sort());
    expect(new Set(due).size).toBe(4);
  });

  test('acertos no vencimento aumentam o intervalo; um erro o derruba e soma um lapso', () => {
    let card = schedule(null, 3, START, SP);
    const intervals: number[] = [];
    for (let i = 0; i < 4; i += 1) {
      card = schedule(card, 3, card.dueAt, SP);
      intervals.push(card.scheduledDays);
    }
    expect(intervals.slice(0, 3)).toEqual([2, 11, 46]);
    expect(intervals[3]).toBeGreaterThan(46);
    expect(card.lapses).toBe(0);

    const missed = schedule(card, 1, card.dueAt, SP);
    expect(missed.lapses).toBe(1);
    expect(missed.stability).toBeLessThan(card.stability);
    expect(Date.parse(missed.dueAt) - Date.parse(missed.lastReviewAt)).toBeLessThan(DAY_MS);
  });

  test('o dia é o do fuso: 20 minutos dão o mesmo intervalo antes e depois das 21h', () => {
    // 20h e 20h20; 20h50 e 21h10, quando o dia já virou em UTC.
    const early = review([
      ['2026-12-01T23:00:00.000Z', 3],
      ['2026-12-01T23:20:00.000Z', 3],
    ]);
    const late = review([
      ['2026-12-01T23:50:00.000Z', 3],
      ['2026-12-02T00:10:00.000Z', 3],
    ]);
    expect(early.scheduledDays).toBe(2);
    expect(late.scheduledDays).toBe(2);
    expect(late.stability).toBe(early.stability);
    expect(late.dueAt).toBe('2026-12-04T00:10:00.000Z');
  });

  test('22h e 20h do dia seguinte contam um dia, mesmo no mesmo dia UTC', () => {
    const steps: [ISODate, Grade][] = [
      ['2026-12-02T01:00:00.000Z', 3],
      ['2026-12-02T23:00:00.000Z', 3],
    ];
    expect(review(steps).stability).toBeGreaterThan(2.3065);
    expect(review(steps, 'UTC').stability).toBe(2.3065);
  });

  test.each([
    ['no mesmo dia', '2026-12-01T14:59:59.999Z'],
    ['em outro dia', '2026-11-30T15:00:00.000Z'],
  ])('data anterior à última revisão, %s: falha', (_name, at) => {
    const card = schedule(null, 3, START, SP);
    expect(() => schedule(card, 3, at, SP)).toThrow('anterior à última');
  });

  test('a mesma hora da última revisão é aceita', () => {
    expect(schedule(schedule(null, 3, START, SP), 3, START, SP).reps).toBe(2);
  });

  test('o cartão que passou por JSON agenda igual', () => {
    const card = review([
      [START, 3],
      [plusDays(START, 3), 1],
    ]);
    const saved = JSON.parse(JSON.stringify(card)) as MemoryCard;
    const next = plusDays(START, 5);
    expect(schedule(saved, 3, next, SP)).toEqual(schedule(card, 3, next, SP));
  });

  test('determinístico', () => {
    const card = schedule(null, 3, START, SP);
    expectDeterministic((c) => schedule(c, 3, plusDays(START, 4), SP), card);
  });
});

describe('retrievability', () => {
  const card = review([
    [START, 3],
    [plusDays(START, 3), 3],
  ]);

  test('é 1 logo depois da revisão e cai com os dias', () => {
    const values = [0, 1, 5, 30, 365].map((days) =>
      retrievability(card, plusDays(card.lastReviewAt, days), SP),
    );
    expect(values[0]).toBe(1);
    expect(values).toEqual([...values].sort((a, b) => b - a));
    expect(new Set(values).size).toBe(5);
    expect(values.at(-1)).toBeGreaterThan(0);
  });

  test('no vencimento, está perto da meta de 0,9', () => {
    expect(retrievability(card, card.dueAt, SP)).toBeCloseTo(0.9, 2);
  });

  test('determinístico', () => {
    expectDeterministic((c) => retrievability(c, plusDays(START, 9), SP), card);
  });
});

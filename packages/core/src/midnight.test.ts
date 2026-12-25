import { describe, expect, test } from 'vitest';
import { countedAt, DAY_MS } from './calendar';
import { evaluateProofs } from './mastery/proof';
import { schedule } from './memory/fsrs-adapter';
import { newCardsTriedToday } from './planner/new-cards';
import { dueItems, settledToday } from './planner/queue';
import { planSession } from './planner/session';
import { fluencyDoneToday } from './planner/study-list';
import { streak } from './streak/streak';
import { makeAttempt, makeItem, makeSkill, makeState } from './testing/builders';
import { expectDeterministic } from './testing/expect-deterministic';
import type { Attempt, ItemEvidence, ReviewHistoryEntry, StateSnapshot } from './types';
import { isRepeatedHit, totalXp } from './xp/xp';

// A resposta depois da meia-noite conta no dia da abertura (D-116, D-126). Datas fixas em
// UTC; São Paulo é UTC−3, então 02:50Z do dia 16 são 23h50 do dia 15.
const TZ = 'America/Sao_Paulo';
const DAY_14 = '2026-12-14T15:00:00.000Z'; // 12h do dia 14
const DAY_15 = '2026-12-15T20:00:00.000Z'; // 17h do dia 15
const OPENED = '2026-12-16T02:50:00.000Z'; // 23h50 do dia 15
const SENT = '2026-12-16T03:05:00.000Z'; // 00h05 do dia 16
const AFTER = '2026-12-16T03:10:00.000Z'; // 00h10 do dia 16
const NOON_16 = '2026-12-16T15:00:00.000Z';
const NOON_17 = '2026-12-17T15:00:00.000Z';

const crossed = (itemId: string, overrides: Partial<Attempt> = {}): Attempt =>
  makeAttempt(itemId, SENT, { openedAt: OPENED, ...overrides });

describe('ofensiva', () => {
  test('23h50 → 00h05 conta ontem: a ofensiva não perde o dia', () => {
    const attempts = [makeAttempt('y', DAY_14), crossed('x')];
    expect(streak(attempts, AFTER, TZ)).toEqual({ current: 2, best: 2, activeToday: false });
    expect(streak(attempts, NOON_16, TZ).current).toBe(2); // o dia 16 ainda não acabou
  });

  test('sem abertura conta no envio, e o dia 15 fica vazio', () => {
    const attempts = [makeAttempt('y', DAY_14), makeAttempt('x', SENT)];
    expect(streak(attempts, AFTER, TZ)).toEqual({ current: 1, best: 1, activeToday: true });
  });

  test('21h59 → 00h01 passa da tolerância: conta no envio', () => {
    const attempts = [
      makeAttempt('y', DAY_14),
      makeAttempt('x', '2026-12-16T03:01:00.000Z', { openedAt: '2026-12-16T00:59:00.000Z' }),
    ];
    expect(streak(attempts, AFTER, TZ)).toEqual({ current: 1, best: 1, activeToday: true });
  });

  test('aberta às 23h59 e enviada dois dias depois: conta no envio', () => {
    const late = '2026-12-18T03:05:00.000Z'; // 00h05 do dia 18
    const attempts = [
      makeAttempt('y', '2026-12-17T15:00:00.000Z'),
      makeAttempt('x', late, { openedAt: '2026-12-16T02:59:00.000Z' }),
    ];
    expect(streak(attempts, late, TZ)).toEqual({ current: 2, best: 2, activeToday: true });
  });
});

describe('XP por dia (D-106)', () => {
  test('o segundo acerto do dia anterior não paga de novo', () => {
    const attempts = [makeAttempt('x', DAY_15), crossed('x')];
    expect(isRepeatedHit(crossed('x'), attempts, TZ)).toBe(true);
    expect(totalXp(attempts, AFTER, TZ)).toBe(10);
  });

  test('sem abertura o acerto das 00h05 é de outro dia e paga', () => {
    const attempts = [makeAttempt('x', DAY_15), makeAttempt('x', SENT)];
    expect(isRepeatedHit(makeAttempt('x', SENT), attempts, TZ)).toBe(false);
    expect(totalXp(attempts, AFTER, TZ)).toBe(20);
  });
});

describe('o que ele acabou de fazer não volta (dia contado ou dia do envio)', () => {
  test('acerto das 00h05 aberto ontem é acerto de hoje; amanhã não é mais', () => {
    const attempts = [crossed('x')];
    expect([...settledToday(makeState({ now: AFTER, attempts }))]).toEqual(['x']);
    expect([...settledToday(makeState({ now: NOON_17, attempts }))]).toEqual([]);
  });

  test('cartão novo respondido às 00h05 gasta o limite de hoje', () => {
    const card = crossed('k', { kind: 'cartao', grade: 3, cardTry: 1 });
    expect([...newCardsTriedToday(makeState({ now: AFTER, attempts: [card] }))]).toEqual(['k']);
  });

  test('a Fluência das 00h05 conta no teto de hoje', () => {
    const state = makeState({
      now: AFTER,
      memory: [makeItem('f', { dimension: 'fluencia' })],
      attempts: [crossed('f')],
    });
    expect(fluencyDoneToday('A', state)).toBe(1);
    expect(fluencyDoneToday('A', { ...state, now: NOON_17 })).toBe(0);
  });
});

describe('FSRS pelo dia da abertura', () => {
  test('o passo curto conta do envio: o próximo vencimento nunca é antes do envio', () => {
    const card = schedule(null, 3, OPENED, TZ, SENT);
    expect(Date.parse(card.dueAt)).toBeGreaterThan(Date.parse(SENT));
    expect(card.lastReviewAt).toBe(OPENED);
  });

  test('o intervalo de dias conta do dia da abertura', () => {
    const card = schedule(null, 4, OPENED, TZ, SENT);
    const interval = Date.parse(card.dueAt) - Date.parse(OPENED);
    expect(interval).toBe(card.scheduledDays * DAY_MS);
    expect(card.scheduledDays).toBeGreaterThan(0);
    expect(Date.parse(card.dueAt)).toBeGreaterThan(Date.parse(SENT));
  });

  test('aberta às 23h00 e enviada às 00h59: o item não volta logo depois', () => {
    const attempt = makeAttempt('x', '2026-12-16T03:59:00.000Z', {
      openedAt: '2026-12-16T02:00:00.000Z',
    });
    const card = schedule(null, 3, countedAt(attempt, TZ), TZ, attempt.at);
    expect(Date.parse(card.dueAt)).toBeGreaterThanOrEqual(Date.parse(attempt.at));
    const state: StateSnapshot = makeState({
      now: '2026-12-16T04:05:00.000Z', // 01h05 do dia 16
      skills: [makeSkill()],
      memory: [{ ...makeItem('x'), card }],
      attempts: [attempt],
    });
    expect(dueItems(state)).toEqual([]);
    const planned = planSession(state, 'completa').blocks.flatMap((block) =>
      block.items.flatMap((item) => item.itemIds),
    );
    expect(planned).not.toContain('x');
    expectDeterministic((input: StateSnapshot) => planSession(input, 'completa'), state);
  });
});

describe('provas pelo dia da tentativa', () => {
  const entry = (
    evidence: ItemEvidence,
    at: string,
    openedAt: string | null = null,
  ): ReviewHistoryEntry => ({
    reviewLogId: evidence,
    itemId: evidence,
    at,
    openedAt,
    correct: true,
    viewedSolution: false,
    answerMs: 9000,
    reasoningChars: 0,
    roundId: null,
    kind: 'multipla_escolha',
    dimension: 'conceitual',
    evidence,
    category: null,
    expectedSeconds: null,
    rubric: null,
  });
  const proofsOf = (openedAt: string | null = null) =>
    evaluateProofs(
      makeSkill(),
      [
        entry('reconhecimento', DAY_15),
        entry('interpretacao', DAY_15),
        entry('discriminacao', SENT, openedAt),
      ],
      NOON_16,
      TZ,
    ).map(({ kind }) => kind);

  test('a conceitual das 00h05 aberta ontem é do mesmo dia das outras: falta o segundo dia', () => {
    expect(proofsOf(OPENED)).not.toContain('conceitual');
  });

  test('sem abertura é de outro dia e completa a conceitual', () => {
    expect(proofsOf()).toContain('conceitual');
  });
});

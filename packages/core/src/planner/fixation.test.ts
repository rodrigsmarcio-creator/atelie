import { describe, expect, test } from 'vitest';
import {
  ALL_PROOFS,
  makeAttempt,
  makeItem,
  makeSkill,
  makeState,
  makeTrap,
  withAnswer,
} from '../testing/builders';
import { expectDeterministic } from '../testing/expect-deterministic';
import type { Attempt, Grade, StateSnapshot } from '../types';
import { fixationOf, fixationStates } from './fixation';
import { planSession } from './session';

// Dia N de dezembro ao meio-dia de São Paulo.
const day = (n: number) => `2026-12-${String(n).padStart(2, '0')}T15:00:00.000Z`;

const wrong = (itemId: string, at: string) => makeAttempt(itemId, at, { correct: false });
const trapAnswer = (itemId: string, at: string, grade: Grade = 3, cardTry: 1 | 2 | 3 = 1) =>
  makeAttempt(itemId, at, { kind: 'cartao', correct: grade > 1, grade, cardTry });

/**
 * X errado no dia 10 e acertado no dia 11, com uma armadilha nova. O Ofício está Dominado, para
 * o bloco 2 não trazer X.
 */
function entered(overrides: Partial<StateSnapshot> = {}): StateSnapshot {
  const base = makeState({
    now: day(11),
    skills: [makeSkill({ proofs: ALL_PROOFS })],
    memory: [makeItem('X', { dimension: 'conceitual' })],
    traps: [makeTrap('T', 'X')],
  });
  const answered = [wrong('X', day(10)), makeAttempt('X', day(11))].reduce(
    (state: StateSnapshot, attempt: Attempt) => withAnswer(state, attempt),
    base,
  );
  return { ...answered, ...overrides };
}

const cardsOf = (state: StateSnapshot) =>
  planSession(state, 'completa').blocks[3]?.items.flatMap((item) => item.itemIds) ?? [];

describe('fixação (D-130)', () => {
  test('o acerto no reforço leva à fixação; o 1º teste vence no dia seguinte, no bloco 4', () => {
    const sameDay = entered();
    expect(fixationStates(sameDay)).toMatchObject([
      { itemId: 'X', phase: 'fixacao', hits: 0, testItemId: 'T', test: 'armadilha', daysLate: -1 },
    ]);
    expect(cardsOf(sameDay)).toEqual([]);

    const next = { ...sameDay, now: day(12) };
    expect(fixationStates(next)[0]?.daysLate).toBe(0);
    const session = planSession(next, 'completa');
    expect(session.blocks[3]?.items[0]).toMatchObject({
      itemIds: ['T'],
      reason: ['1 teste de fixação para hoje', '1 com armadilha'],
      breakdown: { fixacao: 1, diasDeAtraso: 0 },
    });
    // Fora do reforço e da revisão.
    expect(session.blocks[0]?.items).toEqual([]);
    expect(session.blocks[2]?.items).toEqual([]);
  });

  test('3 acertos seguidos, um por dia, fixam', () => {
    let state = entered();
    const days: number[] = [];
    for (let n = 12; n <= 31 && fixationStates(state).length > 0; n++) {
      state = { ...state, now: day(n) };
      const [entry] = fixationStates(state);
      if (entry?.testItemId && (entry.daysLate ?? -1) >= 0) {
        state = withAnswer(state, trapAnswer(entry.testItemId, day(n)));
        days.push(n);
      }
    }
    expect(days).toHaveLength(3);
    expect(fixationOf(state)).toEqual({ states: [], fixedToday: ['X'] });
    expect(planSession(state, 'completa').blocks[3]?.reason).toContain('1 exercício fixado hoje');
  });

  test('erro no teste volta ao reforço, com motivo', () => {
    const state = withAnswer(
      { ...entered(), now: day(12) },
      trapAnswer('T', day(12), 2, 2), // acerto na 2ª tentativa é erro do teste
    );
    expect(fixationStates(state)).toMatchObject([
      { itemId: 'X', phase: 'reforco', testError: true, lastErrorAt: day(12) },
    ]);
    // Com o cartão de X para depois, ele não entra na revisão do bloco 1: vem pelo reforço.
    const later = makeItem('X', { dimension: 'conceitual', dueAt: day(30) });
    const reinforcement = planSession({ ...state, now: day(13), memory: [later] }, 'completa')
      .blocks[2];
    expect(reinforcement?.items[0]).toMatchObject({
      itemIds: ['X'],
      reason: ['1 erro recente', '1 exercício errou o teste de fixação'],
    });
  });

  test('sem histórico, nada; e determinístico', () => {
    expect(fixationOf(makeState())).toEqual({ states: [], fixedToday: [] });
    expectDeterministic(fixationOf, { ...entered(), now: day(12) });
  });
});

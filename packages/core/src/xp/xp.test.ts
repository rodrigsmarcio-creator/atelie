import { describe, expect, test } from 'vitest';
import fixture from '../../test/fixtures/seed.json';
import { makeAttempt, NOW } from '../testing/builders';
import { expectDeterministic } from '../testing/expect-deterministic';
import type { Attempt, StateSnapshot } from '../types';
import { level, totalXp, xpOf } from './xp';

const attempt = (overrides: Partial<Attempt> = {}) => makeAttempt('a', NOW, overrides);
const card = (overrides: Partial<Attempt> = {}) =>
  attempt({ kind: 'cartao', grade: 3, ...overrides });

describe('exercício', () => {
  test.each<[string, Partial<Attempt>, number]>([
    ['acerto', {}, 10],
    ['acerto que completa uma prova', { proofsEarned: ['autonomia'] }, 50],
    ['acerto que completa duas', { proofsEarned: ['autonomia', 'conceitual'] }, 90],
    ['erro', { correct: false }, 0],
    ['erro que completa uma prova', { correct: false, proofsEarned: ['problemas'] }, 40],
    ['erro que completa duas', { correct: false, proofsEarned: ['fluencia', 'problemas'] }, 80],
    ['acerto com solução vista', { viewedSolution: true }, 0],
    ['erro com solução vista', { correct: false, viewedSolution: true }, 0],
  ])('%s', (_name, overrides, xp) => {
    expect(xpOf(attempt(overrides))).toBe(xp);
  });
});

describe('cartão', () => {
  test.each<[string, Partial<Attempt>, number]>([
    ['alternativas, acerto na 1ª', { cardTry: 1 }, 7],
    ['alternativas, acerto na 2ª', { cardTry: 2 }, 5],
    ['alternativas, acerto na 3ª', { cardTry: 3 }, 3],
    ['alternativas, esgotou', { cardTry: 3, correct: false }, 0],
    ['esgotou, mesmo com texto escrito', { cardTry: 3, correct: false, writtenChars: 20 }, 0],
    ['dissertativo com 20 caracteres', { writtenChars: 20 }, 3],
    ['dissertativo com 19 caracteres', { writtenChars: 19 }, 0],
    ['dissertativo com nota Errei', { writtenChars: 20, correct: false, grade: 1 }, 3],
    ['alternativas com solução vista', { cardTry: 1, viewedSolution: true }, 0],
    ['dissertativo com solução vista', { writtenChars: 20, viewedSolution: true }, 0],
  ])('%s', (_name, overrides, xp) => {
    expect(xpOf(card(overrides))).toBe(xp);
  });

  test('a nota não muda o XP', () => {
    for (const grade of [1, 2, 3, 4] as const) {
      expect(xpOf(card({ cardTry: 1, grade }))).toBe(7);
      expect(xpOf(card({ writtenChars: 20, grade }))).toBe(3);
    }
  });
});

describe('totalXp', () => {
  test('soma as tentativas; sem nenhuma, 0', () => {
    expect(totalXp([], NOW)).toBe(0);
    expect(totalXp([attempt(), card({ cardTry: 2 }), attempt({ correct: false })], NOW)).toBe(15);
  });

  test('tentativa posterior a now não conta', () => {
    const future = makeAttempt('b', '2026-12-15T15:00:00.001Z');
    expect(totalXp([attempt(), future], NOW)).toBe(10);
  });

  test('com o seed: 1.265 XP, determinístico', () => {
    const seed = fixture as StateSnapshot;
    const run = (state: StateSnapshot) => totalXp(state.attempts, state.now);
    expect(run(seed)).toBe(1265);
    expectDeterministic(run, seed);
  });
});

describe('level', () => {
  test.each([
    [0, 1, 0, 100],
    [99, 1, 99, 1],
    [100, 2, 0, 200],
    [299, 2, 199, 1],
    [300, 3, 0, 300],
    [1265, 5, 265, 235],
  ])('%i XP: nível %i, com %i e faltando %i', (total, expected, xpInLevel, xpToNext) => {
    expect(level(total)).toEqual({ level: expected, xpInLevel, xpToNext });
  });

  test('chegar ao nível N custa 50 × N × (N − 1)', () => {
    for (let n = 2; n <= 50; n++) {
      const cost = 50 * n * (n - 1);
      expect(level(cost)).toEqual({ level: n, xpInLevel: 0, xpToNext: 100 * n });
      expect(level(cost - 1)).toMatchObject({ level: n - 1, xpToNext: 1 });
    }
  });
});

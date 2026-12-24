import { describe, expect, test } from 'vitest';
import { ALL_PROOFS, makeSkill, NOW } from '../testing/builders';
import { expectDeterministic } from '../testing/expect-deterministic';
import { mastery } from './mastery';

const DAY_MS = 24 * 60 * 60 * 1000;
const msAgo = (ms: number) => new Date(Date.parse(NOW) - ms).toISOString();
const daysAgo = (days: number) => msAgo(days * DAY_MS);

describe('dimensões', () => {
  test.each([0, 1, 2, 3, 4, 5])('%i dimensões provadas', (n) => {
    const result = mastery(makeSkill({ proofs: ALL_PROOFS.slice(0, n) }), NOW);
    expect(result).toMatchObject({ dimensions: n, applicable: 5, missing: ALL_PROOFS.slice(n) });
    expect(result.confidence).toBeCloseTo(n / 5);
  });

  test('a mesma dimensão provada duas vezes conta uma vez', () => {
    expect(mastery(makeSkill({ proofs: ['autonomia', 'autonomia'] }), NOW).dimensions).toBe(1);
  });

  test('a confiança divide pelas dimensões que se aplicam', () => {
    const skill = makeSkill({ proofs: ['conceitual', 'autonomia'], notApplicable: ['fluencia'] });
    const result = mastery(skill, NOW);
    expect(result).toMatchObject({ dimensions: 2, applicable: 4 });
    expect(result.missing).toEqual(['problemas', 'explicacao']);
    expect(result.confidence).toBeCloseTo(0.5);
  });

  test('prova de dimensão que deixou de se aplicar não conta, e a confiança não passa de 1', () => {
    const skill = makeSkill({ proofs: ALL_PROOFS, notApplicable: ['fluencia'] });
    expect(mastery(skill, NOW)).toMatchObject({
      dimensions: 4,
      applicable: 4,
      confidence: 1,
      missing: [],
    });
  });

  test('com as três opcionais marcadas, sobram 2 dimensões', () => {
    const skill = makeSkill({ notApplicable: ['fluencia', 'problemas', 'explicacao'] });
    expect(mastery(skill, NOW)).toMatchObject({
      applicable: 2,
      confidence: 0,
      missing: ['conceitual', 'autonomia'],
    });
  });
});

describe('penalidade por erro recente', () => {
  const proofs = ALL_PROOFS.slice(0, 3); // confiança 0,60 sem erro
  const confidence = (errors: string[]) => mastery(makeSkill({ proofs, errors }), NOW).confidence;

  // Os números do exemplo do docs/03-gregor.md, seção 1.
  test.each([
    [0, 0.6],
    [1, 0.54],
    [2, 0.48],
    [3, 0.42],
    [4, 0.42],
  ])('%i erros recentes', (n, expected) => {
    expect(confidence(Array.from({ length: n }, () => daysAgo(1)))).toBeCloseTo(expected);
  });

  test.each([
    ['agora', NOW, 0.54],
    ['1 ms antes de sair da janela', msAgo(14 * DAY_MS - 1), 0.54],
    ['há exatos 14 dias', daysAgo(14), 0.6],
    ['depois de `now`', msAgo(-1), 0.6],
  ])('erro %s', (_name, at, expected) => {
    expect(confidence([at])).toBeCloseTo(expected);
  });

  test('erro não tira dimensão', () => {
    const errors = Array.from({ length: 10 }, () => daysAgo(1));
    expect(mastery(makeSkill({ proofs, errors }), NOW).dimensions).toBe(3);
  });
});

describe('motivo', () => {
  test('diz o que falta e por que a confiança baixou', () => {
    const skill = makeSkill({
      proofs: ['conceitual', 'fluencia', 'problemas'],
      errors: [daysAgo(1), daysAgo(2)],
    });
    expect(mastery(skill, NOW).reason).toEqual([
      '3 de 5 dimensões provadas',
      'falta provar: Autonomia, Explicação',
      'confiança reduzida por 2 erros nos últimos 14 dias',
    ]);
  });

  test('um erro só é dito no singular', () => {
    expect(mastery(makeSkill({ errors: [NOW] }), NOW).reason).toContain(
      'confiança reduzida por 1 erro nos últimos 14 dias',
    );
  });

  test('Ofício completo e sem erro tem uma frase só', () => {
    expect(mastery(makeSkill({ proofs: ALL_PROOFS }), NOW).reason).toEqual([
      '5 de 5 dimensões provadas',
    ]);
  });
});

test('mesma entrada, mesma saída', () => {
  const skill = makeSkill({ proofs: ['autonomia'], errors: [daysAgo(1)] });
  expectDeterministic((s) => mastery(s, NOW), skill);
});

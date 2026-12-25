import { describe, expect, test } from 'vitest';
import { makeSkill } from '../testing/builders';
import { expectDeterministic } from '../testing/expect-deterministic';
import type { ProofKind } from '../types';
import { isUnlocked, unlocksCount } from './unlock';

describe('isUnlocked', () => {
  test('Ofício raiz está sempre aberto', () => {
    const root = makeSkill();
    expect(isUnlocked(root, [root])).toBe(true);
  });

  test.each<[string, ProofKind[], boolean]>([
    ['nenhuma prova', [], false],
    ['só a conceitual', ['conceitual'], false],
    ['a mesma prova duas vezes', ['conceitual', 'conceitual'], false],
    ['duas sem a conceitual', ['autonomia', 'fluencia'], false],
    ['quatro sem a conceitual', ['autonomia', 'fluencia', 'problemas', 'explicacao'], false],
    ['duas com a conceitual', ['autonomia', 'conceitual'], true],
  ])('pré-requisito com %s', (_name, proofs, expected) => {
    const a = makeSkill({ id: 'A', proofs });
    const b = makeSkill({ id: 'B', prereqIds: ['A'] });
    expect(isUnlocked(b, [a, b])).toBe(expected);
  });

  test('prova de dimensão que não se aplica não ajuda a abrir', () => {
    const a = makeSkill({
      id: 'A',
      proofs: ['conceitual', 'fluencia'],
      notApplicable: ['fluencia'],
    });
    const b = makeSkill({ id: 'B', prereqIds: ['A'] });
    expect(isUnlocked(b, [a, b])).toBe(false);
  });

  test('com vários pré-requisitos, todos precisam abrir', () => {
    const a = makeSkill({ id: 'A', proofs: ['conceitual', 'autonomia'] });
    const b = makeSkill({ id: 'B' });
    const readyB = makeSkill({ id: 'B', proofs: ['conceitual', 'problemas'] });
    const c = makeSkill({ id: 'C', prereqIds: ['A', 'B'] });
    expect(isUnlocked(c, [a, b, c])).toBe(false);
    expect(isUnlocked(c, [a, readyB, c])).toBe(true);
  });

  test('o bloqueio não desce em cascata', () => {
    const x = makeSkill({ id: 'X' });
    const a = makeSkill({ id: 'A', prereqIds: ['X'], proofs: ['conceitual', 'autonomia'] });
    const b = makeSkill({ id: 'B', prereqIds: ['A'] });
    const all = [x, a, b];
    expect(isUnlocked(a, all)).toBe(false);
    expect(isUnlocked(b, all)).toBe(true);
  });

  test('pré-requisito fora da lista falha dizendo qual é', () => {
    const b = makeSkill({ id: 'B', prereqIds: ['SUMIU'] });
    expect(() => isUnlocked(b, [b])).toThrow('Pré-requisito SUMIU do Ofício "Ofício B"');
  });
});

test('unlocksCount conta só os dependentes diretos', () => {
  const a = makeSkill({ id: 'A' });
  const b = makeSkill({ id: 'B', prereqIds: ['A'] });
  const c = makeSkill({ id: 'C', prereqIds: ['A', 'B'] });
  const d = makeSkill({ id: 'D', prereqIds: ['C'] });
  const all = [a, b, c, d];
  expect(all.map((skill) => unlocksCount(skill, all))).toEqual([2, 1, 1, 0]);
  expect(unlocksCount(a, [])).toBe(0);
});

test('mesma entrada, mesma saída', () => {
  const a = makeSkill({ id: 'A', proofs: ['conceitual', 'autonomia'] });
  const b = makeSkill({ id: 'B', prereqIds: ['A'] });
  expectDeterministic((all) => all.map((s) => [isUnlocked(s, all), unlocksCount(s, all)]), [a, b]);
});

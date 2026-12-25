import { describe, expect, test } from 'vitest';
import fixture from '../../test/fixtures/seed.json';
import { makeSkill } from '../testing/builders';
import { expectDeterministic } from '../testing/expect-deterministic';
import type { ISODate, MemoryCard, MemoryItem, SkillState } from '../types';
import { retrievability, schedule } from './fsrs-adapter';
import { gradeOf, needsReview } from './review';

const SP = 'America/Sao_Paulo';
const START = '2026-12-01T15:00:00.000Z';
const plusDays = (days: number) => new Date(Date.parse(START) + days * 86_400_000).toISOString();

describe('gradeOf', () => {
  const question = {
    kind: 'exercicio',
    correct: true,
    viewedSolution: false,
    grade: null,
    cardTry: null,
  } as const;
  const card = { ...question, kind: 'cartao', grade: 4, cardTry: 1 } as const;

  test.each([
    ['questão certa', question, 3],
    ['questão errada', { ...question, correct: false }, 1],
    ['cartão na 1ª tentativa: a nota dada', card, 4],
    ['cartão na 2ª tentativa: no máximo Difícil', { ...card, cardTry: 2 }, 2],
    ['cartão na 3ª tentativa: no máximo Difícil', { ...card, cardTry: 3 }, 2],
    ['cartão esgotado: só Errei', { ...card, correct: false, cardTry: 3 }, 1],
    ['nota menor que o teto', { ...card, grade: 1, cardTry: 2 }, 1],
    ['cartão dissertativo: sem teto', { ...card, cardTry: null }, 4],
    ['questão com solução vista: não agenda', { ...question, viewedSolution: true }, null],
    ['cartão com solução vista: não agenda', { ...card, viewedSolution: true }, null],
    ['cartão sem nota: não agenda', { ...card, grade: null }, null],
  ] as const)('%s', (_name, attempt, expected) => {
    expect(gradeOf(attempt)).toBe(expected);
  });
});

describe('needsReview', () => {
  const skill = makeSkill({ proofs: ['autonomia'] });
  const card = schedule(null, 3, START, SP);
  const item = (id: string, itemCard: MemoryCard | null, skillId = 'A'): MemoryItem => ({
    itemId: id,
    skillId,
    kind: 'aberta',
    dimension: null,
    category: null,
    card: itemCard,
  });
  const at = (days: number): ISODate => plusDays(days);

  test('liga quando a média passa para baixo da meta', () => {
    // Acertado uma vez: 0,909 em 2 dias e 0,881 em 3.
    expect(retrievability(card, at(2), SP)).toBeGreaterThan(0.9);
    expect(retrievability(card, at(3), SP)).toBeLessThan(0.9);
    expect(needsReview(skill, [item('a', card)], at(2), SP)).toBe(false);
    expect(needsReview(skill, [item('a', card)], at(3), SP)).toBe(true);
  });

  test('é a média: um item em dia compensa um vencido', () => {
    const fresh = schedule(card, 3, at(3), SP);
    expect(needsReview(skill, [item('a', card), item('b', fresh)], at(3), SP)).toBe(false);
  });

  test('item sem cartão e item de outro Ofício ficam fora da média', () => {
    const fresh = schedule(card, 3, at(3), SP);
    const memory = [item('a', card), item('b', null), item('c', fresh, 'B')];
    expect(needsReview(skill, memory, at(3), SP)).toBe(true);
  });

  test('conta por dia de calendário: não muda no meio do dia', () => {
    // Revisão em `START`; três dias depois, de manhã cedo e tarde da noite em São Paulo.
    const morning = '2026-12-04T11:00:00.000Z';
    const night = '2026-12-05T02:30:00.000Z';
    expect(needsReview(skill, [item('a', card)], morning, SP)).toBe(true);
    expect(needsReview(skill, [item('a', card)], night, SP)).toBe(true);
  });

  test('sem nenhum cartão, ou sem itens: não', () => {
    expect(needsReview(skill, [item('a', null)], at(90), SP)).toBe(false);
    expect(needsReview(skill, [], at(90), SP)).toBe(false);
  });

  test('Ofício sem prova: não, mesmo com item vencido', () => {
    expect(needsReview(makeSkill(), [item('a', card)], at(90), SP)).toBe(false);
  });

  test('prova de dimensão que não se aplica não conta; outra que se aplica, sim', () => {
    const memory = [item('a', card)];
    const notApplicable: SkillState['notApplicable'] = ['fluencia'];
    const only = makeSkill({ proofs: ['fluencia'], notApplicable });
    const both = makeSkill({ proofs: ['fluencia', 'autonomia'], notApplicable });
    expect(needsReview(only, memory, at(90), SP)).toBe(false);
    expect(needsReview(both, memory, at(90), SP)).toBe(true);
  });

  test('nos 8 Ofícios do seed, só o Redes 1', () => {
    const skills = fixture.skills as SkillState[];
    const memory = fixture.memory as MemoryItem[];
    const marked = skills.filter((s) => needsReview(s, memory, fixture.now, SP));
    expect(marked.map((s) => s.id.slice(4, 9))).toEqual(['RED01']);
  });

  test('determinístico, e não mexe nas provas', () => {
    expectDeterministic(({ s, memory }) => needsReview(s, memory, at(3), SP), {
      s: skill,
      memory: [item('a', card)],
    });
  });
});

import { describe, expect, test } from 'vitest';
import { makeAttempt, makeItem, makeSkill, makeState, NOW } from '../testing/builders';
import type { Attempt, MemoryItem, StateSnapshot, WaitingSkill } from '../types';
import { newCardsTriedToday, orderNewCards } from './new-cards';

const LAST_WEEK = '2026-12-08T15:00:00.000Z';
const YESTERDAY = '2026-12-14T15:00:00.000Z';

/** `n` cartões sem revisão agendada no Ofício, com IDs `<skill>-k01`, `<skill>-k02`... */
const freshCards = (skillId: string, n: number): MemoryItem[] =>
  Array.from({ length: n }, (_, i) =>
    makeItem(`${skillId}-k${String(i + 1).padStart(2, '0')}`, { skillId, kind: 'cartao' }),
  );
const triedAt = (skillId: string, at = LAST_WEEK): Attempt =>
  makeAttempt(`${skillId}-x`, at, { skillId });
const cardAttempt = (itemId: string, at: string, overrides: Partial<Attempt> = {}): Attempt =>
  makeAttempt(itemId, at, { kind: 'cartao', grade: 3, correct: true, ...overrides });

const idsOf = (state: StateSnapshot, studied: string[] = [], waiting: string[] = []) =>
  orderNewCards(
    state,
    studied.flatMap((skillId) => state.skills.filter((skill) => skill.id === skillId)),
    waiting.map((skillId): WaitingSkill => ({ skillId, causes: [], since: null, reason: [] })),
  ).map((entry) => [entry.skill.id, entry.itemIds]);

describe('orderNewCards', () => {
  test('um Ofício lido com 10 cartões novos: entram 5, por itemId, com motivo', () => {
    const state = makeState({
      skills: [makeSkill({ id: 'A' })],
      memory: freshCards('A', 10),
      attempts: [triedAt('A')],
    });
    const [entry, ...rest] = orderNewCards(state, state.skills, []);
    expect(rest).toEqual([]);
    expect(entry).toMatchObject({
      itemIds: ['A-k01', 'A-k02', 'A-k03', 'A-k04', 'A-k05'],
      breakdown: { cartoesNovos: 5, origem: 1 },
      reason: [
        '5 cartões novos do Ofício da matéria nova de hoje',
        'entram 5 de 10, pelo limite de 5 cartões novos por dia',
      ],
    });
  });

  test('Ofício sem nenhuma tentativa (leitura não feita) não entra', () => {
    const state = makeState({
      skills: [makeSkill({ id: 'A' }), makeSkill({ id: 'B' })],
      memory: [...freshCards('A', 2), ...freshCards('B', 2)],
      attempts: [triedAt('B')],
    });
    expect(idsOf(state, ['A', 'B'])).toEqual([['B', ['B-k01', 'B-k02']]]);
  });

  test('matéria arquivada não entra', () => {
    const state = makeState({
      skills: [makeSkill({ id: 'A' }), makeSkill({ id: 'B', subjectId: 'velha' })],
      subjects: [
        { id: 'materia', weight: 100, archived: false },
        { id: 'velha', weight: 0, archived: true },
      ],
      memory: [...freshCards('A', 1), ...freshCards('B', 1)],
      attempts: [triedAt('A'), triedAt('B')],
    });
    expect(idsOf(state)).toEqual([['A', ['A-k01']]]);
  });

  test('só cartão sem revisão agendada: exercício e cartão com FSRS ficam fora', () => {
    const state = makeState({
      skills: [makeSkill({ id: 'A' })],
      memory: [
        makeItem('A-e01'),
        makeItem('A-k01', { kind: 'cartao', dueAt: '2026-12-30T15:00:00.000Z' }),
        makeItem('A-k02', { kind: 'cartao' }),
      ],
      attempts: [triedAt('A')],
    });
    expect(idsOf(state)).toEqual([['A', ['A-k02']]]);
  });

  test('ordem: bloco 2, depois aguardando, depois os outros pela primeira tentativa', () => {
    const skills = ['A', 'B', 'C', 'D', 'E'].map((id) => makeSkill({ id }));
    const state = makeState({
      skills,
      memory: skills.flatMap((skill) => freshCards(skill.id, 1)),
      attempts: [
        triedAt('A', YESTERDAY),
        triedAt('B', LAST_WEEK), // mais antigo que o A
        triedAt('C'),
        triedAt('D'),
        triedAt('E'),
      ],
    });
    expect(idsOf(state, ['E', 'D'], ['C']).map(([skillId]) => skillId)).toEqual([
      'E', // a ordem do bloco 2 é a da lista recebida
      'D',
      'C',
      'B',
      'A',
    ]);
    const origins = orderNewCards(state, [], []).map((entry) => entry.reason[0]);
    expect(origins.every((reason) => reason === '1 cartão novo de Ofício já estudado')).toBe(true);
  });

  test('o limite atravessa os Ofícios: o primeiro leva o que tem, o próximo o resto', () => {
    const state = makeState({
      skills: [makeSkill({ id: 'A' }), makeSkill({ id: 'B' })],
      memory: [...freshCards('A', 3), ...freshCards('B', 4)],
      attempts: [triedAt('A'), triedAt('B', YESTERDAY)],
    });
    expect(idsOf(state)).toEqual([
      ['A', ['A-k01', 'A-k02', 'A-k03']],
      ['B', ['B-k01', 'B-k02']],
    ]);
  });

  test('dentro do Ofício, o nunca tentado antes do já visto com a solução', () => {
    const state = makeState({
      skills: [makeSkill({ id: 'A' })],
      memory: freshCards('A', 2),
      attempts: [cardAttempt('A-k01', YESTERDAY, { viewedSolution: true, grade: null })],
    });
    expect(idsOf(state)).toEqual([['A', ['A-k02', 'A-k01']]]);
  });
});

describe('newCardsTriedToday', () => {
  test('conta o cartão novo respondido hoje, não o que já tinha nota antes', () => {
    const state = makeState({
      attempts: [
        cardAttempt('novo', NOW),
        cardAttempt('velho', YESTERDAY),
        cardAttempt('velho', NOW),
        makeAttempt('exercicio', NOW),
      ],
    });
    expect([...newCardsTriedToday(state)]).toEqual(['novo']);
  });

  test('cartão de matéria arquivada respondido hoje não gasta o limite', () => {
    const state = makeState({
      skills: [makeSkill({ id: 'A' }), makeSkill({ id: 'B', subjectId: 'velha' })],
      subjects: [
        { id: 'materia', weight: 100, archived: false },
        { id: 'velha', weight: 0, archived: true },
      ],
      attempts: [cardAttempt('B-k01', NOW, { skillId: 'B' }), cardAttempt('A-k01', NOW)],
    });
    expect([...newCardsTriedToday(state)]).toEqual(['A-k01']);
  });

  test('tentativa depois de `now` não conta', () => {
    const state = makeState({ attempts: [cardAttempt('depois', '2026-12-15T16:00:00.000Z')] });
    expect(newCardsTriedToday(state).size).toBe(0);
  });
});

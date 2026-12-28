import { describe, expect, test } from 'vitest';
import { FREE_PRACTICE_ITEMS } from '../params';
import { ALL_PROOFS, makeAttempt, makeItem, makeSkill, makeState } from '../testing/builders';
import type { StateSnapshot } from '../types';
import { freePractice, isFreePracticeItem } from './free-practice';
import { planSession } from './session';

// NOW é 15/12 às 12h em São Paulo. Os itens vencem daqui a 10 dias, e o Ofício está provado:
// a sessão do dia não tem nada (D-151).
const LATER = '2026-12-25T15:00:00.000Z'; // 10 dias: intervalo longo
const SOON = '2026-12-18T15:00:00.000Z'; // 3 dias
const BEFORE = '2026-12-10T15:00:00.000Z';

function doneState(overrides: Partial<StateSnapshot> = {}): StateSnapshot {
  return makeState({
    skills: [makeSkill({ proofs: ALL_PROOFS })],
    memory: [makeItem('a', { dueAt: LATER })],
    attempts: [makeAttempt('a', BEFORE)],
    ...overrides,
  });
}

const listOf = (state: StateSnapshot) => freePractice(state, planSession(state, 'completa'));

describe('prática livre (D-151)', () => {
  test('com a sessão do dia vazia, traz o já respondido que não vence hoje', () => {
    const state = doneState();
    expect(planSession(state, 'completa').blocks.every((block) => block.skipped)).toBe(true);
    expect(listOf(state)).toEqual({
      available: true,
      items: [{ itemId: 'a', skillId: 'A', dueAt: LATER }],
      reason: ['a sessão de hoje acabou: a prática conta para a ofensiva e não muda mais nada'],
    });
  });

  test('com a sessão por fazer, não aparece', () => {
    const state = doneState({
      memory: [makeItem('a', { dueAt: LATER }), makeItem('v', { dueAt: BEFORE })],
      attempts: [makeAttempt('a', BEFORE), makeAttempt('v', '2026-12-05T15:00:00.000Z')],
    });
    expect(listOf(state)).toEqual({
      available: false,
      items: [],
      reason: ['a sessão de hoje ainda tem o que fazer'],
    });
  });

  test('deixa de fora o inédito, a Explicação, o que vence hoje e a matéria arquivada', () => {
    const state = doneState({
      skills: [makeSkill({ proofs: ALL_PROOFS }), makeSkill({ id: 'Z', subjectId: 'velha' })],
      subjects: [
        { id: 'materia', weight: 100, archived: false },
        { id: 'velha', weight: 0, archived: true },
      ],
      memory: [
        makeItem('a', { dueAt: LATER }),
        makeItem('inedito', { dueAt: LATER }),
        makeItem('x', { dueAt: LATER, dimension: 'explicacao' }),
        makeItem('hoje', { dueAt: '2026-12-15T20:00:00.000Z' }),
        makeItem('semcartao'),
        makeItem('z', { dueAt: LATER, skillId: 'Z' }),
      ],
      attempts: ['a', 'x', 'hoje', 'semcartao', 'z'].map((id) =>
        makeAttempt(id, BEFORE, { skillId: id === 'z' ? 'Z' : 'A' }),
      ),
    });
    expect(
      ['a', 'inedito', 'x', 'hoje', 'semcartao', 'z'].filter((id) => isFreePracticeItem(state, id)),
    ).toEqual(['a']);
  });

  test('perto da revisão, só a dimensão já provada no Ofício', () => {
    const state = doneState({
      skills: [makeSkill({ proofs: ['conceitual'] })],
      memory: [
        makeItem('provada', { dueAt: SOON, dimension: 'conceitual' }),
        makeItem('sem-prova', { dueAt: SOON, dimension: 'fluencia' }),
        makeItem('geral', { dueAt: SOON }),
        makeItem('longe', { dueAt: LATER, dimension: 'fluencia' }),
      ],
      attempts: ['provada', 'sem-prova', 'geral', 'longe'].map((id) => makeAttempt(id, BEFORE)),
    });
    expect(
      ['provada', 'sem-prova', 'geral', 'longe'].filter((id) => isFreePracticeItem(state, id)),
    ).toEqual(['provada', 'longe']);
  });

  test('o que vence mais cedo primeiro, até o limite, com cartões', () => {
    const n = FREE_PRACTICE_ITEMS + 2;
    const ids = Array.from({ length: n }, (_, i) => `i${String(i).padStart(2, '0')}`);
    const state = doneState({
      memory: ids.map((id, i) =>
        makeItem(id, {
          kind: i % 2 === 0 ? 'cartao' : 'aberta',
          dueAt: new Date(Date.parse(LATER) + (n - i) * 86_400_000).toISOString(),
        }),
      ),
      attempts: ids.map((id) => makeAttempt(id, BEFORE)),
    });
    const { items } = listOf(state);
    expect(items).toHaveLength(FREE_PRACTICE_ITEMS);
    expect(items[0]?.itemId).toBe(ids.at(-1));
    expect(items.map((item) => item.dueAt)).toEqual([...items.map((item) => item.dueAt)].sort());
  });

  test('sem nada respondido antes, a sessão vazia não tem prática', () => {
    const state = doneState({ attempts: [] });
    expect(listOf(state)).toMatchObject({
      available: false,
      items: [],
      reason: ['nada respondido antes para praticar'],
    });
  });
});

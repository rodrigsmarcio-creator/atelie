import { describe, expect, test } from 'vitest';
import fixture from '../../test/fixtures/seed.json';
import { ALL_PROOFS, makeItem, makeSkill, makeState, NOW, seededRng } from '../testing/builders';
import { expectDeterministic } from '../testing/expect-deterministic';
import type { DaySession, SessionMode, StateSnapshot } from '../types';
import { planSession } from './session';

// Casos de borda e determinismo (docs/03-gregor.md, seções 5 e 11).

const seed = fixture as StateSnapshot;
const newcomer: StateSnapshot = {
  ...seed,
  skills: seed.skills.map((skill) => ({ ...skill, proofs: [], errors: [] })),
  memory: seed.memory.map((item) => ({ ...item, card: null })),
  attempts: [],
};
const MODES: SessionMode[] = ['completa', 'curta'];
const nameOf = new Map(seed.skills.map((skill) => [skill.id, skill.name]));

describe.each(MODES)('modo %s', (mode) => {
  const plan = (state: StateSnapshot) => planSession(state, mode);
  const skipped = (session: DaySession) => session.blocks.map((block) => block.skipped);

  test('usuário novo: só o bloco 2, com o primeiro Ofício de cada matéria', () => {
    const session = plan(newcomer);
    expect(skipped(session)).toEqual([true, false, true, true]);
    const minutes = mode === 'completa' ? [30, 20] : [15, 10]; // pelo peso 60/40 (D-123)
    expect(session.blocks[1]?.items.map((i) => [nameOf.get(i.skillId), i.minutes])).toEqual([
      ['Derivada e regra da potência', minutes[0]],
      ['Endereço IPv4 e máscara', minutes[1]],
    ]);
  });

  test.each([
    ['snapshot vazio', makeState({ subjects: [] })],
    ['tudo Dominado e nada vencido', makeState({ skills: [makeSkill({ proofs: ALL_PROOFS })] })],
  ])('%s: 4 blocos pulados e o motivo geral', (_name, state) => {
    const session = plan(state);
    expect(skipped(session)).toEqual([true, true, true, true]);
    expect(session.reason).toEqual(['nada a estudar agora']);
    expect(session.blocks.every((block) => block.reason.length > 0)).toBe(true);
  });

  test('nada disponível: bloco 2 pulado, e a revisão segue mesmo com o Ofício bloqueado', () => {
    // Um prende o outro: a importação recusa ciclo, mas a sessão não pode travar.
    const state = makeState({
      skills: [makeSkill({ id: 'A', prereqIds: ['B'] }), makeSkill({ id: 'B', prereqIds: ['A'] })],
      memory: [makeItem('a', { dueAt: NOW })],
    });
    const session = plan(state);
    expect(skipped(session)).toEqual([false, true, true, true]);
    expect(session.blocks[1]?.reason).toEqual(['nenhum Ofício disponível nem em andamento']);
  });

  test('todo bloco e todo Ofício têm motivo; o Ofício, também breakdown', () => {
    for (const state of [seed, newcomer]) {
      const { blocks, reason } = plan(state);
      expect(reason).not.toEqual([]);
      expect(blocks.map((block) => block.block)).toEqual([1, 2, 3, 4]);
      for (const block of blocks) {
        expect(block.reason).not.toEqual([]);
        for (const item of block.items) {
          expect(item.reason).not.toEqual([]);
          expect(Object.keys(item.breakdown)).not.toEqual([]);
        }
      }
    }
  });

  test('determinístico, com e sem sorteio', () => {
    expectDeterministic(plan, seed);
    expectDeterministic(plan, newcomer);
    expectDeterministic((state) => planSession(state, mode, seededRng(42)), seed);
  });

  test('a entrada em outra ordem dá a mesma sessão', () => {
    for (const state of [seed, newcomer]) {
      const reversed: StateSnapshot = {
        ...state,
        skills: [...state.skills].reverse(),
        memory: [...state.memory].reverse(),
        subjects: [...state.subjects].reverse(),
        attempts: [...state.attempts].reverse(),
      };
      expect(plan(reversed)).toEqual(plan(state));
    }
  });

  test('o sorteio muda só a ordem dos itens dentro do Ofício', () => {
    // Troca cada lista de itens pela versão ordenada: o resto tem de ser idêntico.
    const sortItems = (session: DaySession) => ({
      ...session,
      blocks: session.blocks.map((block) => ({
        ...block,
        items: block.items.map((item) => ({
          ...item,
          itemIds: [...item.itemIds].sort(),
          exercises: [...item.exercises].sort((a, b) => (a.itemId < b.itemId ? -1 : 1)),
        })),
      })),
    });
    const plain = sortItems(plan(seed));
    const sessions = [1, 2, 3, 4, 5].map((n) => planSession(seed, mode, seededRng(n)));
    for (const session of sessions) expect(sortItems(session)).toEqual(plain);
    expect(new Set(sessions.map((s) => JSON.stringify(s))).size).toBeGreaterThan(1);
  });
});

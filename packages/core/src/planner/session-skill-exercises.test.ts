import { describe, expect, test } from 'vitest';
import fixture from '../../test/fixtures/seed.json';
import { skillStatus } from '../mastery/status';
import { makeAttempt, makeItem, makeSkill, makeState } from '../testing/builders';
import type { DaySession, SessionBlock, StateSnapshot } from '../types';
import { activeSkills } from './queue';
import { planSession, skillExercises } from './session';
import { FLUENCY_PER_DAY, fluencyDoneToday } from './study-list';

// Os exercícios de qualquer Ofício aberto pela Fila de hoje (ATL-242, D-142, D-147).

const seed = fixture as StateSnapshot;
const YESTERDAY = '2026-12-14T15:00:00.000Z';

const fluencyOf = (state: StateSnapshot, skillId: string, ids: readonly string[]) =>
  ids.filter((id) =>
    state.memory.some(
      (item) => item.itemId === id && item.skillId === skillId && item.dimension === 'fluencia',
    ),
  ).length;

describe('skillExercises com o seed', () => {
  const session = planSession(seed, 'completa');
  const studied = session.blocks[1]?.items ?? [];
  const available = activeSkills(seed).filter(
    (skill) => skillStatus(skill, seed.skills).status !== 'bloqueado',
  );

  test('no bloco 2: a mesma lista e os mesmos minutos da sessão', () => {
    expect(studied.length).toBeGreaterThan(0);
    for (const item of studied) {
      const skill = seed.skills.find(({ id }) => id === item.skillId);
      if (skill === undefined) throw new Error('Ofício da sessão sumiu');
      expect(skillExercises(seed, skill, session)).toMatchObject({
        inSession: true,
        minutes: item.minutes,
        learnMinutes: item.learnMinutes,
        exercises: item.exercises,
      });
    }
  });

  test('fora do bloco 2: o tempo do Ofício, sem repetir os outros blocos nem passar do teto', () => {
    const outside = available.filter((skill) => !studied.some((i) => i.skillId === skill.id));
    expect(outside.length).toBeGreaterThan(0);
    const used = session.blocks.flatMap((block) => block.items.flatMap((i) => i.itemIds));
    for (const skill of outside) {
      const list = skillExercises(seed, skill, session);
      expect(list.inSession).toBe(false);
      expect(list.minutes).toBe(skill.estimatedMinutes);
      expect(list.reason[0]).toContain('o tempo estimado do Ofício');
      const ids = list.exercises.map(({ itemId }) => itemId);
      expect(ids.filter((id) => used.includes(id))).toEqual([]);
      expect(new Set(ids).size).toBe(ids.length);
      const spent = list.exercises.reduce((sum, { minutes }) => sum + minutes, 0);
      expect(spent).toBeLessThanOrEqual(list.minutes - list.learnMinutes);
      // O teto vale para o Ofício que ainda não provou a Fluência (D-122).
      if (!skill.proofs.some(({ kind }) => kind === 'fluencia')) {
        const fluency =
          fluencyOf(seed, skill.id, ids) +
          fluencyOf(seed, skill.id, used) +
          fluencyDoneToday(skill.id, seed);
        expect(fluency).toBeLessThanOrEqual(FLUENCY_PER_DAY);
      }
    }
  });
});

describe('skillExercises montado à mão', () => {
  const fluencyItems = Array.from({ length: 8 }, (_, i) =>
    makeItem(`f${i + 1}`, { dimension: 'fluencia', kind: 'multipla_escolha' }),
  );
  const state = makeState({
    skills: [makeSkill({ proofs: ['autonomia'], estimatedMinutes: 30 })],
    memory: fluencyItems,
    attempts: [makeAttempt('x', YESTERDAY, { skillId: 'outro' })],
  });
  const base = planSession(state, 'completa');
  // Uma sessão em que o Ofício A está fora do bloco 2 e tem 4 de Fluência no bloco 1.
  const withBlocks = (blocks: SessionBlock[]): DaySession => ({ ...base, blocks });
  const reviewBlock = (itemIds: string[]): SessionBlock => ({
    block: 1,
    kind: 'revisao_previa',
    minutes: 8,
    items: [
      {
        skillId: 'A',
        itemIds,
        minutes: 8,
        learnMinutes: 0,
        exercises: [],
        reason: [],
        breakdown: {},
      },
    ],
    skipped: false,
    reason: [],
  });
  const skill = state.skills[0];
  if (skill === undefined) throw new Error('sem Ofício');

  test('tira os itens do bloco 1 e só põe o que cabe no teto de Fluência do dia', () => {
    // A lista sozinha traria f1 a f6; o bloco 1 já tem f5 a f8.
    const inBlock = ['f5', 'f6', 'f7', 'f8'];
    const list = skillExercises(state, skill, withBlocks([reviewBlock(inBlock)]));
    const ids = list.exercises.map(({ itemId }) => itemId);
    expect(ids.some((id) => inBlock.includes(id))).toBe(false);
    expect(fluencyOf(state, 'A', ids)).toBe(FLUENCY_PER_DAY - 4);
    const reason = list.reason.join(' | ');
    expect(reason).toContain('2 exercícios já estão em outro bloco de hoje');
    expect(reason).toContain('2 exercícios de Fluência para amanhã');
  });

  test('sem nada nos outros blocos, a Fluência vai até o teto', () => {
    const list = skillExercises(state, skill, withBlocks([]));
    expect(
      fluencyOf(
        state,
        'A',
        list.exercises.map(({ itemId }) => itemId),
      ),
    ).toBe(FLUENCY_PER_DAY);
    expect(list.reason.join()).not.toContain('outro bloco');
  });

  test('Ofício novo com texto fora do bloco 2: a fase Aprender sai dos minutos dele', () => {
    const fresh = makeSkill({ hasStudy: true, estimatedMinutes: 25 });
    const list = skillExercises({ ...state, skills: [fresh] }, fresh, withBlocks([]));
    expect(list).toMatchObject({ inSession: false, minutes: 25, learnMinutes: 10 });
    expect(list.reason).toContain('fase Aprender: 10 min de leitura antes da prova');
  });

  test('mesma entrada, mesma lista', () => {
    const session = withBlocks([reviewBlock(['f1'])]);
    expect(skillExercises(state, skill, session)).toEqual(skillExercises(state, skill, session));
  });
});

import { dueItems, isFreePracticeItem, planSession } from '@atelie/core';
import { eq } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, test } from 'vitest';
import { rebuildMemory } from '../rebuild-memory';
import { memoryStates, proofs, reviewLogs, skills, subjects } from '../schema';
import { seedDatabase } from '../seed';
import { openMigratedDrizzle } from '../test-db';
import { getFreePractice } from './free-practice';
import { getProgress } from './progress';
import { recordReview, type ReviewInput } from './record-review';
import { getStateSnapshot } from './snapshot';

// Prática livre (ATL-224, D-140, D-151): grava a tentativa marcada, que só a ofensiva conta.

const NOW = '2026-12-15T15:00:00.000Z';
const TOMORROW = '2026-12-16T15:00:00.000Z';
const TZ = 'America/Sao_Paulo';

let db: Awaited<ReturnType<typeof openMigratedDrizzle>>;
let next: number;
beforeEach(async () => {
  db = await openMigratedDrizzle();
  await seedDatabase(db, NOW);
  next = 0;
});
afterEach(() => db.$client.close());

const snapshot = (now = NOW) => getStateSnapshot(db, now, TZ);
const input = (itemId: string, overrides: Partial<ReviewInput> = {}): ReviewInput => {
  next += 1;
  return {
    id: `01KPRATICALIVRE${String(next).padStart(11, '0')}`,
    itemId,
    mode: 'sessao',
    answerMs: 20_000,
    viewedSolution: false,
    timed: false,
    freePractice: true,
    ...overrides,
  };
};
const refusal = async (data: ReviewInput) => {
  const result = await recordReview(db, data, NOW);
  return result.status === 'recusada' ? `${result.code}: ${result.message}` : 'ok';
};
const FORA = expect.stringMatching(/^fora_da_pratica_livre: /);

// Um item aberto (o app não corrige: o aluno diz se acertou), elegível no seed.
async function openItem(now = NOW) {
  const state = await snapshot(now);
  const item = state.memory.find(
    (m) =>
      m.kind === 'aberta' && m.dimension !== 'explicacao' && isFreePracticeItem(state, m.itemId),
  );
  if (item === undefined) throw new Error('o seed não tem item aberto para a prática livre');
  return item;
}

// Tudo o que o Gregor lê ou grava, menos a ofensiva.
async function everything(now = NOW) {
  const state = await snapshot(now);
  const { xp, level } = await getProgress(db, now);
  return {
    state,
    progress: { xp, level },
    tomorrow: planSession(await snapshot(TOMORROW), 'completa'),
    memory: await db.select().from(memoryStates).orderBy(memoryStates.itemId),
    proofs: await db.select().from(proofs).orderBy(proofs.skillId, proofs.kind),
  };
}

describe('a prática livre só conta para a ofensiva', () => {
  test.each([true, false])('certa ou errada (%s), nada muda além da ofensiva', async (correct) => {
    const item = await openItem();
    const before = await everything();
    const streakBefore = (await getProgress(db, NOW)).streak;

    const result = await recordReview(db, input(item.itemId, { correct }), NOW);
    expect(result).toMatchObject({
      status: 'ok',
      replayed: false,
      outcome: {
        correct,
        awaitingGrade: false,
        proofsEarned: [],
        unlocked: [],
        dominated: false,
        xpGained: 0,
        nextDueAt: item.card?.dueAt,
        streak: { activeToday: true },
      },
    });
    const [log] = await db.select().from(reviewLogs).where(eq(reviewLogs.freePractice, true));
    expect(log).toMatchObject({ itemId: item.itemId, correct });

    expect(await everything()).toEqual(before);
    const streakAfter = (await getProgress(db, NOW)).streak;
    expect(streakAfter.activeToday).toBe(true);
    expect(streakAfter.current).toBe(
      streakBefore.activeToday ? streakBefore.current : streakBefore.current + 1,
    );

    // O `memory:rebuild` refaz o mesmo, sem a prática livre.
    expect(await rebuildMemory(db, { saveProofs: false })).toMatchObject({ status: 'refeita' });
    expect(await everything()).toEqual(before);
  });

  test('o reenvio devolve o mesmo; o mesmo ID como tentativa comum é outra tentativa', async () => {
    const item = await openItem();
    const data = input(item.itemId, { correct: true });
    const first = await recordReview(db, data, NOW);
    expect(await recordReview(db, data, NOW)).toEqual({
      ...first,
      replayed: true,
    });
    expect(await refusal({ ...data, freePractice: false })).toMatch(/^tentativa_diferente: /);
  });

  test('o reenvio depois de uma tentativa comum do mesmo item devolve a revisão de antes', async () => {
    const item = await openItem();
    const data = input(item.itemId, { correct: true });
    const first = await recordReview(db, data, NOW);
    const later = '2026-12-15T16:00:00.000Z';
    await recordReview(db, input(item.itemId, { correct: false, freePractice: false }), later);
    expect(await recordReview(db, data, later)).toEqual({ ...first, replayed: true });
  });

  test('num dia sem nenhuma tentativa, a prática livre mantém a ofensiva', async () => {
    const before = (await getProgress(db, TOMORROW)).streak;
    expect(before.activeToday).toBe(false);
    const item = await openItem(TOMORROW);
    const result = await recordReview(db, input(item.itemId, { correct: true }), TOMORROW);
    const after = (await getProgress(db, TOMORROW)).streak;
    expect(after).toEqual({
      ...before,
      current: before.current + 1,
      activeToday: true,
      best: Math.max(before.best, before.current + 1),
    });
    expect(result).toMatchObject({ status: 'ok', outcome: { streak: after, xpGained: 0 } });
  });
});

describe('o que a prática livre recusa', () => {
  test('Explicação, item inédito, item que vence hoje e rodada de problemas', async () => {
    const state = await snapshot();
    const answered = new Set(state.attempts.map((attempt) => attempt.itemId));
    const explanation = state.memory.find(
      (m) => m.dimension === 'explicacao' && answered.has(m.itemId),
    );
    const fresh = state.memory.find(
      (m) => m.kind === 'aberta' && m.dimension === null && !answered.has(m.itemId),
    );
    const due = dueItems(state).find(({ itemId }) =>
      state.memory.some((m) => m.itemId === itemId && m.kind === 'aberta'),
    );
    const problem = state.memory.find(
      (m) => m.dimension === 'problemas' && isFreePracticeItem(state, m.itemId),
    );
    expect([explanation, fresh, due].every((found) => found !== undefined)).toBe(true);

    expect(
      await refusal(input(explanation?.itemId ?? '', { response: 'texto', followupAnswer: 'r' })),
    ).toEqual(FORA);
    expect(await refusal(input(fresh?.itemId ?? '', { correct: true }))).toEqual(FORA);
    expect(await refusal(input(due?.itemId ?? '', { correct: true }))).toEqual(FORA);
    expect(
      await refusal(
        input(problem?.itemId ?? '', { correct: true, roundId: '01KRODADA00000000000000000' }),
      ),
    ).toBe('campos_do_item: a prática livre não tem rodada ("round_id")');
    expect(await db.select().from(reviewLogs).where(eq(reviewLogs.freePractice, true))).toEqual([]);
  });
});

test('matéria arquivada: o item sai da prática livre', async () => {
  const item = await openItem();
  const [{ subjectId } = { subjectId: '' }] = await db
    .select({ subjectId: skills.subjectId })
    .from(skills)
    .where(eq(skills.id, item.skillId));
  await db.update(subjects).set({ archivedAt: NOW }).where(eq(subjects.id, subjectId));
  expect(await refusal(input(item.itemId, { correct: true }))).toEqual(FORA);
});

describe('a lista da prática livre', () => {
  test('com a sessão do seed por fazer, não aparece', async () => {
    expect(await getFreePractice(db, NOW, 'completa')).toEqual({
      available: false,
      items: [],
      reason: ['a sessão de hoje ainda tem o que fazer'],
    });
  });
});

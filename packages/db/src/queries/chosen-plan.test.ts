import { recommendPlan } from '@atelie/core';
import { eq } from 'drizzle-orm';
import { afterEach, beforeEach, expect, test } from 'vitest';
import { plans, reviewLogs, settings, subjects } from '../schema';
import { seedDatabase } from '../seed';
import { baseRows, insertRow, openMigratedDrizzle } from '../test-db';
import { CHOSEN_PLAN_KEY } from './chosen-plan';
import { clearDayPlan, getDaySession, saveChosenPlan } from './plans';
import { getSetting, setSetting } from './settings';
import { getStateSnapshot } from './snapshot';

const NOW = '2026-12-15T15:00:00.000Z';
const LATER = '2026-12-16T02:59:00.000Z'; // 23h59 do mesmo dia em São Paulo
const TOMORROW = '2026-12-16T03:00:00.000Z';
const PLAN = { mode: 'completa', minutes: 30 } as const;

let db: Awaited<ReturnType<typeof openMigratedDrizzle>>;
beforeEach(async () => {
  db = await openMigratedDrizzle();
  await seedDatabase(db, NOW);
});
afterEach(() => {
  db.$client.close();
});

const settingRows = () => db.select().from(settings).where(eq(settings.key, CHOSEN_PLAN_KEY));
const subjectRows = () =>
  db.select({ id: subjects.id, name: subjects.name }).from(subjects).orderBy(subjects.name);

test('sem escolha: chosen nulo, o recomendado do modo e as opções', async () => {
  const session = await getDaySession(db, NOW, 'curta');
  const state = await getStateSnapshot(db, NOW, 'America/Sao_Paulo');
  expect(session.chosen).toBeNull();
  expect(session.recommended).toEqual(recommendPlan(state, 'curta'));
  expect(session.recommended).toEqual(session.plan);
  expect(session.options).toEqual({
    subjects: (await subjectRows()).map(({ id, name }) => ({
      subjectId: id,
      name,
      archived: false,
    })),
    minutes: {
      completa: recommendPlan(state, 'completa').minutes,
      curta: recommendPlan(state, 'curta').minutes,
      max: 240,
    },
    methods: Object.keys(session.recommended.methods),
  });
});

test('a escolha de hoje manda na sessão, com outro hash, e se refaz igual no mesmo dia', async () => {
  const before = await getDaySession(db, NOW, 'completa');
  const saved = await saveChosenPlan(db, NOW, PLAN);
  expect(saved.chosen).toEqual(PLAN);
  expect(saved.plan.source).toBe('personalizado');
  expect(saved.plan.minutes).toBe(30);
  expect(saved.planId).not.toBe(before.planId);
  // O `mode` da busca só troca o recomendado mostrado.
  const later = await getDaySession(db, LATER, 'curta');
  const { recommended, ...rest } = later;
  const { recommended: savedRecommended, ...savedRest } = saved;
  expect(rest).toEqual(savedRest);
  expect(recommended.minutes).toBe(saved.options.minutes.curta);
  expect(savedRecommended.minutes).toBe(saved.options.minutes.completa);
  const hashes = (await db.select().from(plans)).map((plan) => plan.stateHash);
  expect(new Set(hashes).size).toBe(2);
});

test('a escolha de ontem e o valor ilegível são ignorados, sem erro', async () => {
  await saveChosenPlan(db, NOW, PLAN);
  expect((await getDaySession(db, TOMORROW, 'completa')).chosen).toBeNull();
  for (const value of ['lixo', { dia: '2026-12-15', plano: { minutes: 'x' } }, { dia: 1 }]) {
    await setSetting(db, CHOSEN_PLAN_KEY, value);
    const session = await getDaySession(db, NOW, 'completa');
    expect(session.chosen).toBeNull();
    expect(session.plan.source).toBe('recomendado');
  }
});

test('trocar no mesmo dia deixa uma linha, e vale a segunda escolha', async () => {
  await saveChosenPlan(db, NOW, PLAN);
  const second = await saveChosenPlan(db, LATER, { mode: 'curta', minutes: 20 });
  expect(await settingRows()).toHaveLength(1);
  expect(second.chosen).toEqual({ mode: 'curta', minutes: 20 });
  expect((await getDaySession(db, LATER, 'completa')).chosen).toEqual(second.chosen);
});

test('forma canônica: as mesmas escolhas em outra ordem gravam o mesmo valor', async () => {
  const [subject] = await subjectRows();
  const id = subject?.id ?? '';
  await saveChosenPlan(db, NOW, {
    methods: { cartoes: 5, leitura: 10 },
    subjects: [{ minutes: 15, subjectId: id }],
    minutes: 20,
    mode: 'curta',
  });
  const first = JSON.stringify(await getSetting(db, CHOSEN_PLAN_KEY));
  const a = (await getDaySession(db, NOW, 'curta')).planId;
  await saveChosenPlan(db, NOW, {
    mode: 'curta',
    minutes: 20,
    subjects: [{ subjectId: id, minutes: 15 }],
    methods: { leitura: 10, cartoes: 5 },
  });
  expect(JSON.stringify(await getSetting(db, CHOSEN_PLAN_KEY))).toBe(first);
  expect(first).toBe(
    JSON.stringify({
      dia: '2026-12-15',
      plano: {
        mode: 'curta',
        minutes: 20,
        subjects: [{ subjectId: id, minutes: 15 }],
        methods: { leitura: 10, cartoes: 5 },
      },
    }),
  );
  expect((await getDaySession(db, NOW, 'curta')).planId).toBe(a);
});

test('sem escolha, só o modo ou nada não grava e dá a sessão do modo', async () => {
  const curta = await getDaySession(db, NOW, 'curta');
  const saved = await saveChosenPlan(db, NOW, { mode: 'curta' });
  expect(await settingRows()).toEqual([]);
  expect(saved.chosen).toBeNull();
  expect(saved.planId).toBe(curta.planId);
  const empty = await saveChosenPlan(db, NOW, { subjects: [], methods: {} });
  expect(await settingRows()).toEqual([]);
  expect(empty.planId).toBe((await getDaySession(db, NOW, 'completa')).planId);
});

test('"Começar" sem mexer não apaga a escolha: só o modo troca só o modo (D-139)', async () => {
  const saved = await saveChosenPlan(db, NOW, PLAN);
  // O mesmo modo, ou `{}`: nada muda, nem o plano.
  const same = await saveChosenPlan(db, NOW, { mode: 'completa' });
  const empty = await saveChosenPlan(db, NOW, {});
  expect([same.planId, empty.planId]).toEqual([saved.planId, saved.planId]);
  expect(empty.chosen).toEqual(PLAN);
  // Outro modo: a escolha fica, com o modo novo, e o `recommended` é o dele.
  const curta = await saveChosenPlan(db, NOW, { mode: 'curta' });
  expect(curta.chosen).toEqual({ ...PLAN, mode: 'curta' });
  expect(curta.recommended.minutes).toBe(
    (await getDaySession(db, NOW, 'curta')).recommended.minutes,
  );
  expect(await settingRows()).toHaveLength(1);
  // `{}` depois da troca mantém a Curta.
  expect((await saveChosenPlan(db, NOW, {})).chosen).toEqual({ ...PLAN, mode: 'curta' });
});

test('clearDayPlan apaga a escolha e dá a sessão do modo; repetido, o mesmo', async () => {
  const curta = await getDaySession(db, NOW, 'curta');
  await saveChosenPlan(db, NOW, PLAN);
  const cleared = await clearDayPlan(db, NOW, 'curta');
  expect(await settingRows()).toEqual([]);
  expect(cleared.chosen).toBeNull();
  expect(cleared.planId).toBe(curta.planId);
  expect(await clearDayPlan(db, NOW, 'curta')).toEqual(cleared);
});

test('a escolha sobrevive a uma resposta gravada: plano novo, mesma escolha', async () => {
  const before = await saveChosenPlan(db, NOW, PLAN);
  const [log] = await db.select().from(reviewLogs).limit(1);
  await insertRow(db.$client, 'review_logs', {
    ...baseRows.review_logs,
    id: 'nova',
    item_id: log?.itemId ?? '',
    skill_id: log?.skillId ?? '',
    reviewed_at: NOW,
  });
  const after = await getDaySession(db, LATER, 'completa');
  expect(after.planId).not.toBe(before.planId);
  expect(after.chosen).toEqual(PLAN);
  expect(after.plan.source).toBe('personalizado');
});

test('matéria arquivada: fora das opções, salvo se está na escolha', async () => {
  const [archived, active] = await subjectRows();
  const id = archived?.id ?? '';
  await db.update(subjects).set({ archivedAt: NOW }).where(eq(subjects.id, id));
  const plain = await getDaySession(db, NOW, 'completa');
  expect(plain.options.subjects).toEqual([
    { subjectId: active?.id, name: active?.name, archived: false },
  ]);
  const chosen = await saveChosenPlan(db, NOW, { minutes: 30, subjects: [{ subjectId: id }] });
  expect(chosen.options.subjects).toEqual([
    { subjectId: active?.id, name: active?.name, archived: false },
    { subjectId: id, name: archived?.name, archived: true },
  ]);
  expect(chosen.notices).toContainEqual({ subjectId: id, text: 'arquivada, sai do plano' });
});

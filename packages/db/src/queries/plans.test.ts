import { planSession } from '@atelie/core';
import { eq } from 'drizzle-orm';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { planItems, plans, reviewLogs, skills } from '../schema';
import { seedDatabase } from '../seed';
import { baseRows, insertRow, openMigratedDrizzle, type Row, type TableName } from '../test-db';
import { getDaySession } from './plans';
import { getStateSnapshot } from './snapshot';

const NOW = '2026-12-15T15:00:00.000Z';
const LATER = '2026-12-16T02:59:00.000Z'; // 23h59 do mesmo dia em São Paulo
const TOMORROW = '2026-12-16T03:00:00.000Z';

let db: Awaited<ReturnType<typeof openMigratedDrizzle>>;
beforeEach(async () => {
  db = await openMigratedDrizzle();
  await seedDatabase(db, NOW);
});
afterEach(() => {
  vi.restoreAllMocks();
  db.$client.close();
});

const savedPlans = () => db.select().from(plans);
const savedItems = () => db.select().from(planItems).orderBy(planItems.block, planItems.position);

test('grava uma linha por item, e o bloco pulado como linha sem Ofício', async () => {
  const session = await getDaySession(db, NOW, 'completa');
  const { planId, recommended, chosen, options, ...rest } = session;
  expect(rest).toEqual(
    planSession(await getStateSnapshot(db, NOW, 'America/Sao_Paulo'), 'completa'),
  );
  // Os campos da janela (D-132) estão em chosen-plan.test.ts.
  expect({ recommended, chosen, methods: options.methods.length }).toEqual({
    recommended: rest.plan,
    chosen: null,
    methods: 4,
  });

  const [plan] = await savedPlans();
  expect(plan).toMatchObject({ id: planId, generatedAt: NOW, mode: 'completa' });
  expect(plan?.paramsJson).toEqual(session.params);
  const expected = session.blocks.flatMap<object>((block) =>
    block.skipped
      ? [{ block: block.block, skillId: null, skipped: true, reasonJson: block.reason }]
      : block.items.map((item) => ({
          block: block.block,
          skillId: item.skillId,
          skipped: false,
          itemIdsJson: item.itemIds,
          minutes: item.minutes,
          reasonJson: item.reason,
          breakdownJson: item.breakdown,
        })),
  );
  expect(await savedItems()).toMatchObject(expected);
});

test('sem escolha, o hash é o de antes do plano escolhido (D-132)', async () => {
  // Valor fixo: se a chave do hash mudar sem escolha, os planos já gravados refazem.
  // Quando atualizar: só quando a mudança refaz os planos de propósito (param novo ou mudado
  // em `params.ts`, campo novo no `StateSnapshot`, seed ou fixture mudados) e isso estiver
  // anotado na decisão do ticket. Mudou só a forma de calcular o dia ou a chave (ex.:
  // `dayKeyOf`, D-132)? O valor não muda: corrija o código, não o teste.
  await getDaySession(db, NOW, 'completa');
  const [plan] = await savedPlans();
  expect(plan?.stateHash).toBe('c879a818b157bae3c2d48a5dd31f07d4f8acab44a7fffa88d9cc53cb2948de6c');
});

test('banco sem conteúdo: 4 linhas puladas', async () => {
  const empty = await openMigratedDrizzle();
  await getDaySession(empty, NOW, 'curta');
  const rows = await empty.select().from(planItems);
  expect(rows.map(({ skipped, minutes }) => [skipped, minutes])).toEqual(Array(4).fill([true, 0]));
  empty.$client.close();
});

test('no mesmo dia e sem mudança, devolve o mesmo plano, com a leitura e os motivos', async () => {
  await db.update(skills).set({ studyExplanation: 'Texto de estudo.' });
  const first = await getDaySession(db, NOW, 'completa');
  expect(await getDaySession(db, LATER, 'completa')).toEqual(first);
  expect(await savedPlans()).toHaveLength(1);
});

test('o plano vale para o dia: o erro que sai da janela no meio dele não o muda', async () => {
  // Erro de 01/12 às 18h: ainda pesa ao meio-dia do dia 15, e não mais às 23h59. Os acertos
  // que viriam depois dele vão para antes: acertado, o exercício sairia do reforço para a
  // fixação nas duas horas (D-130).
  const { rows } = await db.$client.execute(
    'SELECT id, item_id FROM review_logs WHERE correct = 0 ORDER BY reviewed_at DESC LIMIT 1',
  );
  const [error] = rows;
  await db.$client.execute({
    sql: "UPDATE review_logs SET reviewed_at = '2026-11-30T15:00:00.000Z' WHERE item_id = ? AND id <> ? AND reviewed_at > '2026-12-01T21:00:00.000Z'",
    args: [String(error?.item_id), String(error?.id)],
  });
  await db.$client.execute({
    sql: "UPDATE review_logs SET reviewed_at = '2026-12-01T21:00:00.000Z' WHERE id = ?",
    args: [String(error?.id)],
  });
  const state = await getStateSnapshot(db, LATER, 'America/Sao_Paulo');
  const first = await getDaySession(db, NOW, 'completa');
  expect(planSession(state, 'completa').blocks).not.toEqual(first.blocks);
  expect(await getDaySession(db, LATER, 'completa')).toEqual(first);
});

test('plano novo no dia seguinte, em outro modo e depois de uma tentativa', async () => {
  const ids = [(await getDaySession(db, NOW, 'completa')).planId];
  ids.push((await getDaySession(db, NOW, 'curta')).planId);
  const [log] = await db.select().from(reviewLogs).limit(1);
  await insertRow(db.$client, 'review_logs', {
    ...baseRows.review_logs,
    id: 'nova',
    item_id: log?.itemId ?? '',
    skill_id: log?.skillId ?? '',
    reviewed_at: NOW,
  });
  ids.push((await getDaySession(db, LATER, 'completa')).planId);
  ids.push((await getDaySession(db, TOMORROW, 'completa')).planId);
  expect(new Set(ids).size).toBe(4);
  expect(await savedPlans()).toHaveLength(4);
});

test('a nota reprovada que chega no mesmo dia troca o plano e traz o Ofício de volta', async () => {
  // Banco à parte: um Ofício que só espera a nota da Jane na Explicação (D-119).
  const own = await openMigratedDrizzle();
  const add = (table: TableName, row: Row) => insertRow(own.$client, table, row);
  await add('programs', baseRows.programs);
  await add('subjects', { ...baseRows.subjects, weight: 100 });
  await add('skills', { ...baseRows.skills, not_applicable_json: '["problemas"]' });
  await add('items', baseRows.items);
  const text = { kind: 'aberta', options_json: null, dimension: 'explicacao', rubric_json: '{}' };
  await add('items', { ...baseRows.items, id: 'texto', ...text, followup: 'E se...?' });
  await add('review_logs', baseRows.review_logs);
  for (const kind of ['conceitual', 'fluencia', 'autonomia']) {
    await add('proofs', { ...baseRows.proofs, kind });
  }
  await add('review_logs', { ...baseRows.review_logs, id: 'log-2', item_id: 'texto', correct: 0 });

  const before = await getDaySession(own, NOW, 'completa');
  expect(before.waiting).toMatchObject([{ skillId: 'skill-1', causes: ['nota_da_jane'] }]);
  expect(before.blocks[1]?.skipped).toBe(true);

  // Nota baixa em tudo: reprovada, sem prova, e o Márcio pode tentar de novo.
  await add('imports', { ...baseRows.imports, ran_at: NOW });
  const zero = { correcao: 0, justificativa: 0, coerencia: 0, aplicacao: 0, limitacoes: 0 };
  await add('explanation_grades', {
    ...baseRows.explanation_grades,
    review_log_id: 'log-2',
    ...zero,
  });

  const after = await getDaySession(own, LATER, 'completa');
  expect(after.planId).not.toBe(before.planId);
  expect(after.waiting).toEqual([]);
  expect(after.blocks[1]?.items.map((item) => item.skillId)).toEqual(['skill-1']);
  own.$client.close();
});

test('duas chamadas juntas: a que grava depois encontra o plano da outra', async () => {
  const batch = db.batch.bind(db) as (...args: unknown[]) => Promise<never>;
  let winner: Awaited<ReturnType<typeof getDaySession>> | undefined;
  let calls = 0;
  vi.spyOn(db, 'batch').mockImplementation((async (...args: unknown[]) => {
    calls += 1;
    // A 1ª é a leitura do estado; antes da 2ª, a gravação, a outra chamada passa inteira.
    if (calls === 2) winner = await getDaySession(db, NOW, 'completa');
    return batch(...args);
  }) as never);
  const loser = await getDaySession(db, LATER, 'completa');
  expect(calls).toBe(4); // as duas leram e as duas tentaram gravar
  expect(loser).toEqual(winner);
  expect(await savedPlans()).toHaveLength(1);
  const items = await savedItems();
  expect(new Set(items.map((item) => item.planId))).toEqual(new Set([winner?.planId]));

  vi.restoreAllMocks();
  await db.delete(plans);
  const both = await Promise.all([1, 2].map(() => getDaySession(db, NOW, 'completa')));
  expect(both[0]).toEqual(both[1]);
  expect(await savedPlans()).toHaveLength(1);
});

test('falha no meio da gravação: nem o plano fica', async () => {
  await db.$client.execute(
    `CREATE TRIGGER falha BEFORE INSERT ON plan_items WHEN NEW.block = 4
     BEGIN SELECT RAISE(ABORT, 'parou'); END`,
  );
  await expect(getDaySession(db, NOW, 'completa')).rejects.toThrow();
  expect(await savedPlans()).toEqual([]);
  expect(await db.select().from(planItems).where(eq(planItems.block, 1))).toEqual([]);
});

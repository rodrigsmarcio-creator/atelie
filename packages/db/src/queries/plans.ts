import { createHash } from 'node:crypto';
import {
  planSession,
  type DaySession,
  type SessionBlock,
  type SessionItem,
  type SessionMode,
  type StateSnapshot,
} from '@atelie/core';
import { asc, eq, sql, type SQL } from 'drizzle-orm';
import type { Db } from '../client';
import { newId } from '../import/ids';
import { plans } from '../schema';
import { getTimezone } from './settings';
import { getStateSnapshot } from './snapshot';

/**
 * O plano vale para o dia (D-099): o hash leva o dia de calendário no lugar da hora. O
 * mesmo estado, no mesmo dia e com os mesmos parâmetros, é o mesmo plano.
 */
function hashOf({ now, ...state }: StateSnapshot, { mode, params }: DaySession): string {
  const day = new Intl.DateTimeFormat('en-CA', { timeZone: state.timezone }).format(new Date(now));
  return createHash('sha256').update(JSON.stringify({ day, mode, params, state })).digest('hex');
}

// Uma linha por item da sessão; o bloco pulado é uma linha sem Ofício (D-063).
function rowsOf(block: SessionBlock) {
  const row = (position: number, item: SessionItem | null) => ({
    block: block.block,
    kind: block.kind,
    position,
    skillId: item?.skillId ?? null,
    itemIds: item?.itemIds ?? [],
    minutes: item?.minutes ?? 0,
    reason: item?.reason ?? block.reason,
    breakdown: item?.breakdown ?? null,
  });
  return block.skipped ? [row(0, null)] : block.items.map((item, i) => row(i, item));
}

function insertPlan(db: Db, planId: string, hash: string, session: DaySession) {
  const { generatedAt: at, mode, params, blocks } = session;
  const insertItem = (row: ReturnType<typeof rowsOf>[number]): SQL => sql`
    INSERT INTO plan_items (id, plan_id, block, position, kind, skill_id, item_ids_json, minutes,
      skipped, reason_json, breakdown_json, created_at, updated_at)
    SELECT ${newId()}, ${planId}, ${row.block}, ${row.position}, ${row.kind}, ${row.skillId},
      ${JSON.stringify(row.itemIds)}, ${row.minutes}, ${row.skillId === null ? 1 : 0},
      ${JSON.stringify(row.reason)},
      ${row.breakdown === null ? null : JSON.stringify(row.breakdown)}, ${at}, ${at}
    WHERE EXISTS (SELECT 1 FROM plans WHERE id = ${planId})`;
  return [
    db.run(sql`
      INSERT INTO plans (id, generated_at, mode, params_json, state_hash)
      SELECT ${planId}, ${at}, ${mode}, ${JSON.stringify(params)}, ${hash}
      WHERE NOT EXISTS (SELECT 1 FROM plans WHERE state_hash = ${hash})`),
    // Só entram se o plano desta chamada entrou.
    ...blocks.flatMap(rowsOf).map((row) => db.run(insertItem(row))),
  ] as const;
}

export type PlannedSession = DaySession & { planId: string };

/**
 * A sessão do dia, gravada em `plans` e `plan_items`. Se o plano deste estado já existe,
 * nada é gravado, e a sessão é refeita com a hora dele: sai igual à primeira, com
 * `learnMinutes` e os motivos dos blocos, que as tabelas não guardam.
 */
export async function getDaySession(
  db: Db,
  now: string,
  mode: SessionMode,
): Promise<PlannedSession> {
  const state = await getStateSnapshot(db, now, await getTimezone(db));
  const session = planSession(state, mode);
  const hash = hashOf(state, session);
  const saved = () =>
    db
      .select({ id: plans.id, generatedAt: plans.generatedAt })
      .from(plans)
      .where(eq(plans.stateHash, hash))
      .orderBy(asc(plans.generatedAt), asc(plans.id))
      .limit(1);

  let [plan] = await saved();
  if (plan === undefined) {
    await db.batch([...insertPlan(db, newId(), hash, session)]);
    [plan] = await saved();
  }
  if (plan === undefined) throw new Error('o plano não foi gravado');
  return { planId: plan.id, ...planSession({ ...state, now: plan.generatedAt }, mode) };
}

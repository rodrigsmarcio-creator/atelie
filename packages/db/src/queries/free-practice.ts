import { freePractice, planSession, type FreePractice, type SessionMode } from '@atelie/core';
import type { Db } from '../client';
import { readChosenPlan } from './chosen-plan';
import { getTimezone } from './settings';
import { getStateSnapshot } from './snapshot';

/**
 * A prática livre de agora (D-151): aparece quando a sessão do dia, a escolhida ou a do
 * `mode`, não tem mais nada. Só os IDs: o conteúdo vem de `GET /api/items?ids=` (D-149).
 */
export async function getFreePractice(
  db: Db,
  now: string,
  mode: SessionMode,
): Promise<FreePractice> {
  const timezone = await getTimezone(db);
  // Fora do lote do snapshot, como em `getDaySession`: a escolha não é estado do Gregor.
  const chosen = await readChosenPlan(db, now, timezone);
  const state = await getStateSnapshot(db, now, timezone);
  return freePractice(state, planSession(state, chosen ?? mode));
}

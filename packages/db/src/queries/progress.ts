import { level, streak, totalXp } from '@atelie/core';
import type { Db } from '../client';
import { getTimezone } from './settings';
import { getStateSnapshot } from './snapshot';

/** O resumo do Painel e da Ficha: XP, nível e ofensiva, refeitos do histórico. */
export async function getProgress(db: Db, now: string) {
  const { attempts, timezone } = await getStateSnapshot(db, now, await getTimezone(db));
  const xp = totalXp(attempts, now, timezone);
  return { xp, ...level(xp), streak: streak(attempts, now, timezone) };
}

import { level, streak, totalXp } from '@atelie/core';
import type { Db } from '../client';
import { selectFreePractice } from './history';
import { getTimezone } from './settings';
import { getStateSnapshot } from './snapshot';

/**
 * O resumo do Painel e da Ficha: XP, nível e ofensiva, refeitos do histórico. A ofensiva soma
 * a prática livre, que o resto não conta (D-151).
 */
export async function getProgress(db: Db, now: string) {
  const timezone = await getTimezone(db);
  const [{ attempts }, free] = await Promise.all([
    getStateSnapshot(db, now, timezone),
    selectFreePractice(db),
  ]);
  const xp = totalXp(attempts, now, timezone);
  return { xp, ...level(xp), streak: streak([...attempts, ...free], now, timezone) };
}

import { level, masterySummary, streak, totalXp } from '@atelie/core';
import type { Db } from '../client';
import { selectFreePractice } from './history';
import { subjects } from '../schema';
import { getTimezone } from './settings';
import { getStateSnapshot } from './snapshot';

/**
 * O resumo do Painel e da Ficha: XP, nível e ofensiva, refeitos do histórico, e o domínio
 * geral e por matéria (D-148). A matéria leva o nome, que o Gregor não tem. A ofensiva soma a
 * prática livre, que o resto não conta (D-151).
 */
export async function getProgress(db: Db, now: string) {
  const userTimezone = await getTimezone(db);
  const [state, free] = await Promise.all([
    getStateSnapshot(db, now, userTimezone),
    selectFreePractice(db),
  ]);
  const { attempts, timezone } = state;
  const names = new Map(
    (await db.select({ id: subjects.id, name: subjects.name }).from(subjects)).map((row) => [
      row.id,
      row.name,
    ]),
  );
  const xp = totalXp(attempts, now, timezone);
  const { overall, subjects: bySubject } = masterySummary(state);
  return {
    xp,
    ...level(xp),
    streak: streak([...attempts, ...free], now, timezone),
    mastery: {
      overall,
      subjects: bySubject.map((subject) => ({
        ...subject,
        name: names.get(subject.subjectId) ?? '',
      })),
    },
  };
}

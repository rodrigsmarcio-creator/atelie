import { and, asc, eq, sql } from 'drizzle-orm';
import type { Db } from '../client';
import { explanationGrades, imports, items, reviewLogs } from '../schema';

// O histórico no formato do `derive-memory.ts`: as tentativas com os campos de prova do item
// e as notas da Jane. Sem `skillId`, o de todos os Ofícios.

/**
 * As tentativas que o Gregor lê: todas, menos a prática livre (D-151). É o filtro único das
 * leituras de `review_logs` que alimentam provas, FSRS, XP e sessão; só a ofensiva soma a
 * prática livre de volta, por `selectFreePractice`.
 */
export const countedLog = eq(reviewLogs.freePractice, false);

/** A contagem com o mesmo filtro, para a guarda do `memory:rebuild`, que lê por `selectLogs`. */
export const COUNTED_LOGS = sql`(SELECT count(*) FROM ${reviewLogs} WHERE ${countedLog})`;

/** A hora das tentativas de prática livre: só a ofensiva as conta (D-151). */
export const selectFreePractice = (db: Db) =>
  db
    .select({ at: reviewLogs.reviewedAt, openedAt: reviewLogs.openedAt })
    .from(reviewLogs)
    .where(eq(reviewLogs.freePractice, true))
    .orderBy(asc(reviewLogs.reviewedAt), asc(reviewLogs.id));

export const selectLogs = (db: Db, skillId?: string) =>
  db
    .select({
      id: reviewLogs.id,
      itemId: reviewLogs.itemId,
      skillId: reviewLogs.skillId,
      reviewedAt: reviewLogs.reviewedAt,
      correct: reviewLogs.correct,
      grade: reviewLogs.grade,
      answerMs: reviewLogs.answerMs,
      viewedSolution: reviewLogs.viewedSolution,
      reasoning: reviewLogs.reasoning,
      attempt: reviewLogs.attempt,
      roundId: reviewLogs.roundId,
      openedAt: reviewLogs.openedAt,
      item: {
        kind: items.kind,
        dimension: items.dimension,
        evidence: items.evidence,
        category: items.category,
        expectedSeconds: items.expectedSeconds,
      },
    })
    .from(reviewLogs)
    .innerJoin(items, eq(items.id, reviewLogs.itemId))
    .where(skillId === undefined ? countedLog : and(countedLog, eq(reviewLogs.skillId, skillId)));

export const selectGrades = (db: Db, skillId?: string) =>
  db
    .select({
      reviewLogId: explanationGrades.reviewLogId,
      correcao: explanationGrades.correcao,
      justificativa: explanationGrades.justificativa,
      coerencia: explanationGrades.coerencia,
      aplicacao: explanationGrades.aplicacao,
      limitacoes: explanationGrades.limitacoes,
      importedAt: imports.ranAt,
    })
    .from(explanationGrades)
    .innerJoin(imports, eq(imports.id, explanationGrades.importId))
    .where(skillId === undefined ? undefined : eq(explanationGrades.skillId, skillId));

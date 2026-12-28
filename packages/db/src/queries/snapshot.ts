import type {
  Attempt,
  Grade,
  ISODate,
  MemoryCard,
  MemoryItem,
  Proof,
  ProofKind,
  SkillState,
  StateSnapshot,
  TrapItem,
} from '@atelie/core';
import { and, asc, eq, getTableColumns, isNull, sql, type AnyColumn } from 'drizzle-orm';
import { alias } from 'drizzle-orm/sqlite-core';
import type { Db } from '../client';
import { correctOf } from '../derive-memory';
import {
  explanationGrades,
  imports,
  items,
  memoryStates,
  proofs,
  reviewLogs,
  skillPrereqs,
  skills,
  subjects,
} from '../schema';
import { countedLog } from './history';

// Junta as linhas do mesmo dono, mantendo a ordem em que vieram.
function groupBy<Row, Value>(
  rows: readonly Row[],
  keyOf: (row: Row) => string,
  valueOf: (row: Row) => Value,
): Map<string, Value[]> {
  const groups = new Map<string, Value[]>();
  for (const row of rows) {
    const group = groups.get(keyOf(row));
    if (group === undefined) groups.set(keyOf(row), [valueOf(row)]);
    else group.push(valueOf(row));
  }
  return groups;
}

// As colunas aceitam nulo no banco; no core, cartão incompleto é "sem revisão agendada".
function toCard(row: typeof memoryStates.$inferSelect | null): MemoryCard | null {
  if (row === null) return null;
  const { dueAt, stability, difficulty, lastReviewAt } = row;
  if (dueAt === null || stability === null || difficulty === null || lastReviewAt === null) {
    return null;
  }
  return {
    dueAt,
    stability,
    difficulty,
    scheduledDays: row.scheduledDays,
    learningSteps: row.learningSteps,
    reps: row.reps,
    lapses: row.lapses,
    state: row.state as MemoryCard['state'], // CHECK memory_states_state_enum
    lastReviewAt,
  };
}

// Espaço, tab e quebras de linha: o trim do SQLite, sozinho, só tira espaço.
const hasText = (column: AnyColumn) =>
  sql`trim(coalesce(${column}, ''), char(32, 9, 10, 13)) <> ''`;
// O exercício de origem da armadilha (a mesma tabela, outra linha).
const trapOrigins = alias(items, 'trap_origin');

const hasEntries = (column: AnyColumn) => sql`json_array_length(coalesce(${column}, '[]')) > 0`;
// Só o sim ou não sai do banco: o texto é grande e o Gregor não o lê.
const hasStudy = sql`(${hasText(skills.studyExplanation)} OR ${hasText(skills.studyGuidance)}
  OR ${hasEntries(skills.studyRecommendationsJson)} OR ${hasEntries(skills.studyFaqJson)})`.mapWith(
  Boolean,
);

/**
 * O estado que o Gregor recebe (docs/03-gregor.md, "Entrada e saída"). Tudo em
 * ordem de ID, e as tentativas por data e ID. `now` e `timezone` vêm de quem chama.
 *
 * Vão todas as tentativas, sem paginação, porque ofensiva e XP olham o histórico
 * inteiro. O texto que o Márcio escreve não sai daqui, só o tamanho.
 */
export async function getStateSnapshot(
  db: Db,
  now: ISODate,
  timezone: string,
): Promise<StateSnapshot> {
  // Num lote só: as consultas veem o mesmo estado, sem tentativa gravada no meio.
  const [subjectRows, skillRows, prereqRows, itemRows, trapRows, logRows, proofRows, gradeRows] =
    await db.batch([
      db
        .select({ id: subjects.id, weight: subjects.weight, archivedAt: subjects.archivedAt })
        .from(subjects)
        .orderBy(asc(subjects.id)),
      db
        .select({
          id: skills.id,
          subjectId: skills.subjectId,
          name: skills.name,
          depth: skills.depth,
          notApplicable: skills.notApplicableJson,
          estimatedMinutes: skills.estimatedMinutes,
          hasStudy,
        })
        .from(skills)
        .orderBy(asc(skills.id)),
      db
        .select({ skillId: skillPrereqs.skillId, prereqId: skillPrereqs.prereqId })
        .from(skillPrereqs)
        .orderBy(asc(skillPrereqs.skillId), asc(skillPrereqs.prereqId)),
      // Item arquivado sai da fila; as tentativas dele continuam contando. A armadilha fica
      // de fora: ela não é cartão comum (D-124).
      db
        .select({
          itemId: items.id,
          skillId: items.skillId,
          kind: items.kind,
          dimension: items.dimension,
          category: items.category,
          card: getTableColumns(memoryStates),
        })
        .from(items)
        .leftJoin(memoryStates, eq(memoryStates.itemId, items.id))
        .where(and(isNull(items.archivedAt), isNull(items.trapOf)))
        .orderBy(asc(items.id)),
      // Armadilha de origem arquivada sai; a arquivada fica, marcada, para as tentativas
      // dela continuarem ligadas à origem. O cartão dela é o teste de fixação (D-130).
      db
        .select({
          itemId: items.id,
          skillId: items.skillId,
          trapOf: trapOrigins.id,
          archivedAt: items.archivedAt,
          card: getTableColumns(memoryStates),
        })
        .from(items)
        .innerJoin(trapOrigins, eq(trapOrigins.id, items.trapOf))
        .leftJoin(memoryStates, eq(memoryStates.itemId, items.id))
        .where(isNull(trapOrigins.archivedAt))
        .orderBy(asc(items.id)),
      db
        .select({
          id: reviewLogs.id,
          skillId: reviewLogs.skillId,
          itemId: reviewLogs.itemId,
          itemKind: items.kind,
          dimension: items.dimension,
          at: reviewLogs.reviewedAt,
          correct: reviewLogs.correct,
          viewedSolution: reviewLogs.viewedSolution,
          grade: reviewLogs.grade,
          attempt: reviewLogs.attempt,
          response: reviewLogs.response,
          options: items.optionsJson,
          roundId: reviewLogs.roundId,
          openedAt: reviewLogs.openedAt,
        })
        .from(reviewLogs)
        .innerJoin(items, eq(items.id, reviewLogs.itemId))
        // Sem a prática livre: o Gregor não a vê (D-151).
        .where(countedLog)
        .orderBy(asc(reviewLogs.reviewedAt), asc(reviewLogs.id)),
      db
        .select({
          skillId: proofs.skillId,
          kind: proofs.kind,
          at: proofs.earnedAt,
          reviewLogId: proofs.reviewLogId,
          itemId: reviewLogs.itemId,
        })
        .from(proofs)
        .innerJoin(reviewLogs, eq(reviewLogs.id, proofs.reviewLogId))
        .orderBy(asc(proofs.skillId), asc(proofs.kind)),
      // Só a hora da importação: a nota passa a valer quando chega ao app (D-091).
      db
        .select({ reviewLogId: explanationGrades.reviewLogId, importedAt: imports.ranAt })
        .from(explanationGrades)
        .innerJoin(imports, eq(imports.id, explanationGrades.importId)),
    ]);

  const prereqsBySkill = groupBy(
    prereqRows,
    (row) => row.skillId,
    (row) => row.prereqId,
  );
  const proofsBySkill = groupBy(
    proofRows,
    (row) => row.skillId,
    ({ kind, at, itemId }): Proof => ({ kind, at, itemId }),
  );
  const proofsByLog = groupBy(
    proofRows,
    (row) => row.reviewLogId,
    (row): ProofKind => row.kind,
  );
  // Só exercício válido errado: cartão "Errei" e solução vista não contam (D-038, C-05), nem
  // a Explicação, que o app não corrige (D-100).
  const errorsBySkill = groupBy(
    logRows.filter(
      (log) =>
        log.itemKind !== 'cartao' &&
        correctOf(log.dimension, log.correct) === false &&
        !log.viewedSolution,
    ),
    (log) => log.skillId,
    (log) => log.at,
  );

  // A Explicação espera a nota até a importação dela, se não teve a solução vista (D-119).
  const gradedAt = new Map(gradeRows.map((row) => [row.reviewLogId, row.importedAt]));
  const isGraded = (logId: string) => {
    const importedAt = gradedAt.get(logId);
    return importedAt !== undefined && Date.parse(importedAt) <= Date.parse(now);
  };

  return {
    now,
    timezone,
    skills: skillRows.map((skill): SkillState => ({
      ...skill,
      prereqIds: prereqsBySkill.get(skill.id) ?? [],
      proofs: proofsBySkill.get(skill.id) ?? [],
      errors: errorsBySkill.get(skill.id) ?? [],
    })),
    memory: itemRows.map(({ card, ...item }): MemoryItem => ({ ...item, card: toCard(card) })),
    traps: trapRows.map(({ archivedAt, card, ...trap }): TrapItem => ({
      ...trap,
      archived: archivedAt !== null,
      card: toCard(card),
    })),
    // Matéria arquivada continua aqui: os Ofícios dela valem como pré-requisito.
    subjects: subjectRows.map(({ id, weight, archivedAt }) => ({
      id,
      weight,
      archived: archivedAt !== null,
    })),
    attempts: logRows.map((log): Attempt => ({
      skillId: log.skillId,
      itemId: log.itemId,
      at: log.at,
      correct: correctOf(log.dimension, log.correct),
      viewedSolution: log.viewedSolution,
      kind: log.itemKind === 'cartao' ? 'cartao' : 'exercicio',
      grade: log.grade as Grade | null, // CHECK review_logs_grade_range
      cardTry: log.attempt as Attempt['cardTry'], // CHECK review_logs_attempt_range
      // Com alternativas, `response` guarda as marcadas: não é texto escrito (D-101).
      writtenChars: log.options === null ? (log.response ?? '').trim().length : 0,
      roundId: log.roundId,
      proofsEarned: proofsByLog.get(log.id) ?? [],
      awaitingGrade: log.dimension === 'explicacao' && !log.viewedSolution && !isGraded(log.id),
      // Só com abertura gravada: sem ela, a tentativa sai como antes da D-125.
      ...(log.openedAt === null ? {} : { openedAt: log.openedAt }),
    })),
  };
}

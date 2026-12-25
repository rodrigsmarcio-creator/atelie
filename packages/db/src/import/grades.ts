import { eq, inArray, sql } from 'drizzle-orm';
import type { Db } from '../client';
import { deriveMemory } from '../derive-memory';
import { abortIf } from '../guard';
import { selectGrades, selectLogs } from '../queries/history';
import { getTimezone } from '../queries/settings';
import { explanationGrades, imports, items, proofs, reviewLogs, skills } from '../schema';
import { checkGradesFile, type CheckIssue, type CheckResult } from './check';
import { newId } from './ids';
import type { RunContext, RunResult } from './run';
import type { GradesFile } from './schema';

// Notas da Jane para a Explicação (docs/09-schema-importacao.md, "Notas da Jane"; D-104):
// confere o arquivo contra o banco e grava as notas e a prova Explicação num lote só.

type FileGrade = GradesFile['grades'][number];
type GradeRow = typeof explanationGrades.$inferSelect;

export type GradesState = {
  // Quantas notas o banco tinha na leitura: a tabela só cresce, então serve de guarda.
  gradeCount: number;
  // As tentativas que o arquivo avalia, com a nota que já tiverem.
  attempts: ReadonlyMap<
    string,
    { skillId: string; dimension: string | null; viewedSolution: boolean; gradeId: string | null }
  >;
  // As notas já importadas com um ID do arquivo.
  gradesById: ReadonlyMap<string, GradeRow>;
};

export async function loadGradesState(db: Db, file: GradesFile): Promise<GradesState> {
  const logIds = file.grades.map((grade) => grade.review_log_id);
  const gradeIds = file.grades.map((grade) => grade.id);
  // Num lote só: a contagem e as linhas veem o mesmo estado do banco.
  const [counts, attemptRows, gradeRows] = await db.batch([
    db.select({ n: sql<number>`count(*)` }).from(explanationGrades),
    db
      .select({
        id: reviewLogs.id,
        skillId: reviewLogs.skillId,
        dimension: items.dimension,
        viewedSolution: reviewLogs.viewedSolution,
        gradeId: explanationGrades.id,
      })
      .from(reviewLogs)
      .innerJoin(items, eq(items.id, reviewLogs.itemId))
      .leftJoin(explanationGrades, eq(explanationGrades.reviewLogId, reviewLogs.id))
      .where(inArray(reviewLogs.id, logIds)),
    db.select().from(explanationGrades).where(inArray(explanationGrades.id, gradeIds)),
  ]);
  return {
    gradeCount: counts[0]?.n ?? 0,
    attempts: new Map(attemptRows.map((row) => [row.id, row])),
    gradesById: new Map(gradeRows.map((row) => [row.id, row])),
  };
}

const isSameGrade = (saved: GradeRow, grade: FileGrade) =>
  saved.reviewLogId === grade.review_log_id &&
  saved.correcao === grade.correcao &&
  saved.justificativa === grade.justificativa &&
  saved.coerencia === grade.coerencia &&
  saved.aplicacao === grade.aplicacao &&
  saved.limitacoes === grade.limitacoes;

export function validateGrades(file: GradesFile, state: GradesState): CheckResult {
  const { errors, warnings } = checkGradesFile(file);
  file.grades.forEach((grade, i) => {
    const attempt = state.attempts.get(grade.review_log_id);
    const refuseAttempt = (message: string) =>
      errors.push({ path: `grades[${i}].review_log_id`, message });
    // 3: a tentativa existe, é de Explicação e vale.
    if (attempt === undefined) {
      refuseAttempt(`tentativa ${grade.review_log_id} não existe no banco`);
    } else if (attempt.dimension !== 'explicacao') {
      refuseAttempt('a tentativa não é de um item de Explicação');
    } else if (attempt.viewedSolution) {
      refuseAttempt('a tentativa foi feita com a solução vista e não vale');
    } else if (attempt.gradeId !== null && attempt.gradeId !== grade.id) {
      // 5: a nota é imutável.
      refuseAttempt(
        `a tentativa já tem nota (ID ${attempt.gradeId}); para reavaliar, o Márcio faz outra tentativa`,
      );
    }
    // 6: o ID já importado só se repete com a mesma tentativa e as mesmas notas.
    const saved = state.gradesById.get(grade.id);
    if (saved !== undefined && !isSameGrade(saved, grade)) {
      errors.push({
        path: `grades[${i}].id`,
        message: 'o ID já foi importado com outra tentativa ou outras notas',
      });
    }
  });
  return { errors, warnings };
}

export async function runGradesImport(
  db: Db,
  file: GradesFile,
  context: RunContext,
): Promise<RunResult> {
  const state = await loadGradesState(db, file);
  const { errors, warnings } = validateGrades(file, state);
  if (errors.length > 0) return { ok: false, errors, warnings };

  const now = context.now ?? new Date().toISOString();
  const importId = (context.newId ?? newId)();

  const newGrades = file.grades
    .filter((grade) => !state.gradesById.has(grade.id))
    .map((grade) => {
      const attempt = state.attempts.get(grade.review_log_id);
      if (attempt === undefined) throw new Error('nota sem tentativa depois da conferência');
      return {
        id: grade.id,
        reviewLogId: grade.review_log_id,
        skillId: attempt.skillId,
        correcao: grade.correcao,
        justificativa: grade.justificativa,
        coerencia: grade.coerencia,
        aplicacao: grade.aplicacao,
        limitacoes: grade.limitacoes,
        feedback: grade.feedback ?? null,
        gradedAt: file.generated_at,
        importId,
        createdAt: now,
      } satisfies GradeRow;
    });
  const gradedLogs = new Set(newGrades.map((grade) => grade.reviewLogId));

  const timezone = await getTimezone(db);
  const skillVersions: Record<string, string> = {};
  const earned: { skill: { id: string; name: string }; row: typeof proofs.$inferInsert }[] = [];
  for (const skillId of new Set(newGrades.map((grade) => grade.skillId))) {
    const [logs, oldGrades, [skill], provenRows] = await db.batch([
      selectLogs(db, skillId),
      selectGrades(db, skillId),
      db
        .select({
          name: skills.name,
          notApplicable: skills.notApplicableJson,
          updatedAt: skills.updatedAt,
        })
        .from(skills)
        .where(eq(skills.id, skillId)),
      db.select({ kind: proofs.kind }).from(proofs).where(eq(proofs.skillId, skillId)),
    ]);
    if (skill === undefined) throw new Error(`tentativa sem Ofício: ${skillId}`);
    skillVersions[skillId] = skill.updatedAt;

    // A mesma conta do `memory:rebuild`: rodá-lo depois não muda nada.
    const derived = deriveMemory({
      logs,
      grades: [...oldGrades, ...newGrades.map((grade) => ({ ...grade, importedAt: now }))],
      skills: [
        {
          id: skillId,
          notApplicable: skill.notApplicable,
          provenKinds: provenRows.map(({ kind }) => kind),
        },
      ],
      timezone,
    });
    // Só a prova das notas que entram agora: a que faltava de antes, o Márcio confere no
    // `memory:rebuild` antes de gravar (D-091).
    for (const row of derived.proofs) {
      if (row.kind === 'explicacao' && gradedLogs.has(row.reviewLogId)) {
        earned.push({ skill: { id: skillId, name: skill.name }, row });
      }
    }
  }

  // Entrou outra nota, ou um Ofício avaliado foi reimportado (o "não se aplica" pode ter
  // mudado). Tentativa nova não muda a prova Explicação, por isso não conta.
  const changed = sql`(SELECT count(*) FROM explanation_grades) <> ${state.gradeCount}
    OR EXISTS (SELECT 1 FROM json_each(${JSON.stringify(skillVersions)}) AS lido
      LEFT JOIN skills ON skills.id = lido.key
      WHERE skills.updated_at IS NOT lido.value)`;
  const skipped = file.grades.length - newGrades.length;
  try {
    await db.batch([
      abortIf(db, changed),
      // Antes das notas, que apontam para ela (FK).
      db.insert(imports).values({
        id: importId,
        kind: 'notas_explicacao',
        fileName: context.fileName,
        fileHash: context.fileHash,
        ranAt: now,
        gradesInserted: newGrades.length,
        skipped,
      }),
      ...newGrades.map((grade) => db.insert(explanationGrades).values(grade)),
      ...earned.map(({ row }) => db.insert(proofs).values(row).onConflictDoNothing()),
    ]);
  } catch (error) {
    // Só é corrida se o banco mudou desde a leitura; o resto é defeito.
    const [check] = await db
      .select({ changed: sql`${changed}`.mapWith(Boolean) })
      .from(sql`(SELECT 1)`);
    if (check?.changed !== true) throw error;
    const race: CheckIssue = {
      path: 'grades',
      message: 'outra importação entrou agora; tente de novo',
    };
    return { ok: false, conflict: true, errors: [race], warnings };
  }

  return {
    ok: true,
    summary: {
      type: 'notas_explicacao',
      importId,
      grades: { inserted: newGrades.length, skipped },
      proofs: earned.map(({ skill }) => skill),
      warnings,
    },
  };
}

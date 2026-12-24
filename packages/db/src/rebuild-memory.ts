import type { ProofKind } from '@atelie/core';
import { eq, sql } from 'drizzle-orm';
import type { BatchItem } from 'drizzle-orm/batch';
import { createDb, type Db } from './client';
import { deriveMemory } from './derive-memory';
import { readDatabaseEnv } from './migrate';
import { parseTimezone, TIMEZONE_KEY } from './queries/settings';
import {
  explanationGrades,
  imports,
  items,
  memoryStates,
  proofs,
  reviewLogs,
  settings,
  skills,
} from './schema';

// `pnpm memory:rebuild` (docs/04-dados.md): refaz `memory_states` a partir do
// histórico e acha as provas que faltam em `proofs`. Prova gravada nunca sai (D-091).
// Não escreve em `review_logs` nem em `explanation_grades`.

export type RebuildResult =
  | { status: 'historico_mudou' }
  | {
      status: 'refeita';
      items: number;
      missingProofs: { skill: string; kind: ProofKind; earnedAt: string }[];
      proofsSaved: boolean;
    };

// O SQLite limita os parâmetros de cada comando.
const ROWS_PER_INSERT = 500;
function chunks<Row>(rows: readonly Row[]): Row[][] {
  const result: Row[][] = [];
  for (let i = 0; i < rows.length; i += ROWS_PER_INSERT) {
    result.push(rows.slice(i, i + ROWS_PER_INSERT));
  }
  return result;
}

// As duas tabelas só crescem, então a contagem diz se alguma mudou.
async function countHistory(db: Db) {
  const [logs, grades] = await db.batch([
    db.select({ n: sql<number>`count(*)` }).from(reviewLogs),
    db.select({ n: sql<number>`count(*)` }).from(explanationGrades),
  ]);
  return { logs: logs[0]?.n ?? 0, grades: grades[0]?.n ?? 0 };
}

// Todas as leituras num lote só: elas veem o mesmo estado do banco.
function readHistory(db: Db) {
  return db.batch([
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
        item: {
          kind: items.kind,
          dimension: items.dimension,
          evidence: items.evidence,
          category: items.category,
          expectedSeconds: items.expectedSeconds,
        },
      })
      .from(reviewLogs)
      .innerJoin(items, eq(items.id, reviewLogs.itemId)),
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
      .innerJoin(imports, eq(imports.id, explanationGrades.importId)),
    db
      .select({ id: skills.id, name: skills.name, notApplicable: skills.notApplicableJson })
      .from(skills)
      .orderBy(skills.id),
    db.select({ skillId: proofs.skillId, kind: proofs.kind }).from(proofs),
    db.select({ value: settings.valueJson }).from(settings).where(eq(settings.key, TIMEZONE_KEY)),
  ]);
}

export async function rebuildMemory(
  db: Db,
  { saveProofs }: { saveProofs: boolean },
): Promise<RebuildResult> {
  const [logs, grades, skillRows, proofRows, timezoneRows] = await readHistory(db);
  const derived = deriveMemory({
    logs,
    grades,
    skills: skillRows.map(({ id, notApplicable }) => ({
      id,
      notApplicable,
      provenKinds: proofRows.filter((proof) => proof.skillId === id).map((proof) => proof.kind),
    })),
    timezone: parseTimezone(timezoneRows[0]?.value),
  });

  // A guarda: se entrou tentativa ou nota desde a leitura, a linha com `reps` negativo
  // viola o CHECK e o lote inteiro é desfeito, antes do DELETE.
  const guard = db.run(sql`
    INSERT INTO memory_states (item_id, algo_version, reps, created_at, updated_at)
    SELECT 'guarda', 'guarda', -1, '', ''
    WHERE (SELECT count(*) FROM review_logs) <> ${logs.length}
       OR (SELECT count(*) FROM explanation_grades) <> ${grades.length}`);
  const writes: BatchItem<'sqlite'>[] = [
    db.delete(memoryStates),
    ...chunks(derived.memoryStates).map((rows) => db.insert(memoryStates).values(rows)),
    ...(saveProofs
      ? chunks(derived.proofs).map((rows) => db.insert(proofs).values(rows).onConflictDoNothing())
      : []),
  ];
  try {
    await db.batch([guard, ...writes]);
  } catch (error) {
    const now = await countHistory(db);
    if (now.logs !== logs.length || now.grades !== grades.length) {
      return { status: 'historico_mudou' };
    }
    throw error;
  }

  const nameOf = new Map(skillRows.map((skill) => [skill.id, skill.name]));
  return {
    status: 'refeita',
    items: derived.memoryStates.length,
    missingProofs: derived.proofs.map(({ skillId, kind, earnedAt }) => ({
      skill: nameOf.get(skillId) ?? skillId,
      kind,
      earnedAt,
    })),
    proofsSaved: saveProofs,
  };
}

export type RebuildCliIo = {
  env: Record<string, string | undefined>;
  out: (line: string) => void;
  err: (line: string) => void;
  // Os testes passam um banco já pronto; o comando abre o do ambiente.
  openDb?: () => Promise<{ db: Db; close: () => void }>;
};

async function openFromEnv(env: RebuildCliIo['env']) {
  const config = readDatabaseEnv(env);
  const db = await createDb(config.url, 'authToken' in config ? config.authToken : undefined);
  return { db, close: () => db.$client.close() };
}

// O Drizzle guarda o erro do banco em `cause`.
function messageOf(error: unknown): string {
  const messages: string[] = [];
  for (let e = error; e instanceof Error; e = e.cause) messages.push(e.message);
  if (messages.some((message) => message.includes('no such table'))) {
    return 'O banco não tem as tabelas. Rode `pnpm db:migrate` antes.';
  }
  return messages.at(-1) ?? String(error);
}

// Devolve o código de saída: 0 deu certo, 1 falhou, 2 uso errado.
export async function runRebuildCli(args: readonly string[], io: RebuildCliIo): Promise<number> {
  if (args.some((arg) => arg !== '--apply')) {
    io.err('Uso: pnpm memory:rebuild [--apply]   (--apply grava também as provas que faltam)');
    return 2;
  }
  try {
    const { db, close } = await (io.openDb ?? (() => openFromEnv(io.env)))();
    try {
      const result = await rebuildMemory(db, { saveProofs: args.includes('--apply') });
      if (result.status === 'historico_mudou') {
        io.err('Entrou uma tentativa ou nota durante a conta. Nada foi gravado: rode de novo.');
        return 1;
      }
      io.out(`Memória refeita: ${result.items} itens.`);
      for (const { skill, kind, earnedAt } of result.missingProofs) {
        io.out(
          `Prova ${result.proofsSaved ? 'gravada' : 'que falta'}: ${skill}, ${kind}, ${earnedAt}`,
        );
      }
      if (result.missingProofs.length === 0) io.out('Nenhuma prova faltando.');
      else if (!result.proofsSaved) {
        io.out('Prova gravada não sai mais. Confira a lista e, para gravar, use --apply.');
      }
      return 0;
    } finally {
      close();
    }
  } catch (error) {
    io.err(messageOf(error));
    return 1;
  }
}

if (import.meta.main) {
  process.exitCode = await runRebuildCli(process.argv.slice(2), {
    env: process.env,
    out: (line) => console.log(line),
    err: (line) => console.error(line),
  });
}

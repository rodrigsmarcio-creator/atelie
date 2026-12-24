import { existsSync } from 'node:fs';
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { and, asc, eq, isNull } from 'drizzle-orm';
import type { Db } from './client';
import { getTimezone } from './queries/settings';
import { messageOf, openFromEnv } from './rebuild-memory';
import { explanationGrades, items, reviewLogs, skills } from './schema';

// `pnpm grades:export` (docs/09-schema-importacao.md, "Notas da Jane"; D-104): grava em
// `imports/` as Explicações que esperam a nota. Só lê o banco. O arquivo leva o texto do
// Márcio, por isso fica fora do Git.

const IMPORTS_DIR = fileURLToPath(new URL('../../../imports', import.meta.url));

/** As tentativas de Explicação sem nota e sem solução vista, da mais antiga à mais nova. */
export const pendingExplanations = (db: Db) =>
  db
    .select({
      review_log_id: reviewLogs.id,
      reviewed_at: reviewLogs.reviewedAt,
      skill_id: reviewLogs.skillId,
      skill_name: skills.name,
      item_id: items.id,
      prompt: items.prompt,
      answer: items.answer,
      rubric: items.rubricJson,
      followup: items.followup,
      response: reviewLogs.response,
      followup_answer: reviewLogs.followupAnswer,
    })
    .from(reviewLogs)
    .innerJoin(items, eq(items.id, reviewLogs.itemId))
    .innerJoin(skills, eq(skills.id, reviewLogs.skillId))
    .leftJoin(explanationGrades, eq(explanationGrades.reviewLogId, reviewLogs.id))
    .where(
      and(
        eq(items.dimension, 'explicacao'),
        eq(reviewLogs.viewedSolution, false),
        isNull(explanationGrades.id),
      ),
    )
    .orderBy(asc(reviewLogs.reviewedAt), asc(reviewLogs.id));

export type ExportCliIo = {
  env: Record<string, string | undefined>;
  now: () => string;
  out: (line: string) => void;
  err: (line: string) => void;
  // Os testes passam um banco já pronto e outra pasta.
  openDb?: () => Promise<{ db: Db; close: () => void }>;
  dir?: string;
};

// Devolve o código de saída: 0 deu certo (ou não havia pendentes), 1 falhou, 2 uso errado.
export async function runExportCli(args: readonly string[], io: ExportCliIo): Promise<number> {
  if (args.length > 0) {
    io.err('Uso: pnpm grades:export   (sem opções; grava em imports/)');
    return 2;
  }
  try {
    const { db, close } = await (io.openDb ?? (() => openFromEnv(io.env)))();
    try {
      const pending = await pendingExplanations(db);
      const now = io.now();
      // O dia do usuário, em AAAA-MM-DD (o formato do `en-CA`).
      const day = new Intl.DateTimeFormat('en-CA', { timeZone: await getTimezone(db) }).format(
        new Date(now),
      );
      const path = join(io.dir ?? IMPORTS_DIR, `explicacoes-pendentes-${day}.json`);
      if (pending.length === 0) {
        io.out('Nenhuma Explicação aguardando avaliação. Nenhum arquivo foi criado.');
        // Um arquivo de mais cedo no mesmo dia ainda listaria tentativas já avaliadas.
        if (existsSync(path)) io.out(`O arquivo de antes está vencido, pode apagar: ${path}`);
        return 0;
      }
      const content = { version: 1, type: 'explicacoes_pendentes', exported_at: now, pending };
      await writeFile(path, `${JSON.stringify(content, null, 2)}\n`);
      io.out(`Explicações aguardando avaliação: ${pending.length}. Arquivo: ${path}`);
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
  process.exitCode = await runExportCli(process.argv.slice(2), {
    env: process.env,
    now: () => new Date().toISOString(),
    out: (line) => console.log(line),
    err: (line) => console.error(line),
  });
}

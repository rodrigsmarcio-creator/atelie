import { existsSync } from 'node:fs';
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { dayKeyOf } from '@atelie/core';
import type { Db } from './client';
import { pendingExplanations } from './queries/jane-requests';
import { getTimezone } from './queries/settings';
import { messageOf, openFromEnv } from './rebuild-memory';

// `pnpm grades:export` (docs/09-schema-importacao.md, "Notas da Jane"; D-104): grava em
// `imports/` as Explicações que esperam a nota. Só lê o banco. O arquivo leva o texto do
// Márcio, por isso fica fora do Git.

export const IMPORTS_DIR = fileURLToPath(new URL('../../../imports', import.meta.url));

/** O dia do usuário, em AAAA-MM-DD (`dayKeyOf` do Gregor), para o nome dos arquivos. */
export async function userDay(db: Db, now: string): Promise<string> {
  return dayKeyOf(await getTimezone(db))(now);
}

/**
 * Sem pendência: não cria arquivo e, se há um de mais cedo no mesmo dia, avisa que ele está
 * vencido (ainda pediria o que já foi feito). Serve aos dois arquivos de `imports/` (D-135).
 */
export function reportNothing(path: string, nothing: string, out: (line: string) => void): void {
  out(`${nothing} Nenhum arquivo foi criado.`);
  if (existsSync(path)) out(`O arquivo de antes está vencido, pode apagar: ${path}`);
}

/**
 * Grava `explicacoes-pendentes-<dia>.json` em `dir`, ou avisa que não há pendentes. Serve ao
 * `grades:export` e ao `jane:pending` (D-135).
 */
export async function exportPendingExplanations(
  db: Db,
  now: string,
  dir: string,
  out: (line: string) => void,
): Promise<void> {
  const pending = await pendingExplanations(db);
  const path = join(dir, `explicacoes-pendentes-${await userDay(db, now)}.json`);
  if (pending.length === 0) {
    reportNothing(path, 'Nenhuma Explicação aguardando avaliação.', out);
    return;
  }
  const content = { version: 1, type: 'explicacoes_pendentes', exported_at: now, pending };
  await writeFile(path, `${JSON.stringify(content, null, 2)}\n`);
  out(`Explicações aguardando avaliação: ${pending.length}. Arquivo: ${path}`);
}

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
      await exportPendingExplanations(db, io.now(), io.dir ?? IMPORTS_DIR, io.out);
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

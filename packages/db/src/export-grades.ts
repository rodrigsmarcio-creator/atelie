import { exportPendingExplanations, IMPORTS_DIR, type ImportsCliIo } from './imports-cli';
import { messageOf, openFromEnv } from './rebuild-memory';

// `pnpm grades:export` (docs/09-schema-importacao.md, "Notas da Jane"; D-104): grava em
// `imports/` as Explicações que esperam a nota. Só lê o banco. O arquivo leva o texto do
// Márcio, por isso fica fora do Git.

// Devolve o código de saída: 0 deu certo (ou não havia pendentes), 1 falhou, 2 uso errado.
export async function runExportCli(args: readonly string[], io: ImportsCliIo): Promise<number> {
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

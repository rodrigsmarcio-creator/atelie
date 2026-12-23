import { createDb, type Db } from './client';
import { readDatabaseEnv } from './migrate';
import { seedDatabase, type SeedResult } from './seed';

// `pnpm db:seed` (docs/04-dados.md, "Seed"): a borda, que lê a variável de
// ambiente e o relógio. Só aceita banco em arquivo local.

export type SeedCliIo = {
  env: Record<string, string | undefined>;
  now: () => string;
  out: (line: string) => void;
  err: (line: string) => void;
  // Os testes passam um banco já pronto; o comando abre o do ambiente.
  openDb?: (url: string) => Promise<{ db: Db; close: () => void }>;
};

// `file:` sem caminho e `file::memory:` abrem um banco que some ao fechar.
export function isLocalFile(url: string): boolean {
  if (!url.startsWith('file:')) return false;
  const path = url.slice('file:'.length).replace(/[?#].*$/, '');
  return path.replaceAll('/', '') !== '' && !path.includes(':memory:');
}

async function openFile(url: string) {
  const db = await createDb(url);
  return { db, close: () => db.$client.close() };
}

function report(result: SeedResult, io: SeedCliIo): number {
  switch (result.status) {
    case 'criado':
      io.out(`Cenário criado: ${result.items} itens e ${result.attempts} tentativas.`);
      return 0;
    case 'ja_existe':
      io.out('O cenário do seed já está neste banco. Nada foi gravado.');
      return 0;
    case 'sem_tabelas':
      io.err('O banco não tem as tabelas. Rode `pnpm db:migrate` antes. Nada foi gravado.');
      return 1;
    case 'banco_com_outros_dados':
      io.err(
        `O banco tem dados que não são do seed (tabela "${result.table}"). ` +
          'Aponte DATABASE_URL para outro arquivo. Nada foi gravado.',
      );
      return 1;
  }
}

// Devolve o código de saída: 0 deu certo (ou já estava pronto), 1 recusou ou falhou.
export async function runSeedCli(io: SeedCliIo): Promise<number> {
  try {
    const { url } = readDatabaseEnv(io.env);
    if (!isLocalFile(url)) {
      // Sem repetir o endereço: ele pode trazer credencial.
      io.err('O seed só aceita banco em arquivo local (ex.: file:./data/atelie.db).');
      return 1;
    }
    const { db, close } = await (io.openDb ?? openFile)(url);
    try {
      return report(await seedDatabase(db, io.now()), io);
    } finally {
      close();
    }
  } catch (error) {
    io.err(error instanceof Error ? error.message : String(error));
    return 1;
  }
}

if (import.meta.main) {
  process.exitCode = await runSeedCli({
    env: process.env,
    now: () => new Date().toISOString(),
    out: (line) => console.log(line),
    err: (line) => console.error(line),
  });
}

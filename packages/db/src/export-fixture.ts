import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createDb } from './client';
import { runMigrations } from './migrate';
import { getStateSnapshot } from './queries/snapshot';
import { seedDatabase } from './seed';
import { SEED_TIMEZONE } from './seed-history';

// `pnpm db:export-fixture` (docs/04-dados.md, "Seed"): o cenário do seed no
// formato que o Gregor recebe. Usa um banco em memória e nunca abre o de desenvolvimento.

export const FIXTURE_PATH = fileURLToPath(
  new URL('../../core/test/fixtures/seed.json', import.meta.url),
);

// Data fixa: exportar de novo dá sempre o mesmo arquivo.
const FIXTURE_REFERENCE = '2026-12-15T15:00:00.000Z';

export async function buildFixture(): Promise<string> {
  const db = await createDb(':memory:');
  try {
    await runMigrations(db.$client);
    const result = await seedDatabase(db, FIXTURE_REFERENCE);
    if (result.status !== 'criado') throw new Error(`O seed não foi criado: ${result.status}`);
    const snapshot = await getStateSnapshot(db, FIXTURE_REFERENCE, SEED_TIMEZONE);
    return `${JSON.stringify(snapshot, null, 2)}\n`;
  } finally {
    db.$client.close();
  }
}

if (import.meta.main) {
  const fixture = await buildFixture();
  mkdirSync(dirname(FIXTURE_PATH), { recursive: true });
  writeFileSync(FIXTURE_PATH, fixture);
  console.log(`Fixture gravado em ${FIXTURE_PATH}`);
}

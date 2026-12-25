import { createClient, type Client } from '@libsql/client';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { afterAll, describe, expect, test } from 'vitest';
import { readDatabaseEnv, runMigrations } from './migrate';
import { baseRows, insertRow, openMigratedDb, seedEveryTable } from './test-db';

// Banco em memória: sem arquivo para apagar (no Windows o libsql só solta o
// arquivo quando o processo termina). As regras das tabelas contra o banco
// ficam em constraints.test.ts (ATL-72).
const client = createClient({ url: ':memory:' });

afterAll(() => client.close());

// O down é escrito à mão e o drizzle não o conhece (D-064): o teste o roda.
const readDown = (tag: string) =>
  readFileSync(fileURLToPath(new URL(`../drizzle/${tag}.down.sql`, import.meta.url)), 'utf8');
const DOWN_0000 = readDown('0000_schema_v1');
const DOWN_0001 = readDown('0001_armadilhas');

async function tableNames(db: Client = client) {
  const result = await db.execute(
    "SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name",
  );
  return result.rows.map((row) => String(row['name']));
}

// Banco com uma linha em cada tabela e o down da 0000 já rodado.
async function seededThenDown() {
  const db = await openMigratedDb();
  await seedEveryTable(db);
  for (const table of await tableNames(db)) {
    if (table === '__drizzle_migrations') continue;
    const { rows } = await db.execute(`SELECT count(*) AS n FROM "${table}"`);
    expect(rows[0], `linha em ${table}`).toMatchObject({ n: table === 'skills' ? 2 : 1 });
  }
  await db.executeMultiple(DOWN_0000);
  return db;
}

// As 15 tabelas do MVP mais o registro do migrator, em ordem alfabética.
const EXPECTED_TABLES = [
  '__drizzle_migrations',
  'explanation_grades',
  'imports',
  'items',
  'material_skills',
  'materials',
  'memory_states',
  'plan_items',
  'plans',
  'programs',
  'proofs',
  'review_logs',
  'settings',
  'skill_prereqs',
  'skills',
  'subjects',
];

test('a 0000 cria as 15 tabelas do MVP, sem notes nem availability', async () => {
  await runMigrations(client);
  expect(await tableNames()).toEqual(EXPECTED_TABLES);
});

test('aplicar de novo não muda nada', async () => {
  const before = await tableNames();
  await runMigrations(client);
  expect(await tableNames()).toEqual(before);
});

test('a chave estrangeira continua ligada depois da migration', async () => {
  const db = await openMigratedDb();
  try {
    const { rows } = await db.execute('PRAGMA foreign_keys');
    expect(rows[0]).toMatchObject({ foreign_keys: 1 });
  } finally {
    db.close();
  }
});

test('o down da 0000, com dados em todas as tabelas, deixa o banco vazio', async () => {
  const db = await seededThenDown();
  try {
    // Nada sobra: nem tabela, nem índice, nem o registro do migrator.
    const { rows } = await db.execute('SELECT type, name FROM sqlite_master');
    expect(rows.map((row) => `${String(row['type'])} ${String(row['name'])}`)).toEqual([]);
  } finally {
    db.close();
  }
});

test('depois do down, a 0000 se aplica de novo e as tabelas voltam vazias', async () => {
  const db = await seededThenDown();
  try {
    await runMigrations(db);
    const tables = await tableNames(db);
    expect(tables).toEqual(EXPECTED_TABLES);
    for (const table of tables) {
      if (table === '__drizzle_migrations') continue;
      const { rows } = await db.execute(`SELECT count(*) AS n FROM "${table}"`);
      expect(rows[0], `tabela ${table}`).toMatchObject({ n: 0 });
    }
  } finally {
    db.close();
  }
});

describe('0001_armadilhas', () => {
  const TRIGGERS = [
    'items_trap_origin_insert',
    'items_trap_origin_locked',
    'items_trap_origin_update',
  ];
  const ARCHIVED_BEFORE = '2026-01-05T12:00:00.000Z';

  async function itemColumns(db: Client) {
    const { rows } = await db.execute('PRAGMA table_info(items)');
    return rows.map((row) => String(row['name']));
  }

  async function triggerNames(db: Client) {
    const { rows } = await db.execute(
      "SELECT name FROM sqlite_master WHERE type = 'trigger' ORDER BY name",
    );
    return rows.map((row) => String(row['name']));
  }

  async function migrationCount(db: Client) {
    const { rows } = await db.execute('SELECT count(*) AS n FROM __drizzle_migrations');
    return Number(rows[0]?.['n']);
  }

  // Banco com tudo da base, uma armadilha ativa e uma já arquivada, e o down da 0001 rodado.
  async function withTrapsThenDown() {
    const db = await openMigratedDb();
    await seedEveryTable(db);
    const trap = {
      ...baseRows.items,
      kind: 'cartao',
      answer: '0',
      trap_of: 'item-1',
      trap_lure: 2,
    };
    await insertRow(db, 'items', { ...trap, id: 'trap-1' });
    await insertRow(db, 'items', { ...trap, id: 'trap-2', archived_at: ARCHIVED_BEFORE });
    await db.executeMultiple(DOWN_0001);
    return db;
  }

  test('o up acrescenta as duas colunas e os três gatilhos', async () => {
    const db = await openMigratedDb();
    try {
      expect(await itemColumns(db)).toEqual(expect.arrayContaining(['trap_of', 'trap_lure']));
      expect(await triggerNames(db)).toEqual(TRIGGERS);
      expect(await migrationCount(db)).toBe(2);
    } finally {
      db.close();
    }
  });

  test('o down arquiva as armadilhas, tira colunas, gatilhos e o registro, e guarda o resto', async () => {
    const db = await withTrapsThenDown();
    try {
      expect(await itemColumns(db)).not.toContain('trap_of');
      expect(await itemColumns(db)).not.toContain('trap_lure');
      expect(await triggerNames(db)).toEqual([]);
      expect(await migrationCount(db)).toBe(1);
      const { rows } = await db.execute('SELECT id, archived_at FROM items ORDER BY id');
      const archived = new Map(rows.map((row) => [row['id'], row['archived_at']]));
      expect(archived.get('item-1')).toBeNull();
      expect(archived.get('trap-1')).toEqual(expect.stringMatching(/^\d{4}-\d\d-\d\dT.*Z$/));
      expect(archived.get('trap-2')).toBe(ARCHIVED_BEFORE);
      const { rows: logs } = await db.execute('SELECT count(*) AS n FROM review_logs');
      expect(logs[0]).toMatchObject({ n: 1 });
    } finally {
      db.close();
    }
  });

  test('depois do down, a 0001 se aplica de novo; as armadilhas antigas seguem arquivadas', async () => {
    const db = await withTrapsThenDown();
    try {
      await runMigrations(db);
      expect(await itemColumns(db)).toEqual(expect.arrayContaining(['trap_of', 'trap_lure']));
      expect(await triggerNames(db)).toEqual(TRIGGERS);
      expect(await migrationCount(db)).toBe(2);
      const { rows } = await db.execute(
        "SELECT count(*) AS n FROM items WHERE id LIKE 'trap-%' AND trap_of IS NULL AND archived_at IS NOT NULL",
      );
      expect(rows[0]).toMatchObject({ n: 2 });
    } finally {
      db.close();
    }
  });
});

test('readDatabaseEnv exige DATABASE_URL e só passa o token quando há um', () => {
  expect(() => readDatabaseEnv({})).toThrow('DATABASE_URL');
  expect(() => readDatabaseEnv({ DATABASE_URL: '' })).toThrow('DATABASE_URL');
  expect(readDatabaseEnv({ DATABASE_URL: 'file:a.db', DATABASE_AUTH_TOKEN: '' })).toEqual({
    url: 'file:a.db',
  });
  expect(readDatabaseEnv({ DATABASE_URL: 'libsql://x', DATABASE_AUTH_TOKEN: 't' })).toEqual({
    url: 'libsql://x',
    authToken: 't',
  });
});

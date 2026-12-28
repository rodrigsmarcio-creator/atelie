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
const DOWN_0002 = readDown('0002_hora_abertura');
const DOWN_0003 = readDown('0003_pratica_livre');

async function tableNames(db: Client = client) {
  const result = await db.execute(
    "SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name",
  );
  return result.rows.map((row) => String(row['name']));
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

async function columnsOf(db: Client, table: string) {
  const { rows } = await db.execute(`PRAGMA table_info(${table})`);
  return rows.map((row) => String(row['name']));
}

// Banco com uma linha em cada tabela e os downs rodados do último ao da 0000.
async function seededThenDown() {
  const db = await openMigratedDb();
  await seedEveryTable(db);
  for (const table of await tableNames(db)) {
    if (table === '__drizzle_migrations') continue;
    const { rows } = await db.execute(`SELECT count(*) AS n FROM "${table}"`);
    expect(rows[0], `linha em ${table}`).toMatchObject({ n: table === 'skills' ? 2 : 1 });
  }
  await db.executeMultiple(DOWN_0003);
  await db.executeMultiple(DOWN_0002);
  await db.executeMultiple(DOWN_0001);
  await db.executeMultiple(DOWN_0000);
  return db;
}

// As 15 tabelas do MVP, a das aberturas (0002) e o registro do migrator, em ordem alfabética.
const EXPECTED_TABLES = [
  '__drizzle_migrations',
  'explanation_grades',
  'imports',
  'item_openings',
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

test('as migrations criam as 16 tabelas, sem notes nem availability', async () => {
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

test('os downs, com dados em todas as tabelas, deixam o banco vazio', async () => {
  const db = await seededThenDown();
  try {
    // Nada sobra: nem tabela, nem índice, nem o registro do migrator.
    const { rows } = await db.execute('SELECT type, name FROM sqlite_master');
    expect(rows.map((row) => `${String(row['type'])} ${String(row['name'])}`)).toEqual([]);
  } finally {
    db.close();
  }
});

test('depois dos downs, as migrations se aplicam de novo e as tabelas voltam vazias', async () => {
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
  const itemColumns = (db: Client) => columnsOf(db, 'items');

  // Banco com tudo da base, uma armadilha ativa e uma já arquivada, e os downs da 0002 e da
  // 0001 rodados.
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
    await db.executeMultiple(DOWN_0003);
    await db.executeMultiple(DOWN_0002);
    await db.executeMultiple(DOWN_0001);
    return db;
  }

  test('o up acrescenta as duas colunas e os três gatilhos', async () => {
    const db = await openMigratedDb();
    try {
      expect(await itemColumns(db)).toEqual(expect.arrayContaining(['trap_of', 'trap_lure']));
      expect(await triggerNames(db)).toEqual(expect.arrayContaining(TRIGGERS));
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
      expect(await triggerNames(db)).toEqual([...TRIGGERS, 'review_logs_opening_match'].sort());
      expect(await migrationCount(db)).toBe(4);
      const { rows } = await db.execute(
        "SELECT count(*) AS n FROM items WHERE id LIKE 'trap-%' AND trap_of IS NULL AND archived_at IS NOT NULL",
      );
      expect(rows[0]).toMatchObject({ n: 2 });
    } finally {
      db.close();
    }
  });
});

describe('0002_hora_abertura', () => {
  const OPENING_COLUMNS = ['opening_id', 'opened_at'];
  const logColumns = (db: Client) => columnsOf(db, 'review_logs');

  async function indexNames(db: Client) {
    const { rows } = await db.execute(
      "SELECT name FROM sqlite_master WHERE type = 'index' AND tbl_name = 'review_logs' ORDER BY name",
    );
    return rows.map((row) => String(row['name']));
  }

  async function count(db: Client, table: string) {
    const { rows } = await db.execute(`SELECT count(*) AS n FROM "${table}"`);
    return Number(rows[0]?.['n']);
  }

  // Banco com tudo da base, uma tentativa com abertura (a das 23h50 de 05/01 em São Paulo,
  // enviada às 00h05) e os downs da 0003 e da 0002 rodados.
  async function withOpeningThenDown() {
    const db = await openMigratedDb();
    await seedEveryTable(db);
    await insertRow(db, 'item_openings', {
      ...baseRows.item_openings,
      id: 'opening-2',
      opened_at: '2026-01-06T02:50:00.000Z',
    });
    await insertRow(db, 'review_logs', {
      ...baseRows.review_logs,
      id: 'log-2',
      reviewed_at: '2026-01-06T03:05:00.000Z',
      opening_id: 'opening-2',
      opened_at: '2026-01-06T02:50:00.000Z',
    });
    await db.executeMultiple(DOWN_0003);
    await db.executeMultiple(DOWN_0002);
    return db;
  }

  test('o up cria a tabela das aberturas, as duas colunas, o índice e o gatilho', async () => {
    const db = await openMigratedDb();
    try {
      expect(await tableNames(db)).toContain('item_openings');
      expect(await logColumns(db)).toEqual(expect.arrayContaining(OPENING_COLUMNS));
      expect(await indexNames(db)).toContain('review_logs_opening_id_unique');
      expect(await triggerNames(db)).toContain('review_logs_opening_match');
      expect(await migrationCount(db)).toBe(4);
    } finally {
      db.close();
    }
  });

  test('o down tira tabela, colunas, índice, gatilho e o registro, e guarda as tentativas', async () => {
    const db = await withOpeningThenDown();
    try {
      expect(await tableNames(db)).not.toContain('item_openings');
      for (const column of OPENING_COLUMNS) expect(await logColumns(db)).not.toContain(column);
      expect(await indexNames(db)).not.toContain('review_logs_opening_id_unique');
      expect(await triggerNames(db)).not.toContain('review_logs_opening_match');
      expect(await migrationCount(db)).toBe(2);
      const { rows } = await db.execute('SELECT id, reviewed_at FROM review_logs ORDER BY id');
      expect(rows.map((row) => [row['id'], row['reviewed_at']])).toEqual([
        ['log-1', baseRows.review_logs.reviewed_at],
        ['log-2', '2026-01-06T03:05:00.000Z'],
      ]);
      expect(await count(db, 'explanation_grades')).toBe(1);
    } finally {
      db.close();
    }
  });

  test('depois do down, a 0002 se aplica de novo, com as colunas e a tabela vazias', async () => {
    const db = await withOpeningThenDown();
    try {
      await runMigrations(db);
      expect(await migrationCount(db)).toBe(4);
      expect(await count(db, 'item_openings')).toBe(0);
      const { rows } = await db.execute(
        'SELECT count(*) AS n FROM review_logs WHERE opening_id IS NULL AND opened_at IS NULL',
      );
      expect(rows[0]).toMatchObject({ n: 2 });
      expect(await triggerNames(db)).toContain('review_logs_opening_match');
    } finally {
      db.close();
    }
  });
});

describe('0003_pratica_livre', () => {
  // Banco com tudo da base, uma tentativa de prática livre e o down da 0003 rodado.
  async function withFreePracticeThenDown() {
    const db = await openMigratedDb();
    await seedEveryTable(db);
    await insertRow(db, 'review_logs', { ...baseRows.review_logs, id: 'log-2', free_practice: 1 });
    await db.executeMultiple(DOWN_0003);
    return db;
  }

  test('o up cria a coluna com 0 nas tentativas que já existiam', async () => {
    const db = await openMigratedDb();
    try {
      await seedEveryTable(db);
      expect(await columnsOf(db, 'review_logs')).toContain('free_practice');
      const { rows } = await db.execute('SELECT free_practice FROM review_logs');
      expect(rows.map((row) => row['free_practice'])).toEqual([0]);
      expect(await migrationCount(db)).toBe(4);
    } finally {
      db.close();
    }
  });

  test('o down tira a coluna e o registro, e guarda as tentativas', async () => {
    const db = await withFreePracticeThenDown();
    try {
      expect(await columnsOf(db, 'review_logs')).not.toContain('free_practice');
      expect(await migrationCount(db)).toBe(3);
      const { rows } = await db.execute('SELECT id FROM review_logs ORDER BY id');
      expect(rows.map((row) => row['id'])).toEqual(['log-1', 'log-2']);
      expect(await triggerNames(db)).toContain('review_logs_opening_match');
    } finally {
      db.close();
    }
  });

  test('depois do down, a 0003 se aplica de novo, com 0 em todas', async () => {
    const db = await withFreePracticeThenDown();
    try {
      await runMigrations(db);
      expect(await migrationCount(db)).toBe(4);
      const { rows } = await db.execute('SELECT DISTINCT free_practice AS f FROM review_logs');
      expect(rows.map((row) => row['f'])).toEqual([0]);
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

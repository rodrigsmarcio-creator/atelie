import { getTableName, is } from 'drizzle-orm';
import { SQLiteTable } from 'drizzle-orm/sqlite-core';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import {
  isUnlocked,
  needsReview,
  skillStatus,
  type MemoryItem,
  type SkillState,
} from '@atelie/core';
import { createDb } from './client';
import { rebuildMemory } from './rebuild-memory';
import { setSetting } from './queries/settings';
import { getStateSnapshot } from './queries/snapshot';
import * as schema from './schema';
import { seedDatabase } from './seed';
import { isLocalFile, runSeedCli, type SeedCliIo } from './seed-cli';
import { baseRows, insertRow, openMigratedDrizzle } from './test-db';

type TestDb = Awaited<ReturnType<typeof openMigratedDrizzle>>;

const REFERENCE = '2026-12-15T18:00:00.000Z'; // 15h em São Paulo
const TIMEZONE = 'America/Sao_Paulo';
const skillId = (start: string) => start.padEnd(26, '0');

let db: TestDb;
beforeEach(async () => {
  db = await openMigratedDrizzle();
});
afterEach(() => {
  db.$client.close();
});

async function counts(): Promise<Record<string, number>> {
  const result: Record<string, number> = {};
  for (const table of Object.values(schema)) {
    if (is(table, SQLiteTable)) result[getTableName(table)] = await db.$count(table);
  }
  return result;
}

// Todas as linhas de todas as tabelas.
async function dump(): Promise<Record<string, unknown[]>> {
  const result: Record<string, unknown[]> = {};
  for (const table of Object.values(schema)) {
    if (!is(table, SQLiteTable)) continue;
    const rows = await db.select().from(table);
    result[getTableName(table)] = rows.map((row) => JSON.stringify(row)).sort();
  }
  return result;
}

const spDay = (iso: string) =>
  new Intl.DateTimeFormat('en-CA', { timeZone: TIMEZONE }).format(new Date(iso));

async function loadHistory() {
  const logs = await db.select().from(schema.reviewLogs);
  logs.sort((a, b) => a.reviewedAt.localeCompare(b.reviewedAt) || a.id.localeCompare(b.id));
  const items = new Map((await db.select().from(schema.items)).map((item) => [item.id, item]));
  const grades = await db.select().from(schema.explanationGrades);
  return logs.map((log) => {
    const item = items.get(log.itemId);
    if (item === undefined) throw new Error(`tentativa sem item: ${log.id}`);
    return { ...log, item, grades: grades.find((grade) => grade.reviewLogId === log.id) };
  });
}

type History = Awaited<ReturnType<typeof loadHistory>>;

// Escrita à mão, a partir dos critérios da seção 9 do docs/03-gregor.md: é a
// conferência independente das regras. Dias antes da referência e item da tentativa
// que completa cada prova.
const EXPECTED_PROOFS = [
  ['SEEDCAL01', 'autonomia', 21, 'I01'],
  ['SEEDCAL01', 'conceitual', 20, 'I04'],
  ['SEEDCAL01', 'explicacao', 20, 'I22'],
  ['SEEDCAL01', 'fluencia', 20, 'I14'],
  ['SEEDCAL01', 'problemas', 20, 'I21'],
  ['SEEDCAL02', 'autonomia', 19, 'I01'],
  ['SEEDCAL02', 'conceitual', 18, 'I04'],
  ['SEEDCAL03', 'autonomia', 19, 'I01'],
  ['SEEDCAL03', 'conceitual', 18, 'I04'],
  ['SEEDCAL04', 'autonomia', 16, 'I01'],
  ['SEEDRED01', 'autonomia', 17, 'I01'],
];

describe.each([
  ['à tarde', REFERENCE, 7],
  ['de manhã', '2026-12-15T10:00:00.000Z', 7],
  ['às 23:58 em São Paulo', '2026-12-16T02:58:00.000Z', 7],
  // A última tentativa, 10 minutos antes, cai no dia anterior.
  ['às 00:02 em São Paulo', '2026-12-15T03:02:00.000Z', 6],
])('cenário com referência %s', (_name, reference, streak) => {
  let history: History;
  let corrected: History; // sem a Explicação, que o app não corrige (D-100)
  let skills: SkillState[];
  let memory: MemoryItem[];
  beforeEach(async () => {
    expect(await seedDatabase(db, reference)).toMatchObject({ status: 'criado', items: 95 });
    history = await loadHistory();
    corrected = history.filter((log) => log.item.dimension !== 'explicacao');
    ({ skills, memory } = await getStateSnapshot(db, reference, TIMEZONE));
  });

  test('a situação de cada Ofício', () => {
    const states = skills.map((skill) => [skill.id.slice(4, 9), skillStatus(skill, skills).status]);
    expect(Object.fromEntries(states)).toEqual({
      CAL01: 'dominado',
      CAL02: 'liberado',
      CAL03: 'liberado',
      CAL04: 'em_pratica',
      CAL05: 'bloqueado',
      RED01: 'em_pratica',
      RED02: 'disponivel',
      RED03: 'bloqueado',
    });
    const proofsOf = (id: string) =>
      skills.find((skill) => skill.id === skillId(id))?.proofs.map((proof) => proof.kind);
    expect(proofsOf('SEEDCAL04')).toEqual(['autonomia']);
    expect(proofsOf('SEEDRED01')).toEqual(['autonomia']);
  });

  test('as provas calculadas são as esperadas, na tentativa que completou o critério', async () => {
    const rows = await db.select().from(schema.proofs);
    const found = rows.map((proof) => {
      const log = history.find((other) => other.id === proof.reviewLogId);
      if (log === undefined) throw new Error(`prova sem tentativa: ${proof.reviewLogId}`);
      // Na Explicação, a data é a da importação das notas.
      expect(proof.earnedAt).toBe(
        proof.kind === 'explicacao' ? log.grades?.gradedAt : log.reviewedAt,
      );
      const daysAgo =
        (Date.parse(spDay(reference)) - Date.parse(spDay(log.reviewedAt))) / 86_400_000;
      return [proof.skillId.slice(0, 9), proof.kind, daysAgo, log.itemId.slice(-3)];
    });
    expect(found.sort()).toEqual(EXPECTED_PROOFS);
  });

  test('"Precisa revisar" só no Redes 1', () => {
    const marked = skills.filter((skill) => needsReview(skill, memory, reference, TIMEZONE));
    expect(marked.map((skill) => skill.id)).toEqual([skillId('SEEDRED01')]);
  });

  test('memory:rebuild logo depois do seed não muda nenhuma linha', async () => {
    const before = await dump();
    const result = await rebuildMemory(db, { saveProofs: true });
    expect(result).toMatchObject({ status: 'refeita', missingProofs: [] });
    expect(await dump()).toEqual(before);
  });

  test('o primeiro acerto de cada Ofício é o que tem o raciocínio escrito', () => {
    for (const id of new Set(history.map((log) => log.skillId))) {
      const first = history.find((log) => log.skillId === id && log.correct);
      expect((first?.reasoning ?? '').length, id).toBeGreaterThanOrEqual(15);
    }
  });

  test('Ofício só recebe tentativa depois de os pré-requisitos abrirem', () => {
    for (const skill of skills) {
      const first = history.find((log) => log.skillId === skill.id);
      if (first === undefined) continue;
      const before = skills.map((other) => ({
        ...other,
        proofs: other.proofs.filter((proof) => proof.at < first.reviewedAt),
      }));
      expect(isUnlocked(skill, before), skill.name).toBe(true);
    }
  });

  test('só o Redes 1 tem itens vencidos, e todos os vistos dele', async () => {
    const states = await db.select().from(schema.memoryStates);
    expect(new Set(states.map((s) => s.itemId))).toEqual(new Set(corrected.map((l) => l.itemId)));
    for (const state of states) {
      const overdue = (state.dueAt ?? '') <= reference;
      expect(overdue, state.itemId).toBe(state.itemId.startsWith('SEEDRED01'));
    }
    const redes = history.filter((log) => log.skillId === skillId('SEEDRED01'));
    expect(new Set(redes.map((log) => log.item.kind === 'cartao'))).toEqual(new Set([true, false]));
  });

  test('Explicação: grava 0, sem erro, sem revisão e com a prova dada pela nota', async () => {
    const explanations = history.filter((log) => log.item.dimension === 'explicacao');
    expect(explanations.map((log) => log.correct)).toEqual([false, false]);
    const { attempts } = await getStateSnapshot(db, reference, TIMEZONE);
    const seen = attempts.filter((a) => a.itemId === explanations[0]?.itemId);
    expect(seen.map((a) => [a.correct, a.proofsEarned])).toEqual([
      [null, ['explicacao']],
      [null, []],
    ]);
  });

  test('memória: revisões, última data e vencimento seguem o histórico', async () => {
    for (const state of await db.select().from(schema.memoryStates)) {
      const own = history.filter((log) => log.itemId === state.itemId);
      expect(state.reps).toBe(own.length);
      expect(state.createdAt).toBe(own[0]?.reviewedAt);
      expect(state.lastReviewAt).toBe(own.at(-1)?.reviewedAt);
      expect(state.updatedAt).toBe(state.lastReviewAt);
      expect((state.dueAt ?? '') > (state.lastReviewAt ?? '')).toBe(true);
      expect(state.algoVersion).toBe('fsrs-5.4.2');
    }
  });

  test('fora do Redes 1, todo item visto tem 2 acertos em dias diferentes', () => {
    for (const itemId of new Set(corrected.map((log) => log.itemId))) {
      if (itemId.startsWith('SEEDRED01')) continue;
      const days = history
        .filter((log) => log.itemId === itemId && log.correct)
        .map((log) => spDay(log.reviewedAt));
      expect(new Set(days).size, itemId).toBeGreaterThanOrEqual(2);
    }
  });

  test('erro recente só no Cálculo 4, seguido de acerto', () => {
    const windowStart = new Date(Date.parse(reference) - 14 * 86_400_000).toISOString();
    const errors = corrected.filter((log) => !log.correct && log.reviewedAt >= windowStart);
    expect(errors.map((log) => log.skillId)).toEqual([skillId('SEEDCAL04')]);
    const after = history.filter(
      (log) => log.itemId === errors[0]?.itemId && log.reviewedAt > errors[0].reviewedAt,
    );
    expect(after.map((log) => log.correct)).toEqual([true]);
  });

  test('nenhuma tentativa no futuro nem antes do conteúdo', async () => {
    const [first] = history;
    expect((history.at(-1)?.reviewedAt ?? '') < reference).toBe(true);
    for (const item of await db.select().from(schema.items)) {
      expect(item.createdAt < (first?.reviewedAt ?? '')).toBe(true);
    }
  });

  test('ofensiva: 14 dias, um de falha, e a atual', () => {
    const days = [...new Set(history.map((log) => spDay(log.reviewedAt)))].sort();
    const runs: number[] = [];
    days.forEach((day, i) => {
      const previous = days[i - 1];
      const next = previous !== undefined && Date.parse(day) - Date.parse(previous) === 86_400_000;
      if (next) runs.push((runs.pop() ?? 0) + 1);
      else runs.push(1);
    });
    expect(runs).toEqual([14, streak]);
    const sinceLast = Date.parse(spDay(reference)) - Date.parse(days.at(-1) ?? '');
    expect(sinceLast).toBe(streak === 7 ? 0 : 86_400_000);
  });
});

test('as duas Explicações têm nota, com a importação das notas registrada', async () => {
  await seedDatabase(db, REFERENCE);
  const history = await loadHistory();
  const explanations = history.filter((log) => log.item.dimension === 'explicacao');
  expect(explanations).toHaveLength(2);
  for (const log of explanations) {
    expect(log.grades?.importId).toBe('SEEDIMPORT00000000000NOTAS');
    expect((log.grades?.gradedAt ?? '') > log.reviewedAt).toBe(true);
  }
  const rows = await db.select().from(schema.imports);
  expect(rows.map((row) => [row.kind, row.itemsInserted, row.gradesInserted])).toEqual(
    expect.arrayContaining([
      ['conteudo', 65, 0],
      ['conteudo', 30, 0],
      ['notas_explicacao', 0, 2],
    ]),
  );
});

test('nenhuma data vem do relógio', async () => {
  vi.useFakeTimers({ now: new Date('2031-05-05T12:00:00.000Z'), toFake: ['Date'] });
  try {
    await seedDatabase(db, REFERENCE);
  } finally {
    vi.useRealTimers();
  }
  for (const table of Object.values(schema)) {
    if (!is(table, SQLiteTable)) continue;
    expect(JSON.stringify(await db.select().from(table)), getTableName(table)).not.toContain(
      '2031-',
    );
  }
});

describe('o que já existe no banco', () => {
  test('segunda execução, mesmo em outro dia: não muda nenhuma contagem', async () => {
    await seedDatabase(db, REFERENCE);
    const before = await counts();
    expect(await seedDatabase(db, '2027-01-20T18:00:00.000Z')).toEqual({ status: 'ja_existe' });
    expect(await counts()).toEqual(before);
  });

  test('sem as tabelas: recusa', async () => {
    const empty = await createDb(':memory:');
    try {
      expect(await seedDatabase(empty, REFERENCE)).toEqual({ status: 'sem_tabelas' });
    } finally {
      empty.$client.close();
    }
  });

  test.each(['programs', 'materials', 'imports', 'plans'] as const)(
    'linha de outra origem em %s: recusa e não grava nada',
    async (table) => {
      await insertRow(db.$client, table, baseRows[table]);
      const before = await counts();
      expect(await seedDatabase(db, REFERENCE)).toEqual({
        status: 'banco_com_outros_dados',
        table,
      });
      expect(await counts()).toEqual(before);
    },
  );

  test('matéria de outra origem: recusa', async () => {
    await insertRow(db.$client, 'subjects', { ...baseRows.subjects, program_id: null });
    expect(await seedDatabase(db, REFERENCE)).toMatchObject({ table: 'subjects' });
  });

  test('o fuso salvo é o mesmo que o memory:rebuild usa', async () => {
    await setSetting(db, 'fuso_horario', 'Asia/Tokyo');
    // Às 10h UTC o fuso muda os dias do histórico; às 18h, as distâncias ficam iguais.
    await seedDatabase(db, '2026-12-15T10:00:00.000Z');
    const before = await dump();
    await rebuildMemory(db, { saveProofs: true });
    expect(await dump()).toEqual(before);
  });

  test('configuração salva não impede', async () => {
    await insertRow(db.$client, 'settings', baseRows.settings);
    expect(await seedDatabase(db, REFERENCE)).toMatchObject({ status: 'criado' });
  });

  // Um gatilho que falha simula a execução que parou no meio.
  test.each([
    ['entre as duas matérias', 'subjects', "NEW.id LIKE 'SEEDRED%'", { subjects: 1 }],
    ['no meio do histórico', 'proofs', "NEW.kind = 'problemas'", { subjects: 2 }],
  ])('parou %s: nada pela metade, e rodar de novo completa', async (_name, table, when, left) => {
    await db.$client.execute(
      `CREATE TRIGGER falha BEFORE INSERT ON ${table} WHEN ${when}
       BEGIN SELECT RAISE(ABORT, 'parou'); END`,
    );
    await expect(seedDatabase(db, REFERENCE)).rejects.toThrow();
    expect(await counts()).toMatchObject({ ...left, review_logs: 0, memory_states: 0, proofs: 0 });

    await db.$client.execute('DROP TRIGGER falha');
    expect(await seedDatabase(db, REFERENCE)).toMatchObject({ status: 'criado' });
    expect(await counts()).toMatchObject({ subjects: 2, skills: 8, items: 95, imports: 3 });
  });
});

describe('comando', () => {
  function makeIo(url: string | undefined, overrides: Partial<SeedCliIo> = {}) {
    const out: string[] = [];
    const err: string[] = [];
    const openDb = vi.fn(async () => ({ db, close: () => undefined }));
    const io: SeedCliIo = {
      env: { DATABASE_URL: url },
      now: () => REFERENCE,
      out: (line) => out.push(line),
      err: (line) => err.push(line),
      openDb,
      ...overrides,
    };
    return { io, out, err, openDb };
  }

  test.each([
    ['file:./data/atelie.db', true],
    ['file:C:/dev/atelie.db', true],
    ['file:///C:/dev/atelie.db', true],
    ['file:', false],
    ['file://', false],
    ['file:?mode=memory', false],
    ['file::memory:', false],
    ['file::memory:?cache=shared', false],
    [':memory:', false],
    ['libsql://exemplo.turso.io', false],
    ['https://exemplo.turso.io', false],
    ['file:libsql://exemplo.invalid', false],
    ['file:http%3A//exemplo.invalid', false],
    ['file:%3Amemory%3A', false],
    ['file:%', false],
  ])('%s é arquivo local? %s', (url, expected) => {
    expect(isLocalFile(url)).toBe(expected);
  });

  test('banco remoto: recusa sem abrir e sem repetir o endereço', async () => {
    const { io, err, openDb } = makeIo('libsql://exemplo.turso.io?authToken=ficticio');
    expect(await runSeedCli(io)).toBe(1);
    expect(err.join()).toContain('só aceita banco em arquivo local');
    expect(err.join()).not.toContain('ficticio');
    expect(openDb).not.toHaveBeenCalled();
  });

  test('sem DATABASE_URL: recusa', async () => {
    const { io, err } = makeIo(undefined);
    expect(await runSeedCli(io)).toBe(1);
    expect(err.join()).toContain('DATABASE_URL');
  });

  test('cria e, na segunda vez, avisa; as duas saem com 0', async () => {
    const { io, out } = makeIo('file:./teste.db');
    expect(await runSeedCli(io)).toBe(0);
    expect(await runSeedCli(io)).toBe(0);
    expect(out[0]).toContain('Cenário criado');
    expect(out[1]).toContain('já está neste banco');
  });

  test('banco com outros dados: sai com 1 e diz a tabela', async () => {
    await insertRow(db.$client, 'programs', baseRows.programs);
    const { io, err } = makeIo('file:./teste.db');
    expect(await runSeedCli(io)).toBe(1);
    expect(err.join()).toContain('"programs"');
  });

  test('sem as tabelas: sai com 1 e pede o db:migrate', async () => {
    const empty = await createDb(':memory:');
    const { io, err } = makeIo('file:./teste.db', {
      openDb: async () => ({ db: empty, close: () => empty.$client.close() }),
    });
    expect(await runSeedCli(io)).toBe(1);
    expect(err.join()).toContain('pnpm db:migrate');
  });
});

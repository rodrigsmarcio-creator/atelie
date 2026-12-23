import { getTableName, is } from 'drizzle-orm';
import { SQLiteTable } from 'drizzle-orm/sqlite-core';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { createDb } from './client';
import * as schema from './schema';
import { seedDatabase } from './seed';
import { isLocalFile, runSeedCli, type SeedCliIo } from './seed-cli';
import { baseRows, insertRow, openMigratedDrizzle } from './test-db';

type TestDb = Awaited<ReturnType<typeof openMigratedDrizzle>>;

const REFERENCE = '2026-12-15T18:00:00.000Z'; // 15h em São Paulo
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

// ---- Critérios da seção 9 do docs/03-gregor.md, conferidos sobre o histórico.
// Provisório: o ATL-93 (evaluateProofs) passa a ser o dono destas regras.

const spDay = (iso: string) =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(new Date(iso));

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

function earned(all: History): Set<string> {
  const logs = all.filter((log) => log.item.kind !== 'cartao' && !log.viewedSolution);
  const hits = logs.filter((log) => log.correct);
  const result = new Set<string>();

  if (hits.some((log) => (log.reasoning ?? '').length >= 15)) result.add('autonomia');

  const conceptual = logs.filter((log) => log.item.dimension === 'conceitual');
  const lastByEvidence = new Map(conceptual.map((log) => [log.item.evidence, log.correct]));
  const good = conceptual.filter((log) => log.correct && lastByEvidence.get(log.item.evidence));
  const evidences = new Set(good.map((log) => log.item.evidence));
  if (
    evidences.size >= 3 &&
    evidences.has('discriminacao') &&
    new Set(good.map((log) => spDay(log.reviewedAt))).size >= 2
  ) {
    result.add('conceitual');
  }

  const fluency = logs
    .filter((log) => log.item.dimension === 'fluencia')
    .slice(-10)
    .filter(
      (log) =>
        log.correct &&
        (log.item.expectedSeconds === null || log.answerMs <= 2 * log.item.expectedSeconds * 1000),
    );
  const perDay = new Map<string, number>();
  for (const log of fluency) {
    const day = spDay(log.reviewedAt);
    perDay.set(day, (perDay.get(day) ?? 0) + 1);
  }
  if (fluency.length >= 9 && [...perDay.values()].filter((n) => n >= 4).length >= 2) {
    result.add('fluencia');
  }

  for (const roundId of new Set(logs.map((log) => log.roundId).filter((id) => id !== null))) {
    const round = logs.filter((log) => log.roundId === roundId);
    const categories = round.map((log) => log.item.category).sort();
    const fresh = round.every((log) => logs.find((l) => l.itemId === log.itemId) === log);
    if (
      fresh &&
      categories.join() === 'nao_rotineira,nao_rotineira,rotineira,rotineira,transferencia' &&
      round.filter((log) => log.correct).length >= 4 &&
      round.some((log) => log.correct && log.item.category === 'transferencia')
    ) {
      result.add('problemas');
    }
  }

  const approved = logs.some(({ grades: g }) => {
    if (g === undefined) return false;
    const total = g.correcao + g.justificativa + g.coerencia + g.aplicacao + g.limitacoes;
    return (
      total >= 8 && g.correcao === 2 && g.justificativa === 2 && g.coerencia > 0 && g.aplicacao > 0
    );
  });
  if (approved) result.add('explicacao');
  return result;
}

// Estado do Ofício (docs/03-gregor.md, seção 1); todas as dimensões se aplicam no seed.
function stateOf(proofs: ReadonlySet<string>, prereqsOpen: boolean): string {
  if (!prereqsOpen) return 'Bloqueado';
  if (proofs.size === 0) return 'Disponível';
  if (proofs.size === 5) return 'Dominado';
  return proofs.size >= 2 && proofs.has('conceitual') ? 'Liberado' : 'Em prática';
}

const opens = (proofs: ReadonlySet<string>) => proofs.size >= 2 && proofs.has('conceitual');

// ----

describe.each([
  ['à tarde', REFERENCE, 7],
  ['de manhã', '2026-12-15T10:00:00.000Z', 7],
  ['às 23:58 em São Paulo', '2026-12-16T02:58:00.000Z', 7],
  // A última tentativa, 10 minutos antes, cai no dia anterior.
  ['às 00:02 em São Paulo', '2026-12-15T03:02:00.000Z', 6],
])('cenário com referência %s', (_name, reference, streak) => {
  let history: History;
  beforeEach(async () => {
    expect(await seedDatabase(db, reference)).toMatchObject({ status: 'criado', items: 95 });
    history = await loadHistory();
  });

  test('a situação de cada Ofício, pelas provas e pelo histórico', async () => {
    const proofs = await db.select().from(schema.proofs);
    const prereqs = await db.select().from(schema.skillPrereqs);
    const states = (proofsOf: (id: string) => Set<string>) =>
      ['CAL01', 'CAL02', 'CAL03', 'CAL04', 'CAL05', 'RED01', 'RED02', 'RED03'].map((name) => {
        const id = skillId(`SEED${name}`);
        const open = prereqs
          .filter((edge) => edge.skillId === id)
          .every((edge) => opens(proofsOf(edge.prereqId)));
        return [name, stateOf(proofsOf(id), open)];
      });
    const expected = [
      ['CAL01', 'Dominado'],
      ['CAL02', 'Liberado'],
      ['CAL03', 'Liberado'],
      ['CAL04', 'Em prática'],
      ['CAL05', 'Bloqueado'],
      ['RED01', 'Em prática'],
      ['RED02', 'Disponível'],
      ['RED03', 'Bloqueado'],
    ];
    const recorded = (id: string) =>
      new Set<string>(proofs.filter((proof) => proof.skillId === id).map((proof) => proof.kind));
    const computed = (id: string) => earned(history.filter((log) => log.skillId === id));
    expect(states(recorded)).toEqual(expected);
    expect(states(computed)).toEqual(expected);
    for (const id of new Set(history.map((log) => log.skillId))) {
      expect(computed(id), id).toEqual(recorded(id));
    }
    expect(recorded(skillId('SEEDCAL04'))).toEqual(new Set(['autonomia']));
    expect(recorded(skillId('SEEDRED01'))).toEqual(new Set(['autonomia']));
  });

  test('cada prova nasce na tentativa que completou o critério', async () => {
    for (const proof of await db.select().from(schema.proofs)) {
      const own = history.filter((log) => log.skillId === proof.skillId);
      const at = own.findIndex((log) => log.id === proof.reviewLogId);
      const label = `${proof.skillId} ${proof.kind}`;
      expect(earned(own.slice(0, at)).has(proof.kind), `${label}, antes`).toBe(false);
      expect(earned(own.slice(0, at + 1)).has(proof.kind), `${label}, com ela`).toBe(true);
    }
  });

  test('o primeiro acerto de cada Ofício é o que tem o raciocínio escrito', () => {
    for (const id of new Set(history.map((log) => log.skillId))) {
      const first = history.find((log) => log.skillId === id && log.correct);
      expect((first?.reasoning ?? '').length, id).toBeGreaterThanOrEqual(15);
    }
  });

  test('Ofício só recebe tentativa depois de os pré-requisitos abrirem', async () => {
    const proofs = await db.select().from(schema.proofs);
    for (const edge of await db.select().from(schema.skillPrereqs)) {
      const first = history.find((log) => log.skillId === edge.skillId);
      if (first === undefined) continue;
      const before = proofs.filter(
        (p) => p.skillId === edge.prereqId && p.earnedAt < first.reviewedAt,
      );
      expect(opens(new Set(before.map((p) => p.kind))), edge.skillId).toBe(true);
    }
  });

  test('só o Redes 1 tem itens vencidos, e todos os vistos dele', async () => {
    const states = await db.select().from(schema.memoryStates);
    expect(new Set(states.map((s) => s.itemId))).toEqual(new Set(history.map((l) => l.itemId)));
    for (const state of states) {
      const overdue = (state.dueAt ?? '') <= reference;
      expect(overdue, state.itemId).toBe(state.itemId.startsWith('SEEDRED01'));
    }
    const redes = history.filter((log) => log.skillId === skillId('SEEDRED01'));
    expect(new Set(redes.map((log) => log.item.kind === 'cartao'))).toEqual(new Set([true, false]));
  });

  test('memória: vencimento é a última revisão mais o intervalo', async () => {
    for (const state of await db.select().from(schema.memoryStates)) {
      const own = history.filter((log) => log.itemId === state.itemId);
      expect(state.lastReviewAt).toBe(own.at(-1)?.reviewedAt);
      expect(state.reps).toBe(own.length);
      expect(state.stability).toBe(state.scheduledDays);
      const elapsed = Date.parse(state.dueAt ?? '') - Date.parse(state.lastReviewAt ?? '');
      expect(elapsed).toBe(state.scheduledDays * 86_400_000);
    }
  });

  test('fora do Redes 1, todo item visto tem 2 acertos em dias diferentes', () => {
    for (const itemId of new Set(history.map((log) => log.itemId))) {
      if (itemId.startsWith('SEEDRED01')) continue;
      const days = history
        .filter((log) => log.itemId === itemId && log.correct)
        .map((log) => spDay(log.reviewedAt));
      expect(new Set(days).size, itemId).toBeGreaterThanOrEqual(2);
    }
  });

  test('erro recente só no Cálculo 4, seguido de acerto', () => {
    const windowStart = new Date(Date.parse(reference) - 14 * 86_400_000).toISOString();
    const errors = history.filter((log) => !log.correct && log.reviewedAt >= windowStart);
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

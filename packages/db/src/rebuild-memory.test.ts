import { schedule, type Grade, type MemoryCard } from '@atelie/core';
import { eq } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { createDb } from './client';
import { setSetting } from './queries/settings';
import { rebuildMemory, runRebuildCli, type RebuildCliIo } from './rebuild-memory';
import * as schema from './schema';
import { seedDatabase } from './seed';
import { baseRows, insertRow, openMigratedDrizzle } from './test-db';

type TestDb = Awaited<ReturnType<typeof openMigratedDrizzle>>;
type Row = Parameters<typeof insertRow>[2];

const SP = 'America/Sao_Paulo';
let db: TestDb;
beforeEach(async () => {
  db = await openMigratedDrizzle();
});
afterEach(() => {
  vi.restoreAllMocks();
  db.$client.close();
});

const memory = () => db.select().from(schema.memoryStates).orderBy(schema.memoryStates.itemId);
const savedProofs = () =>
  db.select().from(schema.proofs).orderBy(schema.proofs.skillId, schema.proofs.kind);
const logs = () => db.select().from(schema.reviewLogs).orderBy(schema.reviewLogs.id);
const apply = () => rebuildMemory(db, { saveProofs: true });

// Um Ofício sem histórico, com os itens pedidos.
async function openSkill(items: Record<string, Row>) {
  await insertRow(db.$client, 'programs', baseRows.programs);
  await insertRow(db.$client, 'subjects', baseRows.subjects);
  await insertRow(db.$client, 'materials', baseRows.materials);
  await insertRow(db.$client, 'skills', baseRows.skills);
  for (const [id, row] of Object.entries(items)) {
    await insertRow(db.$client, 'items', { ...baseRows.items, id, ...row });
  }
}
const addLog = (id: string, itemId: string, at: string, row: Row = {}) =>
  insertRow(db.$client, 'review_logs', {
    ...baseRows.review_logs,
    id,
    item_id: itemId,
    reviewed_at: at,
    created_at: at,
    answer_ms: 10_000,
    ...row,
  });

describe('sobre o seed', () => {
  beforeEach(async () => {
    await seedDatabase(db, '2026-12-15T15:00:00.000Z');
  });

  test('com as duas tabelas vazias, volta tudo igual, e o histórico não muda', async () => {
    const before = [await memory(), await savedProofs(), await logs()];
    await db.delete(schema.memoryStates);
    await db.delete(schema.proofs);
    expect(await apply()).toMatchObject({ status: 'refeita', proofsSaved: true });
    expect([await memory(), await savedProofs(), await logs()]).toEqual(before);
  });

  test('memória estragada é corrigida', async () => {
    const before = await memory();
    await db.update(schema.memoryStates).set({ stability: 99, reps: 0 });
    await apply();
    expect(await memory()).toEqual(before);
  });

  test('sem gravar as provas: lista a que falta e deixa a tabela como estava', async () => {
    await db.delete(schema.proofs).where(eq(schema.proofs.kind, 'fluencia'));
    const before = await savedProofs();
    const result = await rebuildMemory(db, { saveProofs: false });
    expect(result).toMatchObject({
      proofsSaved: false,
      missingProofs: [{ kind: 'fluencia', earnedAt: '2026-11-25T15:15:00.000Z' }],
    });
    expect(await savedProofs()).toEqual(before);
  });

  test('prova gravada que o histórico de hoje não daria continua, sem mudar', async () => {
    const [log] = await logs();
    const extra = {
      skillId: 'SEEDRED0100000000000000000',
      kind: 'fluencia' as const,
      reviewLogId: log?.id ?? '',
      earnedAt: '2026-12-01T00:00:00.000Z',
    };
    await db.insert(schema.proofs).values(extra);
    await apply();
    expect(await savedProofs()).toContainEqual(extra);
  });

  test('dimensão marcada depois como "não se aplica" não volta com a tabela vazia', async () => {
    await db.update(schema.skills).set({ notApplicableJson: ['fluencia'] });
    await db.delete(schema.proofs);
    await apply();
    const kinds = (await savedProofs()).map((proof) => proof.kind);
    expect(kinds).toHaveLength(10);
    expect(kinds).not.toContain('fluencia');
  });

  test('prova gravada por outro comando no meio: fica a que chegou primeiro', async () => {
    const [saved] = await savedProofs();
    if (saved === undefined) throw new Error('seed sem provas');
    await db.delete(schema.proofs);
    const batch = db.batch.bind(db) as (...args: unknown[]) => Promise<never>;
    let calls = 0;
    vi.spyOn(db, 'batch').mockImplementation((async (...args: unknown[]) => {
      calls += 1;
      if (calls === 2) await db.insert(schema.proofs).values({ ...saved, earnedAt: 'primeira' });
      return batch(...args);
    }) as never);
    expect(await apply()).toMatchObject({ status: 'refeita' });
    expect(await savedProofs()).toHaveLength(11);
    expect(await savedProofs()).toContainEqual({ ...saved, earnedAt: 'primeira' });
  });

  test('tentativa que entra entre a leitura e a gravação: o banco fica intacto', async () => {
    await db.update(schema.memoryStates).set({ stability: 99 });
    await db.delete(schema.proofs).where(eq(schema.proofs.kind, 'fluencia'));
    const before = [await memory(), await savedProofs()];
    const batch = db.batch.bind(db) as (...args: unknown[]) => Promise<never>;
    let calls = 0;
    vi.spyOn(db, 'batch').mockImplementation((async (...args: unknown[]) => {
      calls += 1;
      if (calls === 2) {
        await addLog('log-novo', 'SEEDRED0100000000000000I01', '2026-12-15T14:59:00.000Z', {
          skill_id: 'SEEDRED0100000000000000000',
        });
      }
      return batch(...args);
    }) as never);
    expect(await apply()).toEqual({ status: 'historico_mudou' });
    expect([await memory(), await savedProofs()]).toEqual(before);
    // Rodar de novo conserta.
    expect(await apply()).toMatchObject({ status: 'refeita' });
  });

  test('falha no meio da gravação: nada muda, e o erro aparece', async () => {
    await db.delete(schema.proofs);
    const before = await memory();
    await db.$client.execute(
      `CREATE TRIGGER falha BEFORE INSERT ON proofs WHEN NEW.kind = 'problemas'
       BEGIN SELECT RAISE(ABORT, 'parou'); END`,
    );
    await expect(apply()).rejects.toThrow();
    expect(await memory()).toEqual(before);
    expect(await savedProofs()).toEqual([]);
  });

  test('o seed usa o mesmo fuso que o rebuild', async () => {
    const other = await openMigratedDrizzle();
    await setSetting(other, 'fuso_horario', 'Asia/Tokyo');
    await seedDatabase(other, '2026-12-15T15:00:00.000Z');
    const seeded = await other.select().from(schema.memoryStates);
    await rebuildMemory(other, { saveProofs: false });
    expect(await other.select().from(schema.memoryStates)).toEqual(seeded);
    other.$client.close();
  });

  test('item arquivado mantém a memória', async () => {
    const before = await memory();
    await db.update(schema.items).set({ archivedAt: '2026-12-15T00:00:00.000Z' });
    await apply();
    expect(await memory()).toEqual(before);
  });
});

describe('histórico curto', () => {
  const D1 = '2026-12-01T15:00:00.000Z';
  const D2 = '2026-12-02T15:00:00.000Z';
  const D5 = '2026-12-05T15:00:00.000Z';
  const D6 = '2026-12-06T15:00:00.000Z';

  const chain = (...steps: [Grade, string][]) => {
    let card: MemoryCard | null = null;
    for (const [grade, at] of steps) card = schedule(card, grade, at, SP);
    return card;
  };

  test('a linha inteira: teto do cartão, erro e solução vista', async () => {
    await openSkill({
      cartao: { kind: 'cartao' },
      questao: {},
      vista: {},
    });
    // Cartão: Fácil na 2ª tentativa vale no máximo Difícil (2); depois, esgotou.
    await addLog('l1', 'cartao', D1, { grade: 4, attempt: 2 });
    await addLog('l2', 'cartao', D5, { grade: 3, attempt: 3, correct: 0 });
    // Questão: certa, errada, e uma com a solução aberta, que não conta.
    await addLog('l3', 'questao', D1);
    await addLog('l4', 'questao', D2);
    await addLog('l5', 'questao', D5, { correct: 0 });
    await addLog('l6', 'questao', D6, { viewed_solution: 1 });
    await addLog('l7', 'vista', D1, { viewed_solution: 1 });
    await apply();

    const base = { algoVersion: 'fsrs-5.4.2', createdAt: D1, updatedAt: D5, lastReviewAt: D5 };
    expect(await memory()).toEqual([
      { itemId: 'cartao', ...chain([2, D1], [1, D5]), ...base, reps: 2, lapses: 0 },
      { itemId: 'questao', ...chain([3, D1], [3, D2], [1, D5]), ...base, reps: 3, lapses: 1 },
    ]);
  });

  test('cartão sem nota não agenda nem derruba o comando', async () => {
    await openSkill({ cartao: { kind: 'cartao' } });
    await addLog('l1', 'cartao', D1);
    expect(await apply()).toMatchObject({ status: 'refeita', items: 0 });
  });

  test('datas iguais: vale a ordem dos IDs, não a de gravação', async () => {
    await openSkill({ questao: {} });
    await addLog('l2', 'questao', D1, { correct: 0 });
    await addLog('l1', 'questao', D1);
    await apply();
    const [row] = await memory();
    expect(row).toMatchObject({ ...chain([3, D1], [1, D1]) });
  });

  test('Fluência conquistada repetindo um exercício só continua depois do --apply', async () => {
    await openSkill({ fluencia: { dimension: 'fluencia' } });
    const minute = (day: string, n: number) => new Date(Date.parse(day) + n * 60_000).toISOString();
    for (let n = 0; n < 10; n++) await addLog(`f${n}`, 'fluencia', minute(n < 5 ? D1 : D2, n));

    // Recalculado do zero (sem prova gravada), o histórico de hoje não dá mais a Fluência:
    // são 10 respostas ao mesmo item (D-121). Só a Autonomia sai.
    expect(await rebuildMemory(db, { saveProofs: false })).toMatchObject({
      missingProofs: [{ kind: 'autonomia' }],
    });

    const old = {
      skillId: 'skill-1',
      kind: 'fluencia' as const,
      reviewLogId: 'f9',
      earnedAt: minute(D2, 9),
    };
    await db.insert(schema.proofs).values(old);
    expect(await apply()).toMatchObject({
      status: 'refeita',
      missingProofs: [{ kind: 'autonomia' }],
    });
    expect(await savedProofs()).toEqual([
      { skillId: 'skill-1', kind: 'autonomia', reviewLogId: 'f0', earnedAt: D1 },
      old,
    ]);
  });

  test('prova conquistada antes de um erro continua saindo', async () => {
    const concept = (evidence: string) => ({ dimension: 'conceitual', evidence });
    await openSkill({
      i1: concept('reconhecimento'),
      i2: concept('interpretacao'),
      i3: concept('discriminacao'),
    });
    await addLog('l1', 'i1', D1);
    await addLog('l2', 'i2', D1);
    await addLog('l3', 'i3', D2);
    await addLog('l4', 'i3', D5, { correct: 0 });
    await apply();
    expect(await savedProofs()).toEqual([
      { skillId: 'skill-1', kind: 'autonomia', reviewLogId: 'l1', earnedAt: D1 },
      { skillId: 'skill-1', kind: 'conceitual', reviewLogId: 'l3', earnedAt: D2 },
    ]);
  });

  test('a segunda Explicação avaliada antes ganha a prova, na data da importação', async () => {
    await openSkill({
      e1: {
        kind: 'aberta',
        options_json: null,
        dimension: 'explicacao',
        followup: 'E se mudar?',
        rubric_json: '{}',
      },
    });
    await addLog('l1', 'e1', D1);
    await addLog('l2', 'e1', D2);
    for (const [n, log, at] of [
      ['1', 'l2', D5],
      ['2', 'l1', D6],
    ] as const) {
      await insertRow(db.$client, 'imports', { ...baseRows.imports, id: `imp${n}`, ran_at: at });
      await insertRow(db.$client, 'explanation_grades', {
        ...baseRows.explanation_grades,
        id: `g${n}`,
        review_log_id: log,
        import_id: `imp${n}`,
        coerencia: 2,
        aplicacao: 2,
      });
    }
    await apply();
    expect(await savedProofs()).toContainEqual({
      skillId: 'skill-1',
      kind: 'explicacao',
      reviewLogId: 'l2',
      earnedAt: D5,
    });
  });

  const explanation: Row = {
    kind: 'aberta',
    options_json: null,
    dimension: 'explicacao',
    followup: 'E se mudar?',
    rubric_json: '{}',
  };
  const addGrade = async (log: string, at: string) => {
    await insertRow(db.$client, 'imports', { ...baseRows.imports, id: 'imp1', ran_at: at });
    await insertRow(db.$client, 'explanation_grades', {
      ...baseRows.explanation_grades,
      review_log_id: log,
      import_id: 'imp1',
    });
  };

  test('prova completada depois da última nota importada também sai', async () => {
    await openSkill({ e1: explanation, questao: {} });
    await addLog('l1', 'e1', D1);
    await addGrade('l1', D2);
    await addLog('l2', 'questao', D5);
    await apply();
    expect(await savedProofs()).toContainEqual({
      skillId: 'skill-1',
      kind: 'autonomia',
      reviewLogId: 'l2',
      earnedAt: D5,
    });
  });

  test('nota que chega entre a leitura e a gravação: nada muda', async () => {
    await openSkill({ e1: explanation });
    await addLog('l1', 'e1', D1);
    const batch = db.batch.bind(db) as (...args: unknown[]) => Promise<never>;
    let calls = 0;
    vi.spyOn(db, 'batch').mockImplementation((async (...args: unknown[]) => {
      calls += 1;
      if (calls === 2) await addGrade('l1', D2);
      return batch(...args);
    }) as never);
    expect(await apply()).toEqual({ status: 'historico_mudou' });
  });

  test.each<[string, string, string[]]>([
    ['com raciocínio', 'porque a derivada zera', ['autonomia']],
    ['só com espaços', ' '.repeat(30), []],
  ])('acerto rápido %s', async (_name, reasoning, kinds) => {
    await openSkill({ questao: {} });
    await addLog('l1', 'questao', D1, { answer_ms: 1000, reasoning });
    await apply();
    expect((await savedProofs()).map((proof) => proof.kind)).toEqual(kinds);
  });

  test('mais itens que um lote de gravação: todos ficam', async () => {
    const ids = Array.from({ length: 501 }, (_, i) => `item-${String(i).padStart(3, '0')}`);
    await openSkill(Object.fromEntries(ids.map((id) => [id, {}])));
    for (const id of ids) await addLog(`log-${id}`, id, D1);
    await apply();
    expect(await memory()).toHaveLength(501);
  });

  test('o dia vem do fuso de settings', async () => {
    await openSkill({ questao: {} });
    await addLog('l1', 'questao', '2026-12-01T23:50:00.000Z');
    await addLog('l2', 'questao', '2026-12-02T00:10:00.000Z');
    await apply();
    expect((await memory())[0]?.scheduledDays).toBe(2);
    await setSetting(db, 'fuso_horario', 'UTC');
    await apply();
    expect((await memory())[0]?.scheduledDays).toBe(7);
  });

  test('banco sem histórico: refaz zero itens e apaga a sobra', async () => {
    await openSkill({ 'item-1': {} });
    await insertRow(db.$client, 'memory_states', baseRows.memory_states);
    expect(await apply()).toEqual({
      status: 'refeita',
      items: 0,
      missingProofs: [],
      proofsSaved: true,
    });
    expect(await memory()).toEqual([]);
  });
});

describe('comando', () => {
  function makeIo(overrides: Partial<RebuildCliIo> = {}) {
    const out: string[] = [];
    const err: string[] = [];
    const io: RebuildCliIo = {
      env: {},
      out: (line) => out.push(line),
      err: (line) => err.push(line),
      openDb: async () => ({ db, close: () => undefined }),
      ...overrides,
    };
    return { io, out, err };
  }

  test('lista as provas por padrão e só grava com --apply', async () => {
    await seedDatabase(db, '2026-12-15T15:00:00.000Z');
    await db.delete(schema.proofs);
    const first = makeIo();
    expect(await runRebuildCli([], first.io)).toBe(0);
    expect(first.out[0]).toBe('Memória refeita: 47 itens.');
    expect(first.out.filter((line) => line.startsWith('Prova que falta'))).toHaveLength(11);
    expect(first.out.at(-1)).toContain('--apply');
    expect(await savedProofs()).toEqual([]);

    const second = makeIo();
    expect(await runRebuildCli(['--apply'], second.io)).toBe(0);
    expect(await savedProofs()).toHaveLength(11);

    const third = makeIo();
    expect(await runRebuildCli([], third.io)).toBe(0);
    expect(third.out.at(-1)).toBe('Nenhuma prova faltando.');
  });

  test('opção desconhecida: mostra o uso e não abre o banco', async () => {
    const openDb = vi.fn();
    const { io, err } = makeIo({ openDb });
    expect(await runRebuildCli(['--aplicar'], io)).toBe(2);
    expect(err.join()).toContain('--apply');
    expect(openDb).not.toHaveBeenCalled();
  });

  test('sem DATABASE_URL: sai com 1 e diz o que falta', async () => {
    const { err } = makeIo();
    const io = { env: {}, out: () => undefined, err: (line: string) => err.push(line) };
    expect(await runRebuildCli([], io)).toBe(1);
    expect(err.join()).toContain('DATABASE_URL');
  });

  test('sem as tabelas: sai com 1 e pede o db:migrate', async () => {
    const empty = await createDb(':memory:');
    const { io, err } = makeIo({
      openDb: async () => ({ db: empty, close: () => empty.$client.close() }),
    });
    expect(await runRebuildCli([], io)).toBe(1);
    expect(err.join()).toContain('pnpm db:migrate');
  });

  test('fuso inválido: sai com 1 e não grava nada', async () => {
    await seedDatabase(db, '2026-12-15T15:00:00.000Z');
    await setSetting(db, 'fuso_horario', 'Marte/Base');
    const before = await memory();
    const { io, err } = makeIo();
    expect(await runRebuildCli([], io)).toBe(1);
    expect(err.join()).toContain('fuso_horario');
    expect(await memory()).toEqual(before);
  });
});

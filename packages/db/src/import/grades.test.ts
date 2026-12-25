import { isUnlocked, totalXp } from '@atelie/core';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { recordReview } from '../queries/record-review';
import { getStateSnapshot } from '../queries/snapshot';
import { rebuildMemory } from '../rebuild-memory';
import { explanationGrades, imports, memoryStates, proofs, reviewLogs } from '../schema';
import { baseRows, insertRow, openMigratedDrizzle, type Row } from '../test-db';
import { id, type Raw } from './builders';
import { exampleNotas } from './fixtures';
import { runImport } from './run';
import { parseImportFile } from './schema';
import { validateImportFile } from './validate';

const SP = 'America/Sao_Paulo';
const D1 = '2026-12-01T15:00:00.000Z';
const D2 = '2026-12-02T15:00:00.000Z';
const D3 = '2026-12-03T15:00:00.000Z';
const D4 = '2026-12-04T15:00:00.000Z';

const EXPLICACAO: Row = {
  kind: 'aberta',
  options_json: null,
  dimension: 'explicacao',
  followup: 'E se mudar?',
  rubric_json: '{}',
};

let db: Awaited<ReturnType<typeof openMigratedDrizzle>>;
let importNumber: number;

// Dois Ofícios, o segundo exige o primeiro, que já tem a Conceitual e a Autonomia.
beforeEach(async () => {
  db = await openMigratedDrizzle();
  importNumber = 0;
  const client = db.$client;
  await insertRow(client, 'programs', baseRows.programs);
  await insertRow(client, 'subjects', baseRows.subjects);
  await insertRow(client, 'skills', {
    ...baseRows.skills,
    not_applicable_json: '["fluencia","problemas"]',
  });
  await insertRow(client, 'skills', { ...baseRows.skills, id: 'skill-2', name: 'Segundo Ofício' });
  await insertRow(client, 'skill_prereqs', baseRows.skill_prereqs);
  await insertRow(client, 'items', { ...baseRows.items, id: 'questao', answer: '0' });
  for (const [itemId, skill] of [
    ['texto-1', 'skill-1'],
    ['texto-2', 'skill-2'],
  ] as const) {
    await insertRow(client, 'items', {
      ...baseRows.items,
      ...EXPLICACAO,
      id: itemId,
      skill_id: skill,
    });
  }
  // Prova a Autonomia e agenda uma revisão: a memória não fica vazia.
  await answer(9, 'questao', D1, { choices: [0], response: undefined, followupAnswer: undefined });
  await insertRow(client, 'proofs', { ...baseRows.proofs, review_log_id: LOG(9), earned_at: D1 });
});
afterEach(() => {
  vi.restoreAllMocks();
  db.$client.close();
});

const LOG = (n: number) => id('LG', n);
const GRADE = (n: number) => id('GR', n);

async function answer(
  n: number,
  itemId: string,
  at: string,
  extra: Partial<Parameters<typeof recordReview>[1]> = {},
) {
  const result = await recordReview(
    db,
    {
      id: LOG(n),
      itemId,
      mode: 'sessao',
      answerMs: 20_000,
      viewedSolution: false,
      timed: false,
      response: 'Um texto.',
      followupAnswer: 'Outro texto.',
      ...extra,
    },
    at,
  );
  if (result.status !== 'ok') throw new Error(result.message);
}

// Aprova: 8 de 10, com Correção e Justificativa em 2.
const grade = (n: number, log: number, patch: Raw = {}): Raw => ({
  id: GRADE(n),
  review_log_id: LOG(log),
  correcao: 2,
  justificativa: 2,
  coerencia: 2,
  aplicacao: 1,
  limitacoes: 1,
  ...patch,
});
const REPROVA = { limitacoes: 0 };

function parse(...grades: Raw[]) {
  const result = parseImportFile({ ...exampleNotas, grades });
  if (!result.ok) throw new Error(JSON.stringify(result.errors));
  return result.file;
}
const run = (grades: Raw[], now = D3) =>
  runImport(db, parse(...grades), {
    fileName: 'notas.json',
    fileHash: 'hash',
    now,
    newId: () => id('IM', (importNumber += 1)),
  });
async function ok(grades: Raw[], now = D3) {
  const result = await run(grades, now);
  if (!result.ok) throw new Error(JSON.stringify(result.errors));
  if (result.summary.type !== 'notas_explicacao') throw new Error('não é o resumo das notas');
  return result.summary;
}

const dump = async () => ({
  imports: await db.select().from(imports),
  grades: await db.select().from(explanationGrades).orderBy(explanationGrades.id),
  proofs: await db.select().from(proofs).orderBy(proofs.skillId, proofs.kind),
  memory: await db.select().from(memoryStates),
  logs: await db.select().from(reviewLogs).orderBy(reviewLogs.id),
});
const explanationProofs = async () =>
  (await db.select().from(proofs)).filter(({ kind }) => kind === 'explicacao');
const xp = async (now = D4) => totalXp((await getStateSnapshot(db, now, SP)).attempts, now, SP);

describe('gravação', () => {
  test('nota que aprova: grava a nota, a importação e a prova; o resto não muda', async () => {
    await answer(1, 'texto-1', D2);
    const before = await dump();
    const summary = await ok([grade(1, 1, { feedback: 'Bom.' })]);
    expect(summary).toEqual({
      type: 'notas_explicacao',
      importId: id('IM', 1),
      grades: { inserted: 1, skipped: 0 },
      proofs: [{ id: 'skill-1', name: 'Ofício de teste' }],
      warnings: [],
    });
    const after = await dump();
    expect(after.imports).toEqual([
      {
        id: id('IM', 1),
        kind: 'notas_explicacao',
        fileName: 'notas.json',
        fileHash: 'hash',
        ranAt: D3,
        skillsInserted: 0,
        itemsInserted: 0,
        gradesInserted: 1,
        skipped: 0,
        errorsJson: [],
      },
    ]);
    expect(after.grades).toEqual([
      {
        id: GRADE(1),
        reviewLogId: LOG(1),
        skillId: 'skill-1',
        correcao: 2,
        justificativa: 2,
        coerencia: 2,
        aplicacao: 1,
        limitacoes: 1,
        feedback: 'Bom.',
        gradedAt: exampleNotas.generated_at,
        importId: id('IM', 1),
        createdAt: D3,
      },
    ]);
    expect(await explanationProofs()).toEqual([
      { skillId: 'skill-1', kind: 'explicacao', reviewLogId: LOG(1), earnedAt: D3 },
    ]);
    expect(after.proofs).toHaveLength(before.proofs.length + 1);
    expect([after.memory, after.logs]).toEqual([before.memory, before.logs]);
  });

  test.each<[string, Raw]>([
    ['7 de 10', REPROVA],
    ['8 de 10 com Justificativa 1', { justificativa: 1, aplicacao: 2 }],
  ])('nota que reprova (%s): fica gravada, sem prova', async (_name, patch) => {
    await answer(1, 'texto-1', D2);
    expect(await ok([grade(1, 1, patch)])).toMatchObject({ grades: { inserted: 1 }, proofs: [] });
    expect((await dump()).grades).toHaveLength(1);
    expect(await explanationProofs()).toEqual([]);
  });

  test('o mesmo arquivo de novo: tudo pulado, e só a linha de imports entra', async () => {
    await answer(1, 'texto-1', D2);
    await ok([grade(1, 1)]);
    const before = await dump();
    expect(await ok([grade(1, 1)], D4)).toMatchObject({
      grades: { inserted: 0, skipped: 1 },
      proofs: [],
    });
    const { imports: rows, ...after } = await dump();
    expect({ ...after, imports: rows.slice(0, 1) }).toEqual(before);
    expect(rows[1]).toMatchObject({ gradesInserted: 0, skipped: 1 });
  });

  test('arquivo com uma nota já importada e uma nova: só a nova entra', async () => {
    await answer(1, 'texto-1', D2);
    await answer(2, 'texto-2', D2);
    await ok([grade(1, 1)]);
    expect(await ok([grade(1, 1), grade(2, 2)], D4)).toMatchObject({
      grades: { inserted: 1, skipped: 1 },
      proofs: [{ id: 'skill-2' }],
    });
  });

  test('prova já conquistada não muda com outra nota que aprova', async () => {
    await answer(1, 'texto-1', D1);
    await answer(2, 'texto-1', D2);
    await ok([grade(2, 2)]);
    const before = await explanationProofs();
    expect((await ok([grade(1, 1)], D4)).proofs).toEqual([]);
    expect(await explanationProofs()).toEqual(before);
  });

  test('nota antiga que já aprovava, sem prova gravada, fica para o memory:rebuild', async () => {
    await answer(1, 'texto-1', D1);
    await answer(2, 'texto-1', D2);
    await ok([grade(1, 1)]);
    await db.$client.execute(`DELETE FROM proofs WHERE kind = 'explicacao'`);
    // Com a nota pulada e com uma nota nova: nenhuma das duas grava a que faltava.
    expect((await ok([grade(1, 1)], D4)).proofs).toEqual([]);
    expect((await ok([grade(2, 2)], D4)).proofs).toEqual([]);
    expect(await rebuildMemory(db, { saveProofs: false })).toMatchObject({
      missingProofs: [{ kind: 'explicacao', earnedAt: D3 }],
    });
  });

  test('outra prova que faltava não entra pela importação', async () => {
    await db.$client.execute(`DELETE FROM proofs WHERE kind = 'autonomia'`);
    await answer(1, 'texto-1', D2);
    await ok([grade(1, 1)]);
    expect((await dump()).proofs.map(({ kind }) => kind)).toEqual(['conceitual', 'explicacao']);
  });

  test('Explicação marcada como "não se aplica": grava a nota, sem prova', async () => {
    await answer(1, 'texto-1', D2);
    await db.$client.execute(
      `UPDATE skills SET not_applicable_json = '["explicacao"]' WHERE id = 'skill-1'`,
    );
    expect(await ok([grade(1, 1)])).toMatchObject({ grades: { inserted: 1 }, proofs: [] });
    expect(await explanationProofs()).toEqual([]);
  });
});

describe('o que o Gregor vê depois', () => {
  test('o memory:rebuild não acha prova nova nem muda a memória', async () => {
    await db.$client.execute(`DELETE FROM proofs WHERE kind = 'conceitual'`);
    await answer(1, 'texto-1', D1);
    await answer(2, 'texto-1', D2);
    await answer(3, 'texto-2', D2);
    await ok([grade(2, 2), grade(1, 1), grade(3, 3, REPROVA)]);
    const { memory } = await dump();
    expect(memory).toHaveLength(1);
    expect(await rebuildMemory(db, { saveProofs: false })).toMatchObject({ missingProofs: [] });
    expect((await dump()).memory).toEqual(memory);
  });

  test('o XP sobe 40, também com duas notas aprovadas no mesmo Ofício', async () => {
    await answer(1, 'texto-1', D1);
    await answer(2, 'texto-1', D2);
    const before = await xp();
    expect((await ok([grade(1, 1), grade(2, 2)])).proofs).toHaveLength(1);
    expect(await xp()).toBe(before + 40);
  });

  test('o Ofício que dependia deste desbloqueia', async () => {
    // Sem a Autonomia, falta uma dimensão para abrir o seguinte.
    await db.$client.execute(`DELETE FROM proofs WHERE kind = 'autonomia'`);
    await answer(1, 'texto-1', D2);
    const unlocked = async () => {
      const { skills: all } = await getStateSnapshot(db, D4, SP);
      return all.filter((skill) => isUnlocked(skill, all)).map((skill) => skill.id);
    };
    expect(await unlocked()).toEqual(['skill-1']);
    await ok([grade(1, 1)]);
    expect(await unlocked()).toEqual(['skill-1', 'skill-2']);
  });
});

describe('recusas: nada é gravado', () => {
  beforeEach(async () => {
    await answer(1, 'texto-1', D1);
    await answer(2, 'texto-1', D2);
    await answer(3, 'texto-2', D2, {
      viewedSolution: true,
      response: undefined,
      followupAnswer: undefined,
    });
    await ok([grade(1, 1, REPROVA)]);
  });

  test.each<[string, Raw, string, string]>([
    ['tentativa que não existe', grade(5, 99), 'review_log_id', 'não existe no banco'],
    ['item que não é Explicação', grade(5, 9), 'review_log_id', 'não é de um item de Explicação'],
    ['solução vista', grade(5, 3), 'review_log_id', 'solução vista'],
    ['tentativa já avaliada com outro ID', grade(5, 1), 'review_log_id', 'já tem nota'],
    ['ID já usado em outra tentativa', grade(1, 2, REPROVA), 'id', 'já foi importado'],
    ...['correcao', 'justificativa', 'coerencia', 'aplicacao', 'limitacoes'].map(
      (key): [string, Raw, string, string] => [
        `ID já importado com outra ${key}`,
        // A nota gravada é 2, 2, 2, 1, 0.
        grade(1, 1, { ...REPROVA, [key]: key === 'aplicacao' ? 0 : 1 }),
        'id',
        'já foi importado',
      ],
    ),
  ])('%s', async (_name, bad, field, message) => {
    const before = await dump();
    // A primeira nota do arquivo vale: a recusa é do arquivo inteiro.
    const good = bad['review_log_id'] === LOG(2) ? [] : [grade(2, 2)];
    const errors = [
      { path: `grades[${good.length}].${field}`, message: expect.stringContaining(message) },
    ];
    expect(await run([...good, bad])).toEqual({ ok: false, errors, warnings: [] });
    // O `import:validate` diz o mesmo.
    expect(await validateImportFile(db, parse(...good, bad))).toEqual({ errors, warnings: [] });
    expect(await dump()).toEqual(before);
  });

  test('review_log_id repetido no arquivo', async () => {
    const before = await dump();
    const result = await run([grade(2, 2), grade(3, 2)]);
    expect(result).toMatchObject({ ok: false, errors: [{ path: 'grades[1].review_log_id' }] });
    expect(await dump()).toEqual(before);
  });
});

describe('mudança entre a leitura e a gravação', () => {
  beforeEach(async () => {
    await answer(1, 'texto-1', D1);
    await answer(2, 'texto-2', D2);
  });

  // Os lotes da importação: 1 a conferência, 2 a leitura do Ofício, 3 a gravação.
  function beforeBatch(target: number, action: () => Promise<unknown>) {
    const batch = db.batch.bind(db) as (...args: unknown[]) => Promise<never>;
    let calls = 0;
    vi.spyOn(db, 'batch').mockImplementation((async (...args: unknown[]) => {
      calls += 1;
      if (calls === target) await action();
      return batch(...args);
    }) as never);
  }
  const otherGrade = async () => {
    await insertRow(db.$client, 'imports', baseRows.imports);
    await insertRow(db.$client, 'explanation_grades', {
      ...baseRows.explanation_grades,
      review_log_id: LOG(2),
      skill_id: 'skill-2',
    });
  };
  const touchSkill = (skill: string) =>
    db.$client.execute(`UPDATE skills SET updated_at = '${D4}' WHERE id = '${skill}'`);

  test.each<[string, number, () => Promise<unknown>]>([
    ['outra nota, antes da gravação', 3, () => otherGrade()],
    ['outra nota, logo depois da conferência', 2, () => otherGrade()],
    ['Ofício avaliado reimportado', 3, () => touchSkill('skill-1')],
  ])('%s: conflito, e nada deste arquivo entra', async (_name, target, action) => {
    beforeBatch(target, action);
    expect(await run([grade(1, 1)])).toEqual({
      ok: false,
      conflict: true,
      errors: [{ path: 'grades', message: expect.stringContaining('tente de novo') }],
      warnings: [],
    });
    const { imports: rows, grades } = await dump();
    expect(rows.map((row) => row.id)).not.toContain(id('IM', 1));
    expect(grades.map((row) => row.id)).not.toContain(GRADE(1));
    expect(await explanationProofs()).toEqual([]);
    // Tentar de novo resolve.
    expect((await ok([grade(1, 1)])).proofs).toHaveLength(1);
  });

  test.each<[string, () => Promise<unknown>]>([
    [
      'resposta nova',
      () =>
        insertRow(db.$client, 'review_logs', {
          ...baseRows.review_logs,
          item_id: 'questao',
        }),
    ],
    ['outro Ofício reimportado', () => touchSkill('skill-2')],
  ])('%s não é conflito', async (_name, action) => {
    beforeBatch(3, action);
    expect((await ok([grade(1, 1)])).proofs).toHaveLength(1);
  });

  test('defeito no meio da gravação: desfaz tudo e o erro sobe', async () => {
    const before = await dump();
    await db.$client.execute(
      `CREATE TRIGGER falha BEFORE INSERT ON proofs BEGIN SELECT RAISE(ABORT, 'parou'); END`,
    );
    await expect(run([grade(1, 1)])).rejects.toThrow();
    expect(await dump()).toEqual(before);
  });
});

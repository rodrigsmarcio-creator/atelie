import { mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, test } from 'vitest';
import { createDb } from './client';
import { runExportCli } from './export-grades';
import type { ImportsCliIo } from './imports-cli';
import { parseImportFile } from './import';
import { setSetting } from './queries/settings';
import { baseRows, insertRow, openMigratedDrizzle, type Row } from './test-db';

// 23h30 em São Paulo do dia 14; em UTC já é dia 15.
const NOW = '2026-12-15T02:30:00.000Z';
const RUBRIC = {
  correcao: 'a',
  justificativa: 'b',
  coerencia: 'c',
  aplicacao: 'd',
  limitacoes: 'e',
};

let db: Awaited<ReturnType<typeof openMigratedDrizzle>>;
let dir: string;
beforeEach(async () => {
  db = await openMigratedDrizzle();
  dir = await mkdtemp(join(tmpdir(), 'atelie-export-'));
  await insertRow(db.$client, 'programs', baseRows.programs);
  await insertRow(db.$client, 'subjects', baseRows.subjects);
  await insertRow(db.$client, 'skills', baseRows.skills);
  await insertRow(db.$client, 'items', baseRows.items);
  await insertRow(db.$client, 'items', {
    ...baseRows.items,
    id: 'texto',
    kind: 'aberta',
    options_json: null,
    answer: 'Referência.',
    dimension: 'explicacao',
    followup: 'E se mudar?',
    rubric_json: JSON.stringify(RUBRIC),
  });
});
afterEach(async () => {
  db.$client.close();
  await rm(dir, { recursive: true, force: true });
});

const addLog = (id: string, at: string, row: Row = {}) =>
  insertRow(db.$client, 'review_logs', {
    ...baseRows.review_logs,
    id,
    item_id: 'texto',
    correct: 0,
    response: `Texto ${id}`,
    followup_answer: `Complemento ${id}`,
    reviewed_at: at,
    ...row,
  });

async function run(args: string[] = [], overrides: Partial<ImportsCliIo> = {}) {
  const out: string[] = [];
  const err: string[] = [];
  const code = await runExportCli(args, {
    env: {},
    now: () => NOW,
    out: (line) => out.push(line),
    err: (line) => err.push(line),
    openDb: async () => ({ db, close: () => undefined }),
    dir,
    ...overrides,
  });
  return { code, out: out.join('\n'), err: err.join('\n') };
}
const read = async (name: string) =>
  JSON.parse(await readFile(join(dir, name), 'utf8')) as { pending: { review_log_id: string }[] };

test('leva só as Explicações sem nota e sem solução vista, por data e ID', async () => {
  await addLog('b', '2026-12-02T12:00:00.000Z');
  await addLog('a', '2026-12-02T12:00:00.000Z');
  await addLog('z', '2026-12-01T12:00:00.000Z');
  await addLog('vista', '2026-12-01T12:00:00.000Z', { viewed_solution: 1 });
  await addLog('questao', '2026-12-01T12:00:00.000Z', { item_id: 'item-1' });
  await addLog('avaliada', '2026-12-01T12:00:00.000Z');
  await insertRow(db.$client, 'imports', baseRows.imports);
  await insertRow(db.$client, 'explanation_grades', {
    ...baseRows.explanation_grades,
    review_log_id: 'avaliada',
  });

  const { code, out } = await run();
  expect(code).toBe(0);
  expect(out).toContain('aguardando avaliação: 3.');
  // O dia do arquivo é o do fuso do usuário, e não o de UTC.
  expect(await readdir(dir)).toEqual(['explicacoes-pendentes-2026-12-14.json']);
  const file = await read('explicacoes-pendentes-2026-12-14.json');
  expect(file.pending.map((entry) => entry.review_log_id)).toEqual(['z', 'a', 'b']);
  expect(file).toMatchObject({ version: 1, type: 'explicacoes_pendentes', exported_at: NOW });
  expect(file.pending[0]).toEqual({
    review_log_id: 'z',
    reviewed_at: '2026-12-01T12:00:00.000Z',
    skill_id: 'skill-1',
    skill_name: 'Ofício de teste',
    item_id: 'texto',
    prompt: 'Enunciado de teste',
    answer: 'Referência.',
    rubric: RUBRIC,
    followup: 'E se mudar?',
    response: 'Texto z',
    followup_answer: 'Complemento z',
  });
  // O arquivo de pendentes não se importa.
  expect(parseImportFile(file).ok).toBe(false);
});

test('no mesmo dia, reescreve o arquivo; o dia segue o fuso de settings', async () => {
  await addLog('a', '2026-12-01T12:00:00.000Z');
  await run();
  await addLog('b', '2026-12-02T12:00:00.000Z');
  await run();
  expect((await read('explicacoes-pendentes-2026-12-14.json')).pending).toHaveLength(2);
  await setSetting(db, 'fuso_horario', 'UTC');
  await run();
  expect(await readdir(dir)).toContain('explicacoes-pendentes-2026-12-15.json');
});

test('sem pendentes: avisa e não cria arquivo', async () => {
  const { code, out } = await run();
  expect(code).toBe(0);
  expect(out).toContain('Nenhuma Explicação aguardando avaliação');
  expect(await readdir(dir)).toEqual([]);
});

test('uso errado, falta de DATABASE_URL e banco sem tabelas', async () => {
  expect(await run(['x'])).toMatchObject({ code: 2, err: expect.stringContaining('Uso:') });
  const semBanco = await runExportCli([], {
    env: {},
    now: () => NOW,
    out: () => undefined,
    err: (line) => expect(line).toContain('DATABASE_URL'),
    dir,
  });
  expect(semBanco).toBe(1);
  const empty = await createDb(':memory:');
  expect(
    await run([], { openDb: async () => ({ db: empty, close: () => empty.$client.close() }) }),
  ).toMatchObject({ code: 1, err: expect.stringContaining('pnpm db:migrate') });
});

test('sem pendentes, avisa que o arquivo de mais cedo no dia está vencido', async () => {
  await writeFile(join(dir, 'explicacoes-pendentes-2026-12-14.json'), '{}');
  const { out } = await run();
  expect(out).toContain('está vencido');
});

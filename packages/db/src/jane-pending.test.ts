import { mkdtemp, readdir, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, test } from 'vitest';
import { runExportCli, type ExportCliIo } from './export-grades';
import { parseImportFile } from './import';
import { runJanePendingCli } from './jane-pending';
import { seedDatabase } from './seed';
import { baseRows, insertRow, openMigratedDrizzle } from './test-db';

// 23h30 em São Paulo do dia 15; em UTC já é dia 16.
const NOW = '2026-12-16T02:30:00.000Z';
const DIA = '2026-12-15';
// No seed, Compreensão conceitual e Autonomia provadas; nenhum item de Fluência, de problemas
// nem de Explicação. Sem a Explicação a provar, o que falta fica parado: o Ofício aguarda.
const CAL2 = 'SEEDCAL0200000000000000000';

let db: Awaited<ReturnType<typeof openMigratedDrizzle>>;
let dir: string;
beforeEach(async () => {
  db = await openMigratedDrizzle();
  await seedDatabase(db, '2026-12-15T15:00:00.000Z');
  dir = await mkdtemp(join(tmpdir(), 'atelie-jane-'));
});
afterEach(async () => {
  db.$client.close();
  await rm(dir, { recursive: true, force: true });
});

async function run(
  cli: typeof runJanePendingCli = runJanePendingCli,
  args: string[] = [],
  overrides: Partial<ExportCliIo> = {},
) {
  const out: string[] = [];
  const err: string[] = [];
  const code = await cli(args, {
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
const aguardando = (skillId: string, naoSeAplica: string[]) =>
  db.$client.execute({
    sql: 'UPDATE skills SET not_applicable_json = ? WHERE id = ?',
    args: [JSON.stringify(naoSeAplica), skillId],
  });
const explicacaoSemNota = () =>
  insertRow(db.$client, 'review_logs', {
    id: '01KJANE0000000000000000001',
    item_id: 'SEEDCAL0100000000000000I22',
    skill_id: 'SEEDCAL0100000000000000000',
    reviewed_at: '2026-12-14T15:00:00.000Z',
    mode: 'sessao',
    correct: 0,
    answer_ms: 60_000,
    response: 'Texto de teste.',
    created_at: '2026-12-14T15:00:00.000Z',
  });
const read = async (name: string) => JSON.parse(await readFile(join(dir, name), 'utf8')) as unknown;

test('sem pendência: avisa e não cria arquivo', async () => {
  const { code, out } = await run();
  expect(code).toBe(0);
  expect(out).toContain('Nada a pedir à Jane agora.');
  expect(out).toContain('Nenhum Ofício aguardando conteúdo. Nenhum arquivo foi criado.');
  expect(await readdir(dir)).toEqual([]);
});

test('com Ofício parado: mostra os avisos e grava o que a Jane precisa', async () => {
  await aguardando(CAL2, ['explicacao']);
  await explicacaoSemNota();
  const { code, out } = await run();
  expect(code).toBe(0);
  expect(out).toContain('O que pedir à Jane:\n- 1 Explicação esperando avaliação\n- Cálculo I');
  expect(out).toContain('Ofícios aguardando conteúdo: 1.');
  // O dia do arquivo é o do fuso do usuário; as Explicações saem como no `grades:export`.
  expect((await readdir(dir)).sort()).toEqual([
    `explicacoes-pendentes-${DIA}.json`,
    `pendencias-jane-${DIA}.json`,
  ]);
  const file = await read(`pendencias-jane-${DIA}.json`);
  expect(file).toMatchObject({ version: 1, type: 'conteudo_pendente', exported_at: NOW });
  const { subjects } = file as {
    subjects: { subject: Record<string, unknown>; skills: Record<string, unknown>[] }[];
  };
  expect(subjects).toHaveLength(1);
  // Os campos que o arquivo de conteúdo repete; o vazio não vem como null.
  expect(subjects[0]?.subject).toMatchObject({
    id: 'SEEDCAL0000000000000000000',
    name: 'Cálculo I',
  });
  expect(Object.values(subjects[0]?.subject ?? {})).not.toContain(null);
  expect(subjects[0]?.skills).toEqual([
    {
      skill_id: CAL2,
      skill_name: 'Regra do produto e do quociente',
      items: 10,
      max_items: 60,
      missing: [
        {
          dimension: 'fluencia',
          reason: expect.stringContaining('faltam 6 exercícios diferentes'),
          existing: [],
        },
        {
          dimension: 'problemas',
          reason: expect.stringContaining('faltam problemas inéditos: 2 rotineiros'),
          existing: [],
        },
      ],
    },
  ]);
  // O `import:validate` recusa e diz que é só leitura.
  const parsed = parseImportFile(file);
  expect(parsed.ok).toBe(false);
  expect(!parsed.ok && parsed.errors[0]?.message).toContain('só leitura para a Jane');
});

test('leva os enunciados que o Ofício já tem naquela dimensão, sem os arquivados', async () => {
  await aguardando(CAL2, ['explicacao', 'fluencia']);
  const problema = {
    ...baseRows.items,
    skill_id: CAL2,
    prompt: 'Problema de teste',
    dimension: 'problemas',
    category: 'rotineira',
  };
  await insertRow(db.$client, 'items', { ...problema, id: '01KJANEPROB000000000000001' });
  await insertRow(db.$client, 'items', {
    ...problema,
    id: '01KJANEPROB000000000000002',
    archived_at: NOW,
  });
  await run();
  const { subjects } = (await read(`pendencias-jane-${DIA}.json`)) as {
    subjects: { skills: { items: number; missing: { existing: unknown[] }[] }[] }[];
  };
  const [skill] = subjects[0]?.skills ?? [];
  expect(skill?.items).toBe(11);
  expect(skill?.missing[0]?.existing).toEqual([
    { id: '01KJANEPROB000000000000001', prompt: 'Problema de teste', category: 'rotineira' },
  ]);
});

test('no mesmo dia reescreve; sem pendência, avisa que o de antes está vencido', async () => {
  await aguardando(CAL2, ['explicacao']);
  await run();
  await aguardando(CAL2, ['explicacao', 'fluencia']);
  await run();
  const { subjects } = (await read(`pendencias-jane-${DIA}.json`)) as {
    subjects: { skills: { missing: unknown[] }[] }[];
  };
  expect(subjects[0]?.skills[0]?.missing).toHaveLength(1);
  await aguardando(CAL2, []);
  const { out } = await run();
  expect(out).toContain('está vencido');
});

test('o grades:export continua igual: só as Explicações', async () => {
  await aguardando(CAL2, ['explicacao']);
  await explicacaoSemNota();
  const { out } = await run(runExportCli);
  expect(out).toBe(
    `Explicações aguardando avaliação: 1. Arquivo: ${join(dir, `explicacoes-pendentes-${DIA}.json`)}`,
  );
  expect(await readdir(dir)).toEqual([`explicacoes-pendentes-${DIA}.json`]);
});

test('uso errado e falta de DATABASE_URL', async () => {
  expect(await run(runJanePendingCli, ['x'])).toMatchObject({
    code: 2,
    err: expect.stringContaining('Uso: pnpm jane:pending'),
  });
  const err: string[] = [];
  const semBanco = await runJanePendingCli([], {
    env: {},
    now: () => NOW,
    out: () => undefined,
    err: (line) => err.push(line),
    dir,
  });
  expect(semBanco).toBe(1);
  expect(err.join('\n')).toContain('Defina DATABASE_URL');
});

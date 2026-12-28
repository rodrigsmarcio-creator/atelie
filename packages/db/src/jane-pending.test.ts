import { mkdtemp, readdir, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, test } from 'vitest';
import { runExportCli } from './export-grades';
import type { ImportsCliIo } from './imports-cli';
import { parseImportFile } from './import';
import { subjectSchema } from './import/schema';
import { runJanePendingCli } from './jane-pending';
import { seedDatabase } from './seed';
import { baseRows, insertRow, openMigratedDrizzle } from './test-db';

// 23h30 em São Paulo do dia 15; em UTC já é dia 16.
const NOW = '2026-12-16T02:30:00.000Z';
const DIA = '2026-12-15';
// No seed, CAL2 tem Compreensão conceitual e Autonomia provadas e nenhum item de Fluência, de
// problemas nem de Explicação: fica no bloco 2, mas pede conteúdo (D-136). Sem a Explicação a
// provar, o que falta fica todo parado: aguarda. Cálculo I tem 3 Ofícios a pedir; Redes, 2.
const CAL2 = 'SEEDCAL0200000000000000000';
const CAL = 'SEEDCAL0000000000000000000';
const RED = 'SEEDRED0000000000000000000';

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
  overrides: Partial<ImportsCliIo> = {},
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

const arquivarMaterias = () =>
  db.$client.execute({ sql: 'UPDATE subjects SET archived_at = ?', args: [NOW] });
type Pendencias = {
  version: number;
  files: { subject: Record<string, unknown>; skills: Record<string, unknown>[] }[];
};

test('sem pendência: avisa e não cria arquivo', async () => {
  await arquivarMaterias();
  const { code, out } = await run();
  expect(code).toBe(0);
  expect(out).toContain('Nada a pedir à Jane agora.');
  expect(out).toContain('Nenhum Ofício precisa de conteúdo. Nenhum arquivo foi criado.');
  expect(await readdir(dir)).toEqual([]);
});

test('mostra os avisos e o texto do Duet, e grava um grupo por arquivo de conteúdo', async () => {
  await aguardando(CAL2, ['explicacao']);
  await explicacaoSemNota();
  const { code, out } = await run();
  expect(code).toBe(0);
  expect(out).toContain(
    'O que pedir à Jane:\n- 1 Explicação esperando avaliação\n- Cálculo I · Regra do produto e do quociente (aguardando): ',
  );
  expect(out).toContain(
    'Para colar no Duet:\nJane, no Ateliê:\n- avalie a Explicação esperando nota;',
  );
  expect(out).toContain(
    'Ofícios que precisam de conteúdo: 5 (1 aguardando), em 2 arquivos de conteúdo.',
  );
  // O dia do arquivo é o do fuso do usuário; as Explicações saem como no `grades:export`.
  expect((await readdir(dir)).sort()).toEqual([
    `explicacoes-pendentes-${DIA}.json`,
    `pendencias-jane-${DIA}.json`,
  ]);
  const file = await read(`pendencias-jane-${DIA}.json`);
  expect(file).toMatchObject({ version: 2, type: 'conteudo_pendente', exported_at: NOW });
  const { files } = file as Pendencias;
  // Até 3 Ofícios da mesma matéria por arquivo (D-131), na ordem dos avisos.
  expect(files.map(({ subject, skills }) => [subject['id'], skills.length])).toEqual([
    [CAL, 3],
    [RED, 2],
  ]);
  // Os campos que o arquivo de conteúdo repete; o vazio não vem como null.
  expect(files[0]?.subject).toMatchObject({ id: CAL, name: 'Cálculo I' });
  expect(Object.values(files[0]?.subject ?? {})).not.toContain(null);
  // O `subject` passa no arquivo de conteúdo: a Jane o copia como está.
  for (const { subject } of files) expect(subjectSchema.parse(subject)).toEqual(subject);
  expect(files[0]?.skills[0]).toEqual({
    skill_id: CAL2,
    skill_name: 'Regra do produto e do quociente',
    waiting: true,
    items: 10,
    max_items: 60,
    missing: [
      {
        dimension: 'fluencia',
        cause: 'sem_exercicios',
        lacking: 6,
        reason: 'faltam 6 exercícios diferentes de Fluência procedimental',
        existing: [],
      },
      {
        dimension: 'problemas',
        cause: 'sem_problemas',
        reason: expect.stringContaining('faltam problemas inéditos: 2 rotineiros') as string,
        existing: [],
      },
    ],
  });
  // O que fica no bloco 2 também vai, com a dimensão sem nenhum item (`sem_itens`).
  expect(files[0]?.skills[1]).toMatchObject({
    waiting: false,
    missing: expect.arrayContaining([
      expect.objectContaining({ dimension: 'explicacao', cause: 'sem_itens' }),
    ]) as unknown,
  });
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
  const { files } = (await read(`pendencias-jane-${DIA}.json`)) as {
    files: { skills: { skill_id: string; items: number; missing: { existing: unknown[] }[] }[] }[];
  };
  const [skill] = files[0]?.skills ?? [];
  expect(skill?.skill_id).toBe(CAL2);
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
  const { files } = (await read(`pendencias-jane-${DIA}.json`)) as {
    files: { skills: { missing: unknown[] }[] }[];
  };
  expect(files[0]?.skills[0]?.missing).toHaveLength(1);
  await arquivarMaterias();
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

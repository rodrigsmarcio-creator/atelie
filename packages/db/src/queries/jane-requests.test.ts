import { afterEach, beforeEach, expect, test } from 'vitest';
import { seedDatabase } from '../seed';
import { insertRow, openMigratedDrizzle } from '../test-db';
import { getJaneRequests } from './jane-requests';

const NOW = '2026-12-15T15:00:00.000Z';
// No seed, os dois têm Compreensão conceitual e Autonomia provadas e nenhum item de Fluência,
// de problemas nem de Explicação.
const CAL2 = 'SEEDCAL0200000000000000000';
const CAL3 = 'SEEDCAL0300000000000000000';
const EXPLICACAO = 'SEEDCAL0100000000000000I22';

let db: Awaited<ReturnType<typeof openMigratedDrizzle>>;
beforeEach(async () => {
  db = await openMigratedDrizzle();
  await seedDatabase(db, NOW);
});
afterEach(() => {
  db.$client.close();
});

// Sem Explicação a provar, o que falta para (Fluência e problemas) para de vez: o Ofício aguarda.
const semExplicacao = (skillId: string, outras: string[] = []) =>
  db.$client.execute({
    sql: 'UPDATE skills SET not_applicable_json = ? WHERE id = ?',
    args: [JSON.stringify(['explicacao', ...outras]), skillId],
  });
const explicacaoSemNota = (id: string, at: string) =>
  insertRow(db.$client, 'review_logs', {
    id,
    item_id: EXPLICACAO,
    skill_id: 'SEEDCAL0100000000000000000',
    reviewed_at: at,
    mode: 'sessao',
    correct: 0, // a Explicação grava 0; quem decide é a nota (D-100)
    answer_ms: 60_000,
    response: 'Texto de teste.',
    created_at: at,
  });

test('Explicações primeiro, depois um aviso por Ofício e por causa, na ordem do Gregor', async () => {
  await semExplicacao(CAL2);
  await semExplicacao(CAL3);
  await explicacaoSemNota('SEEDLOGJANE000000000000001', '2026-12-14T15:00:00.000Z');
  await explicacaoSemNota('SEEDLOGJANE000000000000002', '2026-12-14T16:00:00.000Z');

  const requests = await getJaneRequests(db, NOW);
  expect(requests.map(({ kind, skillId }) => [kind, skillId])).toEqual([
    ['explicacoes', null],
    ['fluencia', CAL2],
    ['problemas', CAL2],
    ['fluencia', CAL3],
    ['problemas', CAL3],
  ]);
  expect(requests[0]).toEqual({
    kind: 'explicacoes',
    skillId: null,
    skillName: null,
    subjectName: null,
    count: 2,
    text: '2 Explicações esperando avaliação',
    prompt: expect.stringContaining('avalie no Ateliê as 2 Explicações esperando nota'),
  });
  expect(requests[1]).toEqual({
    kind: 'fluencia',
    skillId: CAL2,
    skillName: 'Regra do produto e do quociente',
    subjectName: 'Cálculo I',
    count: null,
    text: 'Cálculo I · Regra do produto e do quociente: faltam 6 exercícios diferentes de Fluência procedimental',
    prompt:
      'Jane, gere exercícios de Fluência procedimental para o Ofício "Regra do produto e do quociente", da matéria "Cálculo I", no Ateliê. Rode `pnpm jane:pending` na pasta do Ateliê no PC, gere o arquivo pela skill atelie-conteudo, confira com `pnpm import:validate` e importe com `pnpm import:run`.',
  });
  expect(requests[2]?.text).toBe(
    'Cálculo I · Regra do produto e do quociente: faltam problemas inéditos: 2 rotineiros, 2 não rotineiros, 1 de transferência',
  );
  expect(requests[2]?.prompt).toContain('gere problemas novos para o Ofício');
  // Nomes, não IDs: o comando dá os IDs na hora.
  expect(requests.some(({ prompt }) => prompt.includes('SEED'))).toBe(false);
});

test('uma Explicação no singular; nada aguardando, nada a pedir', async () => {
  expect(await getJaneRequests(db, NOW)).toEqual([]);
  await explicacaoSemNota('SEEDLOGJANE000000000000001', '2026-12-14T15:00:00.000Z');
  const [only] = await getJaneRequests(db, NOW);
  expect(only?.text).toBe('1 Explicação esperando avaliação');
  expect(only?.prompt).toContain('avalie no Ateliê a Explicação esperando nota');
});

test('só lê: não grava plano', async () => {
  await semExplicacao(CAL2);
  const antes = await db.$client.execute('SELECT count(*) AS n FROM plans');
  expect(await getJaneRequests(db, NOW)).toHaveLength(2);
  expect((await db.$client.execute('SELECT count(*) AS n FROM plans')).rows).toEqual(antes.rows);
});

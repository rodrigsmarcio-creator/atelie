import { afterEach, beforeEach, expect, test } from 'vitest';
import { seedDatabase } from '../seed';
import { insertRow, openMigratedDrizzle } from '../test-db';
import { getJaneRequests, groupBySubject } from './jane-requests';

const NOW = '2026-12-15T15:00:00.000Z';
// No seed, CAL2 e CAL3 têm Compreensão conceitual e Autonomia provadas e nenhum item de Fluência,
// de problemas nem de Explicação; CAL4, RED1 e RED2 também não têm item de Compreensão
// conceitual. Todos ficam no bloco 2 (a dimensão sem item não para, D-119), mas avisam (D-136).
const CAL2 = 'SEEDCAL0200000000000000000';
const CAL3 = 'SEEDCAL0300000000000000000';
const CAL4 = 'SEEDCAL0400000000000000000';
const RED1 = 'SEEDRED0100000000000000000';
const RED2 = 'SEEDRED0200000000000000000';
const EXPLICACAO = 'SEEDCAL0100000000000000I22';
const STEPS =
  'Rode `pnpm jane:pending` na pasta do Ateliê no PC, gere o arquivo pela skill atelie-conteudo, confira com `pnpm import:validate` e importe com `pnpm import:run`.';

let db: Awaited<ReturnType<typeof openMigratedDrizzle>>;
beforeEach(async () => {
  db = await openMigratedDrizzle();
  await seedDatabase(db, NOW);
});
afterEach(() => {
  db.$client.close();
});

// Sem Explicação a provar, o que falta (Fluência e problemas) para de vez: o Ofício aguarda.
const semExplicacao = (skillId: string) =>
  db.$client.execute({
    sql: 'UPDATE skills SET not_applicable_json = ? WHERE id = ?',
    args: [JSON.stringify(['explicacao']), skillId],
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
// Sem matéria ativa, nenhum Ofício pede conteúdo.
const arquivarMaterias = () =>
  db.$client.execute({ sql: 'UPDATE subjects SET archived_at = ?', args: [NOW] });

test('um aviso por Ofício, no bloco 2 também, com as necessidades do Gregor', async () => {
  const { requests, prompt } = await getJaneRequests(db, NOW);
  expect(requests.map((r) => [r.kind, r.kind === 'conteudo' && r.skillId])).toEqual([
    ['conteudo', CAL2],
    ['conteudo', CAL3],
    ['conteudo', CAL4],
    ['conteudo', RED1],
    ['conteudo', RED2],
  ]);
  expect(requests[0]).toEqual({
    kind: 'conteudo',
    skillId: CAL2,
    skillName: 'Regra do produto e do quociente',
    subjectId: 'SEEDCAL0000000000000000000',
    subjectName: 'Cálculo I',
    waiting: false,
    needs: [
      {
        dimension: 'fluencia',
        cause: 'sem_exercicios',
        lacking: 6,
        reason: 'faltam 6 exercícios diferentes de Fluência procedimental',
      },
      {
        dimension: 'problemas',
        cause: 'sem_problemas',
        lacking: null,
        reason: 'faltam problemas inéditos: 2 rotineiros, 2 não rotineiros, 1 de transferência',
      },
      {
        dimension: 'explicacao',
        cause: 'sem_itens',
        lacking: null,
        reason: 'sem exercícios de Explicação',
      },
    ],
    text: 'Cálculo I · Regra do produto e do quociente: faltam 6 exercícios diferentes de Fluência procedimental; faltam problemas inéditos: 2 rotineiros, 2 não rotineiros, 1 de transferência; sem exercícios de Explicação',
    prompt: `Jane, gere exercícios de Fluência procedimental, problemas novos e exercícios de Explicação para o Ofício "Regra do produto e do quociente", da matéria "Cálculo I", no Ateliê. ${STEPS}`,
  });
  expect(requests[2]?.prompt).toContain('gere exercícios de Compreensão conceitual, ');
  // Um texto só, um pedido por grupo de até 3 Ofícios da mesma matéria (D-131), passos uma vez.
  const lines = prompt?.split('\n') ?? [];
  expect(lines).toHaveLength(4);
  expect(lines[0]).toBe('Jane, no Ateliê:');
  expect(lines[1]).toMatch(
    /^- num arquivo da matéria "Cálculo I", gere para "Regra do produto e do quociente", .+; para "Regra da cadeia", .+; para "Máximos e mínimos", exercícios de Compreensão conceitual, .+;$/,
  );
  expect(lines[2]).toMatch(
    /^- num arquivo da matéria "Redes", gere para "Endereço IPv4 e máscara", .+; para "Modelo em camadas TCP\/IP", .+;$/,
  );
  expect(lines[3]).toBe(
    'Rode `pnpm jane:pending` na pasta do Ateliê no PC, gere cada arquivo pela skill atelie-conteudo, confira com `pnpm import:validate` e importe com `pnpm import:run`.',
  );
  // Nomes, não IDs: o comando dá os IDs na hora.
  expect([prompt, ...requests.map((r) => r.prompt)].join().includes('SEED')).toBe(false);
});

test('Explicações primeiro, depois os aguardando, depois os do bloco 2', async () => {
  await semExplicacao(CAL3);
  await explicacaoSemNota('SEEDLOGJANE000000000000001', '2026-12-14T15:00:00.000Z');
  await explicacaoSemNota('SEEDLOGJANE000000000000002', '2026-12-14T16:00:00.000Z');

  const { requests, prompt } = await getJaneRequests(db, NOW);
  expect(requests.map((r) => (r.kind === 'conteudo' ? [r.skillId, r.waiting] : r.kind))).toEqual([
    'explicacoes',
    [CAL3, true],
    [CAL2, false],
    [CAL4, false],
    [RED1, false],
    [RED2, false],
  ]);
  expect(requests[0]).toEqual({
    kind: 'explicacoes',
    count: 2,
    text: '2 Explicações esperando avaliação',
    prompt: expect.stringContaining('avalie no Ateliê as 2 Explicações esperando nota') as string,
  });
  expect(requests[1]?.text).toBe(
    'Cálculo I · Regra da cadeia (aguardando): faltam 6 exercícios diferentes de Fluência procedimental; faltam problemas inéditos: 2 rotineiros, 2 não rotineiros, 1 de transferência',
  );
  const lines = prompt?.split('\n') ?? [];
  expect(lines[1]).toBe('- avalie as 2 Explicações esperando nota;');
  expect(lines[2]).toMatch(/^- num arquivo da matéria "Cálculo I", gere para "Regra da cadeia"/);
  expect(lines.at(-1)).toBe(
    'Rode `pnpm jane:pending` na pasta do Ateliê no PC, dê as notas pelo arquivo de Explicações pendentes, gere cada arquivo pela skill atelie-conteudo, confira com `pnpm import:validate` e importe com `pnpm import:run`.',
  );
});

test('nada a pedir: lista vazia e prompt null; uma Explicação no singular', async () => {
  await arquivarMaterias();
  expect(await getJaneRequests(db, NOW)).toEqual({ requests: [], prompt: null });
  // A Explicação de matéria arquivada ainda conta, como no `grades:export`.
  await explicacaoSemNota('SEEDLOGJANE000000000000001', '2026-12-14T15:00:00.000Z');
  const { requests, prompt } = await getJaneRequests(db, NOW);
  expect(requests).toHaveLength(1);
  expect(requests[0]?.text).toBe('1 Explicação esperando avaliação');
  expect(requests[0]?.prompt).toContain('avalie no Ateliê a Explicação esperando nota');
  expect(prompt).toBe(
    'Jane, no Ateliê:\n- avalie a Explicação esperando nota;\nRode `pnpm jane:pending` na pasta do Ateliê no PC, dê as notas pelo arquivo de Explicações pendentes, confira com `pnpm import:validate` e importe com `pnpm import:run`.',
  );
});

test('só lê: não grava plano', async () => {
  await semExplicacao(CAL2);
  const antes = await db.$client.execute('SELECT count(*) AS n FROM plans');
  expect((await getJaneRequests(db, NOW)).requests).toHaveLength(5);
  expect((await db.$client.execute('SELECT count(*) AS n FROM plans')).rows).toEqual(antes.rows);
});

test('groupBySubject: até 3 da mesma matéria por grupo, na ordem do primeiro de cada um', () => {
  const of = (subjectId: string, n: number) => ({ subjectId, n });
  const groups = groupBySubject([
    of('a', 1),
    of('b', 2),
    of('a', 3),
    of('a', 4),
    of('a', 5),
    of('b', 6),
  ]);
  expect(groups.map((group) => group.map(({ n }) => n))).toEqual([[1, 3, 4], [2, 6], [5]]);
  expect(groupBySubject([])).toEqual([]);
});

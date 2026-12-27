import type { Db } from '@atelie/db';
import { openMigratedDrizzle } from '@atelie/db/testing';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { AGORA, bancoComSeed, codigo } from '../../../lib/banco-de-teste';

let db: Db;
vi.mock('../../../lib/banco', () => ({ abrirBanco: () => Promise.resolve(db) }));

import { GET } from './route';

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ['Date'], now: new Date(AGORA) });
  db = await bancoComSeed();
});
afterEach(() => {
  db.$client.close();
  vi.useRealTimers();
});

const pedir = (busca: string) => GET(new Request(`http://localhost/api/session${busca}`));

test('4 blocos com motivo para o seed, e o plano gravado', async () => {
  const resposta = await pedir('?mode=completa');
  expect(resposta.status).toBe(200);
  const sessao = (await resposta.json()) as {
    planId: string;
    blocks: { reason: string[]; items: { reason: string[] }[] }[];
  };
  expect(sessao.blocks).toHaveLength(4);
  for (const bloco of sessao.blocks) {
    expect(bloco.reason.length).toBeGreaterThan(0);
    for (const item of bloco.items) expect(item.reason.length).toBeGreaterThan(0);
  }
  const { rows } = await db.$client.execute('SELECT id, mode FROM plans');
  expect(rows.map((linha) => ({ ...linha }))).toEqual([{ id: sessao.planId, mode: 'completa' }]);
});

test('sem plano escolhido: chosen nulo, a sessão do recomendado e as matérias com nome', async () => {
  await db.$client.execute({
    sql: "UPDATE subjects SET archived_at = ? WHERE name LIKE 'Redes%'",
    args: [AGORA],
  });
  const sessao = (await (await pedir('?mode=completa')).json()) as {
    plan: unknown;
    recommended: unknown;
    chosen: unknown;
    options: { subjects: { name: string; archived: boolean }[]; methods: string[] };
  };
  expect(sessao.chosen).toBeNull();
  expect(sessao.recommended).toEqual(sessao.plan);
  expect(sessao.options.subjects).toEqual([
    { subjectId: expect.any(String) as string, name: 'Cálculo I', archived: false },
  ]);
  expect(sessao.options.methods).toEqual(['leitura', 'exercicios', 'revisoes', 'cartoes']);
});

test('sem conteúdo: 4 blocos pulados, com motivo', async () => {
  db.$client.close();
  db = await openMigratedDrizzle();
  expect(await (await pedir('?mode=curta')).json()).toMatchObject({
    reason: ['nada a estudar agora'],
    blocks: [{ skipped: true }, { skipped: true }, { skipped: true }, { skipped: true }],
  });
});

test.each(['', '?mode=longa', '?mode=curta&dia=1'])('recusa "%s" sem gravar', async (busca) => {
  const resposta = await pedir(busca);
  expect(resposta.status).toBe(400);
  expect(['entrada_invalida', 'campo_desconhecido']).toContain(await codigo(resposta));
  expect((await db.$client.execute('SELECT 1 FROM plans')).rows).toHaveLength(0);
});

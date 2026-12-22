import { createDb, type Db } from '@atelie/db';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';

let db: Db;
vi.mock('../../../lib/banco', () => ({ abrirBanco: () => Promise.resolve(db) }));

import { GET, PUT } from './route';

// Mesma tabela da migration 0000 (packages/db/drizzle), só o que a rota usa.
beforeEach(async () => {
  db = await createDb(':memory:');
  await db.$client.execute(
    `CREATE TABLE settings (
       key text PRIMARY KEY NOT NULL,
       value_json text NOT NULL,
       created_at text NOT NULL,
       updated_at text NOT NULL
     )`,
  );
});

afterEach(() => {
  db.$client.close();
  vi.restoreAllMocks();
});

const pedido = (corpo: string) =>
  new Request('http://localhost/api/settings', { method: 'PUT', body: corpo });

test('GET sem nada salvo devolve a borgonha', async () => {
  const resposta = await GET();
  expect(resposta.status).toBe(200);
  expect(await resposta.json()).toEqual({ tema: 'borgonha' });
});

test('PUT grava a paleta e o GET seguinte devolve a mesma', async () => {
  const resposta = await PUT(pedido(JSON.stringify({ tema: 'verde' })));
  expect(resposta.status).toBe(200);
  expect(await resposta.json()).toEqual({ tema: 'verde' });
  expect(await (await GET()).json()).toEqual({ tema: 'verde' });
});

test('PUT recusa paleta que não existe, no formato único de erro', async () => {
  const resposta = await PUT(pedido(JSON.stringify({ tema: 'claro' })));
  expect(resposta.status).toBe(400);
  const { error } = (await resposta.json()) as { error: { code: string; message: string } };
  expect(error.code).toBe('tema_invalido');
  expect(error.message).toContain('tokyo, borgonha, verde');
});

test('PUT recusa campo desconhecido e não grava nada', async () => {
  const resposta = await PUT(pedido(JSON.stringify({ tema: 'verde', fuso: 'UTC' })));
  expect(resposta.status).toBe(400);
  const { error } = (await resposta.json()) as { error: { code: string } };
  expect(error.code).toBe('campo_desconhecido');
  expect(await (await GET()).json()).toEqual({ tema: 'borgonha' });
});

test('PUT recusa corpo que não é JSON', async () => {
  const resposta = await PUT(pedido('isto não é json'));
  expect(resposta.status).toBe(400);
  expect(((await resposta.json()) as { error: { code: string } }).error.code).toBe('json_invalido');
});

test('PUT devolve 500 no mesmo formato quando o banco falha', async () => {
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
  db.$client.close();
  const resposta = await PUT(pedido(JSON.stringify({ tema: 'tokyo' })));
  expect(resposta.status).toBe(500);
  expect(((await resposta.json()) as { error: { code: string } }).error.code).toBe(
    'banco_indisponivel',
  );
});

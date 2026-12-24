import type { Db } from '@atelie/db';
import { openMigratedDrizzle } from '@atelie/db/testing';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { codigo, pedidoJson } from '../../../lib/banco-de-teste';

let db: Db;
vi.mock('../../../lib/banco', () => ({ abrirBanco: () => Promise.resolve(db) }));

import { GET, PUT } from './route';

beforeEach(async () => {
  db = await openMigratedDrizzle();
});

afterEach(() => {
  db.$client.close();
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

const PADRAO = { tema: 'borgonha', fuso_horario: 'America/Sao_Paulo' };
const leitura = () => new Request('http://localhost/api/settings');
const pedido = (corpo: unknown, cabecalhos?: Record<string, string>) =>
  pedidoJson('/api/settings', 'PUT', corpo, cabecalhos);

test('GET sem nada salvo devolve a borgonha e São Paulo', async () => {
  const resposta = await GET(leitura());
  expect(resposta.status).toBe(200);
  expect(await resposta.json()).toEqual(PADRAO);
});

test('PUT grava a paleta e o GET seguinte devolve a mesma', async () => {
  const resposta = await PUT(pedido({ tema: 'verde' }));
  expect(resposta.status).toBe(200);
  expect(await resposta.json()).toEqual({ ...PADRAO, tema: 'verde' });
  expect(await (await GET(leitura())).json()).toEqual({ ...PADRAO, tema: 'verde' });
});

test('PUT só do fuso não mexe na paleta, e os dois juntos também valem', async () => {
  await PUT(pedido({ tema: 'verde' }));
  await PUT(pedido({ fuso_horario: 'Asia/Tokyo' }));
  expect(await (await GET(leitura())).json()).toEqual({
    tema: 'verde',
    fuso_horario: 'Asia/Tokyo',
  });
  await PUT(pedido(PADRAO));
  expect(await (await GET(leitura())).json()).toEqual(PADRAO);
});

test('PUT recusa paleta que não existe, no formato único de erro', async () => {
  const resposta = await PUT(pedido({ tema: 'claro' }));
  expect(resposta.status).toBe(400);
  const { error } = (await resposta.json()) as { error: { code: string; message: string } };
  expect(error.code).toBe('tema_invalido');
  expect(error.message).toContain('tokyo, borgonha, verde');
});

test.each([
  ['fuso que não existe', { tema: 'verde', fuso_horario: 'Marte/Base' }, 'fuso_invalido'],
  ['campo desconhecido', { tema: 'verde', fuso: 'UTC' }, 'campo_desconhecido'],
  ['nada para gravar', {}, 'entrada_invalida'],
  ['corpo que não é JSON', 'isto não é json', 'json_invalido'],
])('PUT recusa %s e não grava nada', async (_nome, corpo, esperado) => {
  const resposta = await PUT(pedido(corpo));
  expect(resposta.status).toBe(400);
  expect(await codigo(resposta)).toBe(esperado);
  expect(await (await GET(leitura())).json()).toEqual(PADRAO);
});

test.each([
  ['outro site', { Origin: 'https://outro.example' }, 403],
  ['origem nula', { Origin: 'null' }, 403],
  ['outra porta', { Origin: 'http://localhost:9999' }, 403],
  ['formulário', { 'Content-Type': 'text/plain' }, 415],
])('PUT de %s é recusado sem depender de Sec-Fetch-Site', async (_nome, cabecalhos, status) => {
  const resposta = await PUT(pedido({ tema: 'verde' }, cabecalhos));
  expect(resposta.status).toBe(status);
  expect(await (await GET(leitura())).json()).toEqual(PADRAO);
});

test('a origem é comparada com o Host, e sem Origin (curl) passa', async () => {
  vi.stubEnv('ATELIE_HOSTS', 'atelie.example');
  const host = { Host: 'atelie.example', Origin: 'https://atelie.example' };
  expect((await PUT(pedido({ tema: 'verde' }, host))).status).toBe(200);
  const curl = new Request('http://localhost/api/settings', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json; charset=utf-8' },
    body: '{"tema":"tokyo"}',
  });
  expect((await PUT(curl)).status).toBe(200);
});

test('corpo gigante é recusado', async () => {
  const resposta = await PUT(pedido({ tema: 'x'.repeat(300_000) }));
  expect(resposta.status).toBe(413);
});

test('banco fora do ar é 503; defeito nosso é 500', async () => {
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
  await db.$client.execute('DROP TABLE settings');
  const defeito = await GET(leitura());
  expect([defeito.status, await codigo(defeito)]).toEqual([500, 'erro_interno']);
  db.$client.close();
  const fora = await PUT(pedido({ tema: 'tokyo' }));
  expect([fora.status, await codigo(fora)]).toEqual([503, 'banco_indisponivel']);
});

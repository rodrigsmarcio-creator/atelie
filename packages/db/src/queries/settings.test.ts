import { afterEach, beforeEach, expect, test } from 'vitest';
import type { Db } from '../client';
import { createDb } from '../client';
import { runMigrations } from '../migrate';
import { deleteSetting, getSetting, parseTimezone, setSetting } from './settings';

let db: Db;

beforeEach(async () => {
  db = await createDb(':memory:');
  await runMigrations(db.$client);
});

afterEach(() => {
  db.$client.close();
});

test('chave nunca gravada devolve undefined', async () => {
  expect(await getSetting(db, 'tema')).toBeUndefined();
});

test('grava e lê o valor', async () => {
  await setSetting(db, 'tema', 'verde');
  expect(await getSetting(db, 'tema')).toBe('verde');
});

test('gravar de novo troca o valor e não duplica a linha', async () => {
  await setSetting(db, 'tema', 'verde');
  await setSetting(db, 'tema', 'tokyo');
  expect(await getSetting(db, 'tema')).toBe('tokyo');
  const linhas = await db.$client.execute('SELECT count(*) AS n FROM settings');
  expect(linhas.rows[0]?.n).toBe(1);
});

test('guarda valor que não é texto', async () => {
  await setSetting(db, 'nada', { a: 1 });
  expect(await getSetting(db, 'nada')).toEqual({ a: 1 });
});

test('apaga só a chave pedida; apagar a que não existe não faz nada', async () => {
  await setSetting(db, 'tema', 'verde');
  await setSetting(db, 'outra', 1);
  await deleteSetting(db, 'tema');
  await deleteSetting(db, 'nunca');
  expect(await getSetting(db, 'tema')).toBeUndefined();
  expect(await getSetting(db, 'outra')).toBe(1);
});

test('fuso: o gravado, ou o padrão quando não há', () => {
  expect(parseTimezone(undefined)).toBe('America/Sao_Paulo');
  expect(parseTimezone('Asia/Tokyo')).toBe('Asia/Tokyo');
});

test.each(['Marte/Base', '', 3, null])('fuso inválido (%j): falha', (value) => {
  expect(() => parseTimezone(value)).toThrow('fuso_horario');
});

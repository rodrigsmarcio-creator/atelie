import { afterEach, expect, test, vi } from 'vitest';
import config from '../../../vitest.config';
import setup, { assertLocalDatabase } from './test-guard';

afterEach(() => {
  vi.unstubAllEnvs();
});

test.each([undefined, '', 'file:./data/atelie.db'])('DATABASE_URL %s: deixa rodar', (url) => {
  expect(() => assertLocalDatabase({ DATABASE_URL: url })).not.toThrow();
});

test.each([
  'libsql://exemplo.turso.io',
  'https://exemplo.turso.io',
  'http://127.0.0.1:8080',
  'file:libsql://exemplo.invalid',
])('DATABASE_URL %s: recusa', (url) => {
  expect(() => assertLocalDatabase({ DATABASE_URL: url })).toThrow('num arquivo local');
});

test('a recusa não repete o endereço, que pode trazer credencial', () => {
  const url = 'libsql://exemplo.turso.io?authToken=ficticio';
  expect(() => assertLocalDatabase({ DATABASE_URL: url })).toThrow(/^(?!.*(exemplo|ficticio))/s);
});

test('o preparo da suíte lê a variável do ambiente', () => {
  vi.stubEnv('DATABASE_URL', 'libsql://exemplo.turso.io');
  expect(setup).toThrow('num arquivo local');
});

test('a guarda está ligada à suíte', () => {
  expect(config.test?.globalSetup).toBe('./packages/db/src/test-guard.ts');
});

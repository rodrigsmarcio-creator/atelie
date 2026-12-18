import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';
import { TEMAS, TEMA_PADRAO, ehTema, temaOuPadrao } from './temas';

test('são três paletas e o padrão é a borgonha (G)', () => {
  expect(TEMAS.map((t) => t.id)).toEqual(['tokyo', 'borgonha', 'verde']);
  expect(TEMA_PADRAO).toBe('borgonha');
});

test('ehTema só aceita as paletas conhecidas', () => {
  expect(ehTema('verde')).toBe(true);
  expect(ehTema('claro')).toBe(false);
  expect(ehTema(undefined)).toBe(false);
});

test('temaOuPadrao cai na borgonha quando o valor não é uma paleta', () => {
  expect(temaOuPadrao('tokyo')).toBe('tokyo');
  expect(temaOuPadrao('claro')).toBe('borgonha');
  expect(temaOuPadrao(undefined)).toBe('borgonha');
  expect(temaOuPadrao(42)).toBe('borgonha');
});

test('toda paleta da lista tem o seu bloco [data-theme] no globals.css', () => {
  const css = readFileSync(new URL('../app/globals.css', import.meta.url), 'utf8');
  for (const { id } of TEMAS) {
    expect(css, `falta o bloco da paleta ${id}`).toContain(`[data-theme='${id}']`);
  }
});

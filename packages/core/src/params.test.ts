import { expect, test } from 'vitest';
import * as params from './params';
import type { BlockKind, ParamValue } from './types';

const sum = (values: Record<string, number>) => Object.values(values).reduce((a, b) => a + b, 0);

test('cada bloco da Curta é a metade da Completa, arredondada para cima', () => {
  for (const block of Object.keys(params.BLOCK_MINUTES_FULL) as BlockKind[]) {
    expect(params.BLOCK_MINUTES_SHORT[block], block).toBe(
      Math.ceil(params.BLOCK_MINUTES_FULL[block] / 2),
    );
  }
});

test('a rodada soma 5 problemas e os acertos exigidos cabem nela', () => {
  expect(sum(params.PROBLEM_ROUND)).toBe(5);
  expect(params.PROBLEM_MIN_CORRECT).toBeLessThanOrEqual(sum(params.PROBLEM_ROUND));
});

test('os mínimos da rubrica cabem na soma exigida, que é alcançável', () => {
  const criteria = Object.keys(params.EXPLAIN_MIN_SCORES).length;
  expect(criteria).toBe(5);
  expect(sum(params.EXPLAIN_MIN_SCORES)).toBeLessThanOrEqual(params.EXPLAIN_MIN_TOTAL);
  expect(params.EXPLAIN_MIN_TOTAL).toBeLessThanOrEqual(criteria * 2);
});

test('a Fluência é alcançável dentro da janela', () => {
  expect(params.FLUENCY_MIN_CORRECT).toBeLessThanOrEqual(params.FLUENCY_WINDOW);
  expect(params.FLUENCY_MIN_DAYS * params.FLUENCY_MIN_PER_DAY).toBeLessThanOrEqual(
    params.FLUENCY_WINDOW,
  );
});

test('a tolerância da abertura é positiva e menor que um dia: só puxa para o dia anterior', () => {
  expect(params.OPENING_TOLERANCE_MINUTES).toBeGreaterThan(0);
  expect(params.OPENING_TOLERANCE_MINUTES).toBeLessThan(24 * 60);
});

test('há um teto de nota para cada tentativa do cartão', () => {
  expect(params.CARD_GRADE_CAP_BY_TRY).toHaveLength(params.CARD_MAX_TRIES);
});

test('os params cabem em DaySession.params e sobrevivem a ida e volta por JSON', () => {
  const copy: Record<string, ParamValue> = { ...params };
  expect(JSON.parse(JSON.stringify(copy))).toEqual(copy);
});

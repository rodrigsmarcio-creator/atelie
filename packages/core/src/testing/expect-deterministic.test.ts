import { expect, test } from 'vitest';
import { expectDeterministic } from './expect-deterministic';

test('aceita função pura', () => {
  expectDeterministic((list: number[]) => list.map((n) => n * 2), [1, 2, 3]);
});

test('reprova função que muda de resposta entre as chamadas', () => {
  let calls = 0;
  expect(() => {
    expectDeterministic((n: number) => n + calls++, 1);
  }).toThrow('a segunda chamada deu outra saída');
});

test('reprova função que devolve o mesmo objeto, alterado a cada chamada', () => {
  const seen: number[] = [];
  expect(() => {
    expectDeterministic((n: number) => {
      seen.push(n);
      return seen;
    }, 1);
  }).toThrow('a segunda chamada deu outra saída');
});

test('reprova função que altera a entrada', () => {
  expect(() => {
    expectDeterministic((list: number[]) => list.sort((a, b) => a - b).length, [3, 1, 2]);
  }).toThrow('a função alterou a entrada');
});

test('não altera a entrada de quem chamou', () => {
  const input = [3, 1, 2];
  expect(() => {
    expectDeterministic((list: number[]) => list.sort((a, b) => a - b), input);
  }).toThrow();
  expect(input).toEqual([3, 1, 2]);
});

test('reprova diferença que o JSON esconde', () => {
  let calls = 0;
  expect(() => {
    expectDeterministic(() => (calls++ ? null : NaN), 1);
  }).toThrow('a segunda chamada deu outra saída');
});

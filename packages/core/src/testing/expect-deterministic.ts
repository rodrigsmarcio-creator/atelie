import { expect } from 'vitest';

// O core não tem `structuredClone` (sem DOM nem @types/node); o contrato sobrevive a JSON.
const copy = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;

/**
 * Roda `fn` duas vezes, cada uma com a sua cópia de `input`, e falha se as
 * saídas diferirem ou se `fn` alterar a entrada. Com sorteio, crie o gerador com
 * semente dentro de `fn`. Não pega leitura de relógio, que é trabalho do lint.
 *
 * Fica fora do `index.ts`: importa o Vitest, que iria parar no `db` e no `web`.
 */
export function expectDeterministic<Input, Output>(
  fn: (input: Input) => Output,
  input: Input,
): void {
  const firstInput = copy(input);
  const secondInput = copy(input);

  const firstOutput = fn(firstInput);
  // Guardado antes da segunda chamada: `fn` pode devolver sempre o mesmo objeto e alterá-lo.
  const firstOutputText = JSON.stringify(firstOutput);
  const secondOutput = fn(secondInput);

  expect(secondOutput, 'a segunda chamada deu outra saída').toStrictEqual(firstOutput);
  expect(JSON.stringify(secondOutput), 'a segunda chamada deu outra saída').toBe(firstOutputText);
  expect(firstInput, 'a função alterou a entrada').toStrictEqual(copy(input));
  expect(secondInput, 'a função alterou a entrada').toStrictEqual(copy(input));
}

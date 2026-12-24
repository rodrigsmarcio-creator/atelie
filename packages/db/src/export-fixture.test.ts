import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';
import { buildFixture, FIXTURE_PATH } from './export-fixture';

test('o fixture do Git é igual ao que o seed gera hoje', async () => {
  // Falhou? O seed ou a consulta mudou: rode `pnpm db:export-fixture` e revise o diff.
  expect(await buildFixture()).toBe(readFileSync(FIXTURE_PATH, 'utf8'));
});

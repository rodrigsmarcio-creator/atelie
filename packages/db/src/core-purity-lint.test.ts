import { fileURLToPath } from 'node:url';
import { ESLint } from 'eslint';
import { expect, test } from 'vitest';

// A trava de pureza do Gregor (D-082) mora no eslint.config.mjs: sem este teste, ela pode
// sumir sem aviso. Fica no db porque o core não importa o Node.
const root = fileURLToPath(new URL('../../../', import.meta.url));
const eslint = new ESLint({ cwd: root });

// O lint usa os tipos do projeto, então o caminho precisa ser de um arquivo que existe.
async function barred(code: string, file = 'calendar.ts'): Promise<boolean> {
  const [result] = await eslint.lintText(code, {
    filePath: `${root}packages/core/src/${file}`,
  });
  return (
    result?.messages.some(({ ruleId }) => ruleId?.startsWith('no-restricted') ?? false) ?? false
  );
}

test.each([
  'export const a = Date.now();',
  'export const a = new Date();',
  'export const a = Math.random();',
  'export const a = new Date(0).setHours(0);',
  "export const a = 'A'.toLocaleLowerCase();",
  "export const a = new Date('2026-01-01T00:00');",
  "export const a = Date.parse('2026-01-01T00:00:00.000');",
  "export * from '@atelie/db';",
  "export * from '../../../apps/web/lib/api-erro';",
  "export * from 'node:fs';",
  "export * from 'ts-fsrs';",
])('o lint barra: %s', { timeout: 60_000 }, async (code) => {
  expect(await barred(code)).toBe(true);
});

test(
  'data com fuso passa, e o adaptador importa ts-fsrs, mas não o db',
  { timeout: 60_000 },
  async () => {
    const zoned = "new Date('2026-01-01T00:00:00Z'), new Date('2026-01-01T00:00-03:00')";
    expect(await barred(`export const a = [${zoned}, Date.parse('2026-01-01')];`)).toBe(false);
    expect(await barred("export * from 'ts-fsrs';", 'memory/fsrs-adapter.ts')).toBe(false);
    expect(await barred("export * from '@atelie/db';", 'memory/fsrs-adapter.ts')).toBe(true);
  },
);

import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';
import { exampleArmadilhas } from './fixtures';

// A skill `atelie-conteudo` traz uma cópia do docs/09 em `references/`, e o docs/09 diz para
// mantê-las iguais. O exemplo de armadilhas do doc e o trecho dele na skill são os dados de
// `fixtures.ts`, que os testes da importação validam e gravam (D-124).

const read = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8');
const DOC = read('../../../../docs/09-schema-importacao.md');
const SKILL_DIR = '../../../../.claude/skills/atelie-conteudo/';

// Os blocos ```json de um trecho de Markdown, já lidos.
function jsonBlocks(markdown: string): unknown[] {
  return [...markdown.matchAll(/```json\n([\s\S]*?)\n```/g)].map((match) =>
    JSON.parse(match[1] ?? ''),
  );
}

// O trecho entre um título e o próximo título do mesmo nível ou acima.
function section(markdown: string, title: string): string {
  const start = markdown.indexOf(`${title}\n`);
  if (start < 0) throw new Error(`seção "${title}" não encontrada`);
  const level = title.split(' ')[0] ?? '#';
  const rest = markdown.slice(start + title.length);
  const next = rest.search(new RegExp(`\\n#{1,${level.length}} `));
  return next < 0 ? rest : rest.slice(0, next);
}

test('a cópia do docs/09 na skill é igual ao original', () => {
  expect(read(`${SKILL_DIR}references/schema-importacao.md`)).toBe(DOC);
});

test('o "Exemplo com armadilhas" do docs/09 é o que os testes da importação validam', () => {
  expect(jsonBlocks(section(DOC, '## Exemplo com armadilhas'))).toEqual([exampleArmadilhas]);
});

test('o exemplo da seção Armadilhas da skill é um trecho do exemplo do docs/09', () => {
  const blocks = jsonBlocks(section(read(`${SKILL_DIR}SKILL.md`), '### Armadilhas'));
  expect(blocks).toHaveLength(1);
  const items = blocks[0] as unknown[];
  expect(items.length).toBeGreaterThan(0);
  for (const item of items) expect(exampleArmadilhas.items).toContainEqual(item);
});

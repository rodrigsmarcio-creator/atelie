import { afterEach, beforeEach, describe, expect, test } from 'vitest';
import { baseRows, insertRow, openMigratedDrizzle } from '../test-db';
import { SKILL_A, exercicio, id, rawSkill, times, trapItem, type Raw } from './builders';
import { exampleArmadilhas, exampleMinimo } from './fixtures';
import { runImport, type RunResult } from './run';
import { parseImportFile, type ParsedImportFile } from './schema';
import { validateImportFile } from './validate';

// Armadilhas na importação (D-124): o exemplo do docs/09, a ordem de gravação, a
// reimportação, os limites sem as armadilhas, o aviso e as recusas que dependem do banco.
// A tabela das recusas 28 e 29 pelo caminho inteiro fica em recusas.test.ts.

type TestDb = Awaited<ReturnType<typeof openMigratedDrizzle>>;

let db: TestDb;
beforeEach(async () => {
  db = await openMigratedDrizzle();
});
afterEach(() => {
  db.$client.close();
});

const clone = <T>(value: T): T => structuredClone(value);
const example = () => clone(exampleArmadilhas) as unknown as Raw;
const itemsOf = (file: Raw) => file['items'] as Raw[];
const withItems = (file: Raw, items: Raw[]): Raw => ({ ...file, items });
const without = (item: Raw, keys: string[]): Raw =>
  Object.fromEntries(Object.entries(item).filter(([key]) => !keys.includes(key)));

// IDs do exemplo: três exercícios e uma armadilha para cada um, nesta ordem.
const [EX_FLUENCIA, EX_CONCEITUAL, EX_ABERTA, TRAP_FLUENCIA] = itemsOf(example()).map((item) =>
  String(item['id']),
);
const SKILL = String((exampleArmadilhas.skills[0] as Raw)['id']);

function parse(raw: Raw): ParsedImportFile {
  const result = parseImportFile(raw);
  if (!result.ok) throw new Error(`fora do formato: ${JSON.stringify(result.errors)}`);
  return result.file;
}

let importNumber = 0;
function run(raw: Raw): Promise<RunResult> {
  return runImport(db, parse(raw), {
    fileName: 'armadilhas.json',
    fileHash: 'hash-do-arquivo',
    now: '2026-12-25T10:00:00.000Z',
    newId: () => id('IM', (importNumber += 1)),
  });
}

async function expectOk(raw: Raw) {
  const result = await run(raw);
  if (!result.ok) throw new Error(`recusado: ${JSON.stringify(result.errors)}`);
  if (result.summary.type !== 'conteudo') throw new Error('não é arquivo de conteúdo');
  return result.summary;
}

// `import:validate` e `import:run` dão os mesmos erros, e o recusado não grava nada.
async function expectRefused(raw: Raw, path: string, message: string) {
  const before = await count('items');
  const validated = await validateImportFile(db, parse(raw));
  const result = await run(raw);
  expect(result.ok).toBe(false);
  if (result.ok) return;
  expect(result.errors).toEqual(validated.errors);
  expect(result.errors).toContainEqual({ path, message: expect.stringContaining(message) });
  expect(await count('items')).toBe(before);
}

async function count(table: string): Promise<number> {
  const result = await db.$client.execute(`SELECT count(*) AS n FROM ${table}`);
  return Number(result.rows[0]?.['n']);
}

async function trapRows() {
  const result = await db.$client.execute(
    'SELECT id, trap_of, trap_lure FROM items WHERE trap_of IS NOT NULL ORDER BY id',
  );
  return result.rows.map((row) => [row['id'], row['trap_of'], row['trap_lure']]);
}

const messages = (issues: { message: string }[]) => issues.map((issue) => issue.message);

describe('o exemplo do docs/09', () => {
  test('valida sem erro, e o Ofício conta 3 itens (as armadilhas ficam de fora)', async () => {
    const { errors, warnings } = await validateImportFile(db, parse(example()));
    expect(errors).toEqual([]);
    expect(messages(warnings)).toContain(
      'Ofício "Derivadas" tem 3 itens: poucos para fechar as provas (o ideal é a partir de 8)',
    );
    expect(messages(warnings).join('\n')).not.toContain('armadilha');
  });

  test('grava as armadilhas com a origem e a alternativa que engana; de novo, não duplica', async () => {
    const first = await expectOk(example());
    expect(first.items).toEqual({ inserted: 6, existing: 0 });
    const expected = itemsOf(example())
      .filter((item) => item['trap_of'] !== undefined)
      .map((item) => [item['id'], item['trap_of'], item['trap_lure']]);
    expect(await trapRows()).toEqual(expected);

    const second = await expectOk(example());
    expect(second.items).toEqual({ inserted: 0, existing: 6 });
    expect(await count('items')).toBe(6);
    expect(await trapRows()).toEqual(expected);
  });

  test('a armadilha antes da origem no arquivo também grava', async () => {
    const items = itemsOf(example());
    await expectOk(withItems(example(), [...items.slice(3), ...items.slice(0, 3)]));
    expect(await trapRows()).toHaveLength(3);
  });

  test('reimportar sem trap_of transforma a armadilha não respondida em cartão comum', async () => {
    await expectOk(example());
    const items = itemsOf(example()).map((item) =>
      item['id'] === TRAP_FLUENCIA ? without(item, ['trap_of', 'trap_lure']) : item,
    );
    await expectOk(withItems(example(), items));
    expect((await trapRows()).map(([itemId]) => itemId)).not.toContain(TRAP_FLUENCIA);
  });
});

describe('limites e avisos', () => {
  const file = (items: Raw[]): Raw => ({
    ...clone(exampleMinimo),
    skills: [rawSkill(1)],
    items: items.map((item) => ({ ...item, skill_id: SKILL_A })),
  });

  test('armadilha não conta para chegar aos 3 itens', async () => {
    const [a, b] = [exercicio(), exercicio()];
    const raw = file([a, b, trapItem(String(a?.['id'])), trapItem(String(b?.['id']))]);
    await expectRefused(raw, 'skills[0]', 'ficaria com 2 itens; o mínimo é 3');
  });

  test('60 exercícios e mais armadilhas passam do 60 sem erro', async () => {
    const exercises = times(60, () => exercicio());
    const traps = exercises.slice(0, 5).map((item) => trapItem(String(item['id'])));
    const { errors } = await validateImportFile(db, parse(file([...exercises, ...traps])));
    expect(errors).toEqual([]);
  });

  test('armadilhas já gravadas não contam no limite nem nos mínimos', async () => {
    await expectOk(example());
    // Só um exercício novo para o Ofício do banco: ele fica com 4 itens, não com 7.
    const raw = {
      ...clone(exampleMinimo),
      skills: [],
      items: [exercicio({ skill_id: SKILL })],
    };
    const { errors, warnings } = await validateImportFile(db, parse(raw));
    expect(errors).toEqual([]);
    expect(messages(warnings).join('\n')).toContain('tem 4 itens');
  });

  test('Ofício com armadilha avisa dos exercícios sem nenhuma; sem armadilha, não avisa', async () => {
    const semUma = withItems(
      example(),
      itemsOf(example()).filter((item) => item['id'] !== TRAP_FLUENCIA),
    );
    const { warnings } = await validateImportFile(db, parse(semUma));
    expect(messages(warnings)).toContain(
      'Ofício "Derivadas": 1 de 3 exercícios sem armadilha (o Gregor usa outro exercício no lugar)',
    );

    const semNenhuma = withItems(
      example(),
      itemsOf(example()).filter((item) => item['trap_of'] === undefined),
    );
    const result = await validateImportFile(db, parse(semNenhuma));
    expect(messages(result.warnings).join('\n')).not.toContain('armadilha');
  });
});

describe('recusa 29 contra o banco', () => {
  // Outra armadilha para a origem do exemplo, num arquivo só de itens.
  const moreTraps = (origin: string | undefined, n: number): Raw => ({
    ...clone(exampleMinimo),
    skills: [],
    items: times(n, () => trapItem(String(origin), { skill_id: SKILL })),
  });

  test('3 armadilhas no banco e 1 no arquivo passam do máximo; a arquivada não conta', async () => {
    await expectOk(example());
    await expectOk(moreTraps(EX_FLUENCIA, 2));
    await expectRefused(
      moreTraps(EX_FLUENCIA, 1),
      'items[0].trap_of',
      'ficaria com 4 armadilhas ativas; o máximo é 3',
    );

    await db.$client.execute({
      sql: "UPDATE items SET archived_at = '2026-12-20T10:00:00.000Z' WHERE id = ?",
      args: [String(TRAP_FLUENCIA)],
    });
    await expectOk(moreTraps(EX_FLUENCIA, 1));
  });

  test('origem arquivada no banco: mensagem própria', async () => {
    await expectOk(example());
    await db.$client.execute({
      sql: "UPDATE items SET archived_at = '2026-12-20T10:00:00.000Z' WHERE id = ?",
      args: [String(EX_CONCEITUAL)],
    });
    await expectRefused(moreTraps(EX_CONCEITUAL, 1), 'items[0].trap_of', 'origem arquivada');
  });

  test('origem que só está no banco, de outro Ofício', async () => {
    await expectOk(example());
    await insertRow(db.$client, 'skills', {
      ...baseRows.skills,
      id: id('SK', 80),
      subject_id: String(exampleArmadilhas.subject.id),
      name: 'Outro Ofício',
    });
    const raw: Raw = {
      ...clone(exampleMinimo),
      skills: [],
      items: [trapItem(String(EX_ABERTA), { skill_id: id('SK', 80) })],
    };
    await expectRefused(raw, 'items[0].trap_of', 'de outro Ofício');
  });

  test('exercício com armadilha no banco, mesmo arquivada, não vira cartão nem Explicação', async () => {
    await expectOk(example());
    const vira = (patch: Raw, drop: string[]) =>
      withItems(
        example(),
        itemsOf(example()).map((item) =>
          item['id'] === EX_FLUENCIA ? { ...without(item, drop), ...patch } : item,
        ),
      );
    const cartao = vira({ kind: 'cartao' }, ['dimension', 'expected_seconds']);
    await expectRefused(cartao, 'items[0].kind', 'tem armadilha no banco');

    const explicacao = vira(
      {
        kind: 'aberta',
        answer: 'Explicação de referência.',
        dimension: 'explicacao',
        followup: 'E se o expoente fosse negativo?',
        rubric: {
          correcao: 'c',
          justificativa: 'j',
          coerencia: 'c',
          aplicacao: 'a',
          limitacoes: 'l',
        },
      },
      ['options', 'expected_seconds'],
    );
    await expectRefused(explicacao, 'items[0].dimension', 'tem armadilha no banco');

    // A armadilha arquivada continua travando a origem: o banco recusaria a mudança.
    await db.$client.execute({
      sql: "UPDATE items SET archived_at = '2026-12-20T10:00:00.000Z' WHERE id = ?",
      args: [String(TRAP_FLUENCIA)],
    });
    await expectRefused(cartao, 'items[0].kind', 'tem armadilha no banco');
  });

  test('a origem pode mudar de dimensão e continuar exercício', async () => {
    await expectOk(example());
    const geral = withItems(
      example(),
      itemsOf(example()).map((item) =>
        item['id'] === EX_FLUENCIA ? without(item, ['dimension', 'expected_seconds']) : item,
      ),
    );
    await expectOk(geral);
  });
});

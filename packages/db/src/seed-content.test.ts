import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, test } from 'vitest';
import { parseImportFile, validateImportFile, type ParsedImportFile } from './import';
import { openMigratedDrizzle } from './test-db';

// O conteúdo fictício do seed (planos/ATL-25-seed-fixture.md, seção 5). A posição
// de cada item é contrato: o histórico do seed (ATL-76) escolhe os itens por ela.

type ContentFile = Extract<ParsedImportFile, { type: 'conteudo' }>['data'];

function load(name: string): ContentFile {
  const url = new URL(`../seed/${name}.json`, import.meta.url);
  const result = parseImportFile(JSON.parse(readFileSync(url, 'utf8')));
  if (!result.ok) throw new Error(`${name}.json inválido: ${JSON.stringify(result.errors)}`);
  if (result.file.type !== 'conteudo') throw new Error(`${name}.json não é de conteúdo`);
  return result.file.data;
}

const repeat = (n: number, value: string) => Array.from({ length: n }, () => value);

const CONCEITUAIS = [
  'conceitual:reconhecimento',
  'conceitual:interpretacao',
  'conceitual:representacao',
  'conceitual:discriminacao',
];
const CARTOES = repeat(3, 'cartao');

const DOMINADO = [
  ...CONCEITUAIS,
  ...repeat(12, 'fluencia'),
  ...repeat(2, 'problemas:rotineira'),
  ...repeat(2, 'problemas:nao_rotineira'),
  'problemas:transferencia',
  'explicacao',
  ...CARTOES,
];
const LIBERADO = [...CONCEITUAIS, ...repeat(3, 'geral'), ...CARTOES];
const GERAL = [...repeat(7, 'geral'), ...CARTOES];

// "SEEDCAL01" e "I05" -> "SEEDCAL0100000000000000I05".
const seedId = (start: string, end = '') => start + end.padStart(26 - start.length, '0');

const FILES = [
  {
    name: 'calculo',
    prefix: 'SEEDCAL',
    subject: 'Cálculo I',
    weight: 60,
    skills: [
      { depth: 1, prereqs: [], items: DOMINADO },
      { depth: 2, prereqs: [1], items: LIBERADO },
      { depth: 2, prereqs: [1], items: LIBERADO },
      { depth: 3, prereqs: [2, 3], items: GERAL },
      { depth: 4, prereqs: [4], items: GERAL },
    ],
  },
  {
    name: 'redes',
    prefix: 'SEEDRED',
    subject: 'Redes',
    weight: 40,
    skills: [
      { depth: 1, prereqs: [], items: GERAL },
      { depth: 1, prereqs: [], items: GERAL },
      { depth: 2, prereqs: [1], items: GERAL },
    ],
  },
];

// O papel do item no contrato: cartão, exercício geral ou a dimensão com o detalhe dela.
function role(item: ContentFile['items'][number]): string {
  if (item.kind === 'cartao') return 'cartao';
  if (item.dimension === undefined) return 'geral';
  const detail = item.evidence ?? item.category;
  return detail === undefined ? item.dimension : `${item.dimension}:${detail}`;
}

describe.each(FILES)('$name.json', ({ name, prefix, subject, weight, skills }) => {
  const file = load(name);
  const skillId = (n: number) => seedId(`${prefix}0${n}`);

  test('matéria, peso e ID', () => {
    expect(file.subject).toMatchObject({ id: skillId(0), name: subject, weight });
  });

  test('Ofícios com o ID, o depth e os pré-requisitos combinados', () => {
    expect(file.skills.map(({ id, depth, prereqs }) => ({ id, depth, prereqs }))).toEqual(
      skills.map((skill, i) => ({
        id: skillId(i + 1),
        depth: skill.depth,
        prereqs: skill.prereqs.map(skillId),
      })),
    );
  });

  test('cada item na posição combinada, com o tipo e a dimensão dela', () => {
    expect(file.items.map((item) => [item.id, item.skill_id, role(item)])).toEqual(
      skills.flatMap((skill, i) =>
        skill.items.map((expected, j) => [
          seedId(`${prefix}0${i + 1}`, `I${String(j + 1).padStart(2, '0')}`),
          skillId(i + 1),
          expected,
        ]),
      ),
    );
  });

  test('cada Ofício mistura cartão de alternativas e cartão dissertativo', () => {
    for (const skill of file.skills) {
      const cards = file.items.filter((i) => i.skill_id === skill.id && i.kind === 'cartao');
      expect(new Set(cards.map((card) => card.options !== undefined)), skill.name).toEqual(
        new Set([true, false]),
      );
    }
  });

  test('conteúdo da Jane, ainda sem revisão, sem fonte nem curso', () => {
    expect(file.program).toBeUndefined();
    for (const entry of [...file.skills, ...file.items]) {
      expect(entry, entry.id).toMatchObject({ origin: 'ia', reviewed_by_user: false });
      expect(entry.source, entry.id).toBeUndefined();
    }
  });
});

test('95 itens no total', () => {
  expect(FILES.flatMap(({ name }) => load(name).items)).toHaveLength(95);
});

describe('validador da importação, contra um banco vazio', () => {
  let db: Awaited<ReturnType<typeof openMigratedDrizzle>>;
  beforeEach(async () => {
    db = await openMigratedDrizzle();
  });
  afterEach(() => {
    db.$client.close();
  });

  test.each(FILES)('$name.json: nenhum erro, e só avisos de provas', async ({ name }) => {
    const data = load(name);
    const { errors, warnings } = await validateImportFile(db, { type: 'conteudo', data });
    expect(errors).toEqual([]);
    // Lane repetido, prompt igual ou Ofício sem descrição cairiam aqui.
    const expected = /não chega a Dominado|sem folga para nova rodada/;
    expect(warnings.filter((w) => !expected.test(w.message))).toEqual([]);
  });

  test('o Cálculo 1 fecha as 5 dimensões, e é o único', async () => {
    const closed: string[] = [];
    for (const { name } of FILES) {
      const data = load(name);
      const { warnings } = await validateImportFile(db, { type: 'conteudo', data });
      const open = warnings.filter((w) => w.message.includes('não chega a Dominado'));
      data.skills.forEach((skill, i) => {
        if (!open.some((w) => w.path === `skills[${i}]`)) closed.push(skill.id);
      });
    }
    expect(closed).toEqual([seedId('SEEDCAL01')]);
  });
});

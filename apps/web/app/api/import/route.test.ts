import { readFileSync } from 'node:fs';
import type { Db } from '@atelie/db';
import { baseRows, insertRow, openMigratedDrizzle } from '@atelie/db/testing';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { codigo } from '../../../lib/banco-de-teste';

let db: Db;
vi.mock('../../../lib/banco', () => ({ abrirBanco: () => Promise.resolve(db) }));

import { POST } from './route';

beforeEach(async () => {
  db = await openMigratedDrizzle();
});
afterEach(() => {
  db.$client.close();
  vi.restoreAllMocks();
});

const CONTEUDO = readFileSync(
  new URL('../../../../../packages/db/seed/calculo.json', import.meta.url),
  'utf8',
);

function pedido(
  nome: string,
  conteudo: string | Uint8Array<ArrayBuffer>,
  cabecalhos: Record<string, string> = {},
) {
  const formulario = new FormData();
  formulario.append('file', new File([conteudo], nome));
  return new Request('http://localhost/api/import', {
    method: 'POST',
    headers: { 'x-atelie-import': '1', Origin: 'http://localhost', ...cabecalhos },
    body: formulario,
  });
}
const contar = async (tabela: string) =>
  (await db.$client.execute(`SELECT count(*) AS n FROM ${tabela}`)).rows[0]?.['n'];
const recusa = async (request: Request) => {
  const resposta = await POST(request);
  return [resposta.status, await codigo(resposta)];
};

test('.json válido entra e devolve as contagens; de novo, não duplica', async () => {
  const resposta = await POST(pedido('calculo.json', CONTEUDO));
  expect(resposta.status).toBe(200);
  const corpo = (await resposta.json()) as { items: { inserted: number } };
  expect(corpo).toMatchObject({ type: 'conteudo', subject: { created: true } });
  expect(corpo.items.inserted).toBeGreaterThan(0);
  expect(await contar('items')).toBe(corpo.items.inserted);

  const denovo = await (await POST(pedido('calculo.json', CONTEUDO))).json();
  expect(denovo).toMatchObject({ items: { inserted: 0, existing: corpo.items.inserted } });
  expect(await contar('items')).toBe(corpo.items.inserted);
  expect(await contar('imports')).toBe(2);
});

test('.json inválido devolve os problemas e não grava nada', async () => {
  const arquivo = JSON.parse(CONTEUDO) as { items: { explanation: string }[] };
  const [item] = arquivo.items;
  if (item !== undefined) item.explanation = 'curta';
  const resposta = await POST(pedido('calculo.json', JSON.stringify(arquivo)));
  expect(resposta.status).toBe(422);
  expect(await resposta.json()).toMatchObject({
    error: { code: 'arquivo_recusado', issues: [{ path: 'items[0].explanation' }] },
  });
  expect(await contar('subjects')).toBe(0);
  expect(await contar('imports')).toBe(0);
});

test('arquivo com muitos problemas: só os primeiros 100, com o total', async () => {
  const arquivo = JSON.parse(CONTEUDO) as Record<string, unknown>;
  const ruim = { ...arquivo, items: Array.from({ length: 3_000 }, () => ({})) };
  const resposta = await POST(pedido('ruim.json', JSON.stringify(ruim)));
  expect(resposta.status).toBe(422);
  const texto = await resposta.text();
  expect(texto.length).toBeLessThan(200_000);
  const { error } = JSON.parse(texto) as { error: { issues: unknown[]; issuesTotal: number } };
  expect(error.issues).toHaveLength(100);
  expect(error.issuesTotal).toBeGreaterThan(3_000);
});

test('muitos avisos num arquivo aceito: também só 100, com o total', async () => {
  const arquivo = JSON.parse(CONTEUDO) as {
    skills: Record<string, unknown>[];
    items: Record<string, unknown>[];
  };
  const [skill] = arquivo.skills;
  const itens = arquivo.items.filter((item) => item['skill_id'] === skill?.['id']);
  // Cópias do mesmo Ofício: cada uma avisa do lugar na Árvore e dos enunciados repetidos.
  const copias = Array.from({ length: 6 }, (_, n) => ({
    skill: { ...skill, id: `COPIA${n}`.padEnd(26, '0'), name: `Cópia ${n}`, prereqs: [] },
    items: itens.map((item, i) => ({
      ...item,
      id: `COPIA${n}I${String(i).padStart(2, '0')}`.padEnd(26, '0'),
      skill_id: `COPIA${n}`.padEnd(26, '0'),
    })),
  }));
  const muitos = {
    ...arquivo,
    skills: copias.map((copia) => copia.skill),
    items: copias.flatMap((copia) => copia.items),
  };
  const resposta = await POST(pedido('avisos.json', JSON.stringify(muitos)));
  expect(resposta.status).toBe(200);
  const corpo = (await resposta.json()) as { warnings: unknown[]; warningsTotal: number };
  expect(corpo.warnings).toHaveLength(100);
  expect(corpo.warningsTotal).toBeGreaterThan(100);
});

test('mensagem que cita um campo gigante é cortada', async () => {
  const ruim = { ...(JSON.parse(CONTEUDO) as object), ['x'.repeat(1_000_000)]: 1 };
  const resposta = await POST(pedido('ruim.json', JSON.stringify(ruim)));
  expect(resposta.status).toBe(422);
  expect((await resposta.text()).length).toBeLessThan(5_000);
});

test('arquivo de notas da Jane: recusa sem a tentativa; com ela, grava a nota e a prova', async () => {
  const notas = {
    version: 1,
    type: 'notas_explicacao',
    generated_at: '2026-12-15T15:00:00Z',
    generated_by: 'claude-code/atelie-conteudo',
    grades: [
      {
        id: 'N'.repeat(26),
        review_log_id: 'L'.repeat(26),
        correcao: 2,
        justificativa: 2,
        coerencia: 2,
        aplicacao: 1,
        limitacoes: 1,
      },
    ],
  };
  const enviar = () => POST(pedido('notas.json', JSON.stringify(notas)));
  const recusado = await enviar();
  expect(recusado.status).toBe(422);
  expect(await recusado.json()).toMatchObject({
    error: { code: 'arquivo_recusado', issues: [{ path: 'grades[0].review_log_id' }] },
  });
  expect(await contar('imports')).toBe(0);

  await insertRow(db.$client, 'programs', baseRows.programs);
  await insertRow(db.$client, 'subjects', baseRows.subjects);
  await insertRow(db.$client, 'skills', baseRows.skills);
  await insertRow(db.$client, 'items', {
    ...baseRows.items,
    kind: 'aberta',
    options_json: null,
    dimension: 'explicacao',
    followup: 'E se mudar?',
    rubric_json: '{}',
  });
  await insertRow(db.$client, 'review_logs', {
    ...baseRows.review_logs,
    id: 'L'.repeat(26),
    correct: 0,
  });
  const aceito = await enviar();
  expect(aceito.status).toBe(200);
  expect(await aceito.json()).toEqual({
    type: 'notas_explicacao',
    importId: expect.stringMatching(/^[0-9A-Z]{26}$/),
    grades: { inserted: 1, skipped: 0 },
    proofs: [{ id: 'skill-1', name: 'Ofício de teste' }],
    warnings: [],
    warningsTotal: 0,
  });
  expect(await (await enviar()).json()).toMatchObject({
    grades: { inserted: 0, skipped: 1 },
    proofs: [],
  });
  expect(await contar('explanation_grades')).toBe(1);
});

test('.md guarda o texto no banco, com o fim de linha normalizado', async () => {
  const resposta = await POST(pedido('Derivação.md'.normalize('NFD'), '# Título\r\n\r\ntexto\r\n'));
  expect(await resposta.json()).toMatchObject({
    type: 'markdown',
    title: 'Derivação',
    created: true,
  });
  const { rows } = await db.$client.execute('SELECT path, body FROM materials');
  expect({ ...rows[0] }).toEqual({ path: 'Derivação.md', body: '# Título\n\ntexto\n' });
  // O mesmo texto, com o outro fim de linha, é o mesmo material.
  const igual = await POST(pedido('Derivação.md', '# Título\n\ntexto\n'));
  expect(await igual.json()).toMatchObject({ created: false });
  expect(await recusa(pedido('Derivação.md', 'outro'))).toEqual([409, 'texto_diferente']);
});

test('.md com pasta no nome: guarda com ela; caminho para fora é recusado', async () => {
  await POST(pedido('calculo/limites.md', 'texto'));
  const { rows } = await db.$client.execute('SELECT path FROM materials');
  expect(rows[0]?.['path']).toBe('calculo/limites.md');
  expect(await recusa(pedido('../fora.md', 'texto'))).toEqual([400, 'nome_invalido']);
});

test.each([
  ['.md que não é UTF-8', 'a.md', new Uint8Array([0x63, 0xe7, 0xe3, 0x6f]), 400, 'texto_invalido'],
  ['.json que não é JSON', 'a.json', 'nada', 400, 'json_invalido'],
  ['arquivo vazio', 'a.md', ' \n', 400, 'arquivo_vazio'],
  ['outra extensão', 'a.pdf', 'x', 415, 'extensao_invalida'],
  ['arquivo acima de 4 MB', 'a.md', 'x'.repeat(4 * 1024 * 1024 + 1), 413, 'pedido_grande'],
  ['arquivo muito acima', 'a.md', 'x'.repeat(5 * 1024 * 1024), 413, 'pedido_grande'],
])('recusa %s', async (_nome, nome, conteudo, status, esperado) => {
  expect(await recusa(pedido(nome, conteudo))).toEqual([status, esperado]);
  expect(await contar('materials')).toBe(0);
});

test('recusa outra origem, falta do cabeçalho e corpo que não é formulário', async () => {
  expect(await recusa(pedido('a.md', 'x', { Origin: 'https://outro.example' }))).toEqual([
    403,
    'origem_recusada',
  ]);
  expect(await recusa(pedido('a.md', 'x', { 'x-atelie-import': '' }))).toEqual([
    403,
    'cabecalho_ausente',
  ]);
  const solto = new Request('http://localhost/api/import', {
    method: 'POST',
    headers: { 'x-atelie-import': '1' },
    body: 'texto',
  });
  expect(await recusa(solto)).toEqual([415, 'tipo_invalido']);
  expect(await contar('materials')).toBe(0);
});

test('recusa dois arquivos ou outro campo', async () => {
  for (const campos of [['file', 'file'], ['outro']]) {
    const formulario = new FormData();
    for (const campo of campos) formulario.append(campo, new File(['x'], 'a.md'));
    const request = new Request('http://localhost/api/import', {
      method: 'POST',
      headers: { 'x-atelie-import': '1' },
      body: formulario,
    });
    expect(await recusa(request)).toEqual([400, 'entrada_invalida']);
  }
});

test('caractere nulo em .md ou .json é recusado, sem cortar o texto', async () => {
  expect(await recusa(pedido('apostila.md', 'começo\0fim'))).toEqual([400, 'texto_invalido']);
  const arquivo = JSON.parse(CONTEUDO) as { items: { prompt: string }[] };
  const [item] = arquivo.items;
  if (item !== undefined) item.prompt = 'antes\0depois';
  expect(await recusa(pedido('calculo.json', JSON.stringify(arquivo)))).toEqual([
    422,
    'arquivo_recusado',
  ]);
  expect(await contar('materials')).toBe(0);
  expect(await contar('items')).toBe(0);
});

test('outra importação do mesmo arquivo novo passa na frente: conflito, e não erro', async () => {
  // Um material citado por nome: os dois pedidos tentam criá-lo.
  const arquivo = JSON.parse(CONTEUDO) as { skills: { source?: unknown }[] };
  const [oficio] = arquivo.skills;
  if (oficio !== undefined) oficio.source = { material: 'livro.pdf' };
  const corpo = JSON.stringify(arquivo);

  // Roda a outra importação logo antes do lote que grava, sem depender de sorte. A
  // gravação é o único lote que começa pela guarda (`db.run`).
  const batch = db.batch.bind(db) as (...args: unknown[]) => Promise<never>;
  let outra: number | undefined;
  let entrou = false;
  vi.spyOn(db, 'batch').mockImplementation((async (...args: unknown[]) => {
    const [first] = args[0] as object[];
    if (!entrou && first?.constructor.name === 'SQLiteRaw') {
      entrou = true;
      outra = (await POST(pedido('calculo.json', corpo))).status;
    }
    return batch(...args);
  }) as never);

  expect(await recusa(pedido('calculo.json', corpo))).toEqual([409, 'conflito']);
  expect(outra).toBe(200);
});

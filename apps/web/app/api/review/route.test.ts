import type { Db } from '@atelie/db';
import { baseRows, insertRow } from '@atelie/db/testing';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { AGORA, bancoComSeed, codigo, pedidoJson } from '../../../lib/banco-de-teste';

let db: Db;
vi.mock('../../../lib/banco', () => ({ abrirBanco: () => Promise.resolve(db) }));

import { GET as getRound } from '../round/route';
import { POST } from './route';

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ['Date'], now: new Date(AGORA) });
  db = await bancoComSeed();
});
afterEach(() => {
  db.$client.close();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

const REDES2 = 'SEEDRED0200000000000000000';
const ME = 'SEEDCAL0400000000000000I03'; // múltipla escolha, certa: 1
const ABERTA = 'SEEDCAL0400000000000000I04';
const resposta = (outros: Record<string, unknown> = {}) => ({
  id: '01KTENTATV0000000000000001',
  item_id: ME,
  mode: 'sessao',
  answer_ms: 20_000,
  choices: [1],
  ...outros,
});
const enviar = (corpo: unknown, cabecalhos?: Record<string, string>) =>
  POST(pedidoJson('/api/review', 'POST', corpo, cabecalhos));
const contar = async () =>
  (await db.$client.execute('SELECT count(*) AS n FROM review_logs')).rows[0]?.['n'];

test('grava, devolve o resultado e, no reenvio, devolve o mesmo sem gravar', async () => {
  const antes = Number(await contar());
  const primeira = await enviar(resposta());
  expect(primeira.status).toBe(200);
  const corpo: unknown = await primeira.json();
  expect(corpo).toEqual({
    id: '01KTENTATV0000000000000001',
    correct: true,
    awaitingGrade: false,
    proofsEarned: [],
    unlocked: [],
    dominated: false,
    xpGained: 10,
    nextDueAt: expect.stringMatching(/Z$/),
    streak: { current: 7, best: 14, activeToday: true },
  });
  expect(await (await enviar(resposta())).json()).toEqual(corpo);
  expect(await contar()).toBe(antes + 1);

  const outra = await enviar(resposta({ choices: [2] }));
  expect([outra.status, await codigo(outra)]).toEqual([409, 'tentativa_diferente']);
});

test('todos os campos do pedido chegam à linha gravada', async () => {
  const ESCRITO = 'SEEDCAL0400000000000000I09'; // cartão dissertativo
  const sessao = '01KSESSA000000000000000001';
  const corpo = resposta({
    item_id: ESCRITO,
    mode: 'retoque',
    choices: undefined,
    grade: 3,
    timed: true,
    response: 'um texto',
    session_id: sessao,
  });
  expect((await enviar(corpo)).status).toBe(200);
  const vista = resposta({ id: '01KTENTATV0000000000000002', viewed_solution: true });
  expect(await (await enviar(vista)).json()).toMatchObject({ correct: false, xpGained: 0 });
  const { rows } = await db.$client.execute(
    `SELECT mode, timed, grade, response, session_id, viewed_solution, correct
     FROM review_logs WHERE id LIKE '01KTENTATV%' ORDER BY id`,
  );
  expect(rows.map((linha) => Object.values(linha))).toEqual([
    ['retoque', 1, 3, 'um texto', sessao, 0, 1],
    ['sessao', 0, null, '[1]', null, 1, 0],
  ]);
});

test('resposta depois de um dia é aceita, anotada como 24 h, e o reenvio é o mesmo', async () => {
  const corpo = resposta({ answer_ms: 200_000_000 });
  expect((await enviar(corpo)).status).toBe(200);
  expect((await enviar(corpo)).status).toBe(200);
  const { rows } = await db.$client.execute(
    "SELECT answer_ms FROM review_logs WHERE id = '01KTENTATV0000000000000001'",
  );
  expect(rows.map((linha) => linha['answer_ms'])).toEqual([86_400_000]);
});

describe('recusa sem gravar', () => {
  test.each<[nome: string, corpo: unknown, status: number, code: string]>([
    ['campo desconhecido', resposta({ attempt: 1 }), 400, 'campo_desconhecido'],
    ['ID que não é ULID', resposta({ id: 'TENTATIVA-1' }), 400, 'entrada_invalida'],
    ['ID com letra fora do ULID', resposta({ id: 'U'.repeat(26) }), 400, 'entrada_invalida'],
    ['modo inventado', resposta({ mode: 'treino' }), 400, 'entrada_invalida'],
    ['tempo negativo', resposta({ answer_ms: -1 }), 400, 'entrada_invalida'],
    ['tempo quebrado', resposta({ answer_ms: 1.5 }), 400, 'entrada_invalida'],
    ['escolha fora de 0 a 3', resposta({ choices: [4] }), 400, 'entrada_invalida'],
    ['4 escolhas', resposta({ choices: [0, 1, 2, 3] }), 400, 'entrada_invalida'],
    ['nota 5', resposta({ grade: 5 }), 400, 'entrada_invalida'],
    ['nulo no lugar de ausente', resposta({ grade: null }), 400, 'entrada_invalida'],
    ['raciocínio longo', resposta({ reasoning: 'x'.repeat(5_001) }), 400, 'entrada_invalida'],
    ['texto longo', resposta({ response: 'x'.repeat(10_001) }), 400, 'entrada_invalida'],
    ['corpo gigante', resposta({ response: 'x'.repeat(300_000) }), 413, 'pedido_grande'],
    ['duas escolhas em múltipla escolha', resposta({ choices: [0, 1] }), 400, 'campos_do_item'],
    ['item inexistente', resposta({ item_id: 'Z'.repeat(26) }), 404, 'item_inexistente'],
    ['lista no lugar do objeto', [resposta()], 400, 'entrada_invalida'],
  ])('%s', async (_nome, corpo, status, code) => {
    const antes = await contar();
    const recusada = await enviar(corpo);
    expect([recusada.status, await codigo(recusada)]).toEqual([status, code]);
    expect(await contar()).toBe(antes);
  });

  test.each(['response', 'followup_answer', 'reasoning'])(
    'caractere nulo e surrogate solto em %s',
    async (campo) => {
      const antes = await contar();
      for (const ruim of ['a\0b', 'a\uD83D', '\uDE00b']) {
        const recusada = await enviar(resposta({ [campo]: ruim }));
        expect([recusada.status, await codigo(recusada)]).toEqual([400, 'entrada_invalida']);
      }
      expect(await contar()).toBe(antes);
    },
  );

  test('texto com emoji: o reenvio é reconhecido', async () => {
    const corpo = resposta({
      item_id: ABERTA,
      choices: undefined,
      correct: true,
      response: 'ok 😀',
      reasoning: 'linha 1\nlinha 2 ✅',
    });
    const primeira: unknown = await (await enviar(corpo)).json();
    const segunda = await enviar(corpo);
    expect(segunda.status).toBe(200);
    expect(await segunda.json()).toEqual(primeira);
  });

  test('outro site, com ou sem Sec-Fetch-Site; e o texto no limite passa', async () => {
    const antes = Number(await contar());
    const fora = { Origin: 'https://outro.example' };
    expect((await enviar(resposta(), fora)).status).toBe(403);
    expect((await enviar(resposta(), { ...fora, 'Sec-Fetch-Site': 'cross-site' })).status).toBe(
      403,
    );
    expect(await contar()).toBe(antes);
    const longa = resposta({
      item_id: ABERTA,
      choices: undefined,
      correct: true,
      response: 'ã'.repeat(10_000),
    });
    expect((await enviar(longa)).status).toBe(200);
  });
});

describe('/api/round', () => {
  const pedir = (busca: string) => getRound(new Request(`http://localhost/api/round${busca}`));

  test('dois pedidos dão a mesma rodada; depois de responder, vem o resto dela', async () => {
    const categorias = [
      'rotineira',
      'rotineira',
      'nao_rotineira',
      'nao_rotineira',
      'transferencia',
    ];
    for (const [i, category] of categorias.entries()) {
      await insertRow(db.$client, 'items', {
        ...baseRows.items,
        id: `PROBLEMA${i}`.padEnd(26, '0'),
        skill_id: REDES2,
        kind: 'aberta',
        options_json: null,
        dimension: 'problemas',
        category,
      });
    }
    type Rodada = { roundId: string; itemIds: string[]; answered: number };
    const rodada = (await (await pedir(`?skill=${REDES2}`)).json()) as Rodada;
    expect(rodada.itemIds).toHaveLength(5);
    expect(await (await pedir(`?skill=${REDES2}`)).json()).toEqual(rodada);

    const dada = await enviar(
      resposta({
        item_id: rodada.itemIds[0],
        choices: undefined,
        correct: true,
        round_id: rodada.roundId,
      }),
    );
    expect(dada.status).toBe(200);
    expect(await (await pedir(`?skill=${REDES2}`)).json()).toMatchObject({
      roundId: rodada.roundId,
      answered: 1,
      itemIds: rodada.itemIds.slice(1),
    });
  });

  test('sem rodada possível, traz o motivo; Ofício inexistente é 404', async () => {
    expect(await (await pedir(`?skill=${REDES2}`)).json()).toMatchObject({
      roundId: null,
      itemIds: [],
      reason: [expect.stringContaining('faltam problemas inéditos')],
    });
    expect((await pedir(`?skill=${'Z'.repeat(26)}`)).status).toBe(404);
    expect((await pedir('')).status).toBe(400);
  });
});

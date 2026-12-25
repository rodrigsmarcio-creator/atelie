import type { Db } from '@atelie/db';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { AGORA, bancoComSeed, codigo, pedidoJson } from '../../../lib/banco-de-teste';

let db: Db;
vi.mock('../../../lib/banco', () => ({ abrirBanco: () => Promise.resolve(db) }));

import { POST as postReview } from '../review/route';
import { POST } from './route';

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ['Date'], now: new Date(AGORA) });
  db = await bancoComSeed();
});
afterEach(() => {
  db.$client.close();
  vi.useRealTimers();
});

const ME = 'SEEDCAL0400000000000000I03'; // múltipla escolha, certa: 1
const ABERTA = 'SEEDCAL0400000000000000I04';
// 23h50 de 15/12 e 00h05 de 16/12 em São Paulo.
const ABERTA_AS = '2026-12-16T02:50:00.000Z';
const ENVIADA_AS = '2026-12-16T03:05:00.000Z';

type Abertura = { id: string; itemId: string; openedAt: string };
const abrir = (corpo: unknown, cabecalhos?: Record<string, string>) =>
  POST(pedidoJson('/api/openings', 'POST', corpo, cabecalhos));
async function abertura(itemId = ME): Promise<Abertura> {
  const resposta = await abrir({ item_id: itemId });
  expect(resposta.status).toBe(200);
  return (await resposta.json()) as Abertura;
}
const responder = (outros: Record<string, unknown> = {}) =>
  postReview(
    pedidoJson('/api/review', 'POST', {
      id: '01KTENTATV0000000000000001',
      item_id: ME,
      mode: 'sessao',
      answer_ms: 20_000,
      choices: [1],
      ...outros,
    }),
  );
const contar = async (tabela: string) =>
  Number((await db.$client.execute(`SELECT count(*) AS n FROM ${tabela}`)).rows[0]?.['n']);

test('aberta às 23h50 e respondida às 00h05: a tentativa guarda as duas horas', async () => {
  vi.setSystemTime(new Date(ABERTA_AS));
  const aberta = await abertura();
  expect(aberta).toEqual({
    id: expect.stringMatching(/^[0-9A-Z]{26}$/),
    itemId: ME,
    openedAt: ABERTA_AS,
  });
  vi.setSystemTime(new Date(ENVIADA_AS));
  expect((await responder({ opening_id: aberta.id })).status).toBe(200);
  const { rows } = await db.$client.execute(
    "SELECT opening_id, opened_at, reviewed_at FROM review_logs WHERE id = '01KTENTATV0000000000000001'",
  );
  expect(rows.map((linha) => Object.values(linha))).toEqual([[aberta.id, ABERTA_AS, ENVIADA_AS]]);
});

test('aberta às 23h50 de 16/12 e respondida às 00h05: a ofensiva mantém o dia 16', async () => {
  // O seed tem tentativas até 15/12; sem a abertura, o dia 16 ficaria vazio.
  const aberta16 = '2026-12-17T02:50:00.000Z';
  const enviada17 = '2026-12-17T03:05:00.000Z';
  vi.setSystemTime(new Date(aberta16));
  const aberta = await abertura();
  vi.setSystemTime(new Date(enviada17));
  const resposta = await responder({ opening_id: aberta.id });
  expect(resposta.status).toBe(200);
  const { nextDueAt, streak } = (await resposta.json()) as {
    nextDueAt: string;
    streak: unknown;
  };
  expect(streak).toEqual({ current: 8, best: 14, activeToday: false });
  expect(Date.parse(nextDueAt)).toBeGreaterThan(Date.parse(enviada17));
  const { rows } = await db.$client.execute({
    sql: 'SELECT due_at, last_review_at FROM memory_states WHERE item_id = ?',
    args: [ME],
  });
  expect(rows.map((linha) => Object.values(linha))).toEqual([[nextDueAt, aberta16]]);
});

test('sem abertura vale o envio, como antes', async () => {
  expect((await responder()).status).toBe(200);
  const { rows } = await db.$client.execute(
    "SELECT opening_id, opened_at FROM review_logs WHERE id = '01KTENTATV0000000000000001'",
  );
  expect(rows.map((linha) => Object.values(linha))).toEqual([[null, null]]);
});

test('o reenvio com a mesma abertura devolve o mesmo, sem gravar outra linha', async () => {
  const aberta = await abertura();
  const primeira: unknown = await (await responder({ opening_id: aberta.id })).json();
  const antes = await contar('review_logs');
  const segunda = await responder({ opening_id: aberta.id });
  expect(segunda.status).toBe(200);
  expect(await segunda.json()).toEqual(primeira);
  expect(await contar('review_logs')).toBe(antes);
  const outra = await abertura();
  const diferente = await responder({ opening_id: outra.id });
  expect([diferente.status, await codigo(diferente)]).toEqual([409, 'tentativa_diferente']);
});

describe('abertura que não vale: 409, sem gravar', () => {
  test.each<[string, () => Promise<string>]>([
    ['inventada', () => Promise.resolve('01KABERTURA000000000000000')],
    ['de outro item', async () => (await abertura(ABERTA)).id],
    [
      'já usada',
      async () => {
        const { id } = await abertura();
        await responder({ id: '01KTENTATV0000000000000009', opening_id: id });
        return id;
      },
    ],
  ])('%s', async (_nome, preparar) => {
    const id = await preparar();
    const antes = await contar('review_logs');
    const recusada = await responder({ opening_id: id });
    const { error } = (await recusada.json()) as { error: { code: string; message: string } };
    expect([recusada.status, error.code]).toEqual([409, 'abertura_invalida']);
    expect(error.message).toMatch(/envie a resposta sem a abertura ou abra a questão de novo/);
    expect(await contar('review_logs')).toBe(antes);
  });

  test('o app reenvia sem a abertura, com o mesmo id, e grava', async () => {
    const recusada = await responder({ opening_id: '01KABERTURA000000000000000' });
    expect(recusada.status).toBe(409);
    expect((await responder()).status).toBe(200);
  });

  test('duas respostas com a mesma abertura ao mesmo tempo: uma grava, a outra é 409', async () => {
    const { id } = await abertura();
    const respostas = await Promise.all([
      responder({ opening_id: id }),
      responder({ id: '01KTENTATV0000000000000002', choices: [0], opening_id: id }),
    ]);
    const estados = await Promise.all(
      respostas.map(async (r) => (r.status === 200 ? '200' : `${r.status} ${await codigo(r)}`)),
    );
    expect(estados.sort()).toEqual(['200', '409 abertura_invalida']);
  });
});

describe('recusas de POST /api/openings, sem gravar', () => {
  test.each<[string, unknown, Record<string, string>, number, string]>([
    ['item inexistente', { item_id: 'Z'.repeat(26) }, {}, 404, 'item_inexistente'],
    ['campo desconhecido', { item_id: ME, opened_at: ABERTA_AS }, {}, 400, 'campo_desconhecido'],
    ['ID que não é ULID', { item_id: 'item-1' }, {}, 400, 'entrada_invalida'],
    ['outro site', { item_id: ME }, { Origin: 'https://outro.example' }, 403, 'origem_recusada'],
    ['host desconhecido', { item_id: ME }, { Host: 'evil.example' }, 403, 'host_recusado'],
    ['tipo errado', { item_id: ME }, { 'Content-Type': 'text/plain' }, 415, 'tipo_invalido'],
  ])('%s', async (_nome, corpo, cabecalhos, status, code) => {
    const recusada = await abrir(corpo, cabecalhos);
    expect([recusada.status, await codigo(recusada)]).toEqual([status, code]);
    expect(await contar('item_openings')).toBe(0);
  });

  test('item arquivado', async () => {
    await db.$client.execute({
      sql: 'UPDATE items SET archived_at = ? WHERE id = ?',
      args: [AGORA, ME],
    });
    const recusada = await abrir({ item_id: ME });
    expect([recusada.status, await codigo(recusada)]).toEqual([409, 'item_arquivado']);
    expect(await contar('item_openings')).toBe(0);
  });

  test('abrir de novo a mesma questão é outra abertura', async () => {
    const primeira = await abertura();
    const segunda = await abertura();
    expect(segunda.id).not.toBe(primeira.id);
    expect(await contar('item_openings')).toBe(2);
  });
});

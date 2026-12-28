import { isFreePracticeItem } from '@atelie/core';
import { getStateSnapshot, type Db } from '@atelie/db';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { AGORA, bancoComSeed, codigo, pedidoJson } from '../../../lib/banco-de-teste';

let db: Db;
vi.mock('../../../lib/banco', () => ({ abrirBanco: () => Promise.resolve(db) }));

import { GET as getProgress } from '../progress/route';
import { POST as postReview } from '../review/route';
import { GET } from './route';

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ['Date'], now: new Date(AGORA) });
  db = await bancoComSeed();
});
afterEach(() => {
  db.$client.close();
  vi.useRealTimers();
});

const pedir = (busca = '') => GET(new Request(`http://localhost/api/practice${busca}`));

test('com a sessão do seed por fazer, a prática livre não aparece', async () => {
  for (const busca of ['', '?mode=curta']) {
    const resposta = await pedir(busca);
    expect(resposta.status).toBe(200);
    expect(await resposta.json()).toEqual({
      available: false,
      items: [],
      reason: ['a sessão de hoje ainda tem o que fazer'],
    });
  }
});

test('modo errado ou parâmetro desconhecido é 400', async () => {
  for (const [busca, code] of [
    ['?mode=longa', 'entrada_invalida'],
    ['?outro=1', 'campo_desconhecido'],
  ]) {
    const resposta = await pedir(busca);
    expect([resposta.status, await codigo(resposta)]).toEqual([400, code]);
  }
});

test('a resposta de prática livre grava sem XP e não muda o XP do Painel', async () => {
  const state = await getStateSnapshot(db, AGORA, 'America/Sao_Paulo');
  const item = state.memory.find(
    (m) =>
      m.kind === 'aberta' && m.dimension !== 'explicacao' && isFreePracticeItem(state, m.itemId),
  );
  if (item === undefined) throw new Error('o seed não tem item aberto para a prática livre');
  const antes: unknown = await (
    await getProgress(new Request('http://localhost/api/progress'))
  ).json();
  const corpo = {
    id: '01KTPRAT000000000000000001',
    item_id: item.itemId,
    mode: 'sessao',
    answer_ms: 20_000,
    correct: true,
    free_practice: true,
  };
  const resposta = await postReview(pedidoJson('/api/review', 'POST', corpo));
  expect(resposta.status).toBe(200);
  expect(await resposta.json()).toMatchObject({ xpGained: 0, proofsEarned: [] });
  expect(await (await getProgress(new Request('http://localhost/api/progress'))).json()).toEqual(
    antes,
  );

  const inedito = state.memory.find(
    (m) => m.kind === 'aberta' && !state.attempts.some((a) => a.itemId === m.itemId),
  );
  const recusa = await postReview(
    pedidoJson('/api/review', 'POST', {
      ...corpo,
      id: '01KTPRAT000000000000000002',
      item_id: inedito?.itemId,
    }),
  );
  expect([recusa.status, await codigo(recusa)]).toEqual([409, 'fora_da_pratica_livre']);
});

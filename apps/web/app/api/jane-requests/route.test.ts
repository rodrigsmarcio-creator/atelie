import type { Db } from '@atelie/db';
import { insertRow } from '@atelie/db/testing';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { AGORA, bancoComSeed, codigo } from '../../../lib/banco-de-teste';

let db: Db;
vi.mock('../../../lib/banco', () => ({ abrirBanco: () => Promise.resolve(db) }));

import { GET } from './route';

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ['Date'], now: new Date(AGORA) });
  db = await bancoComSeed();
});
afterEach(() => {
  db.$client.close();
  vi.useRealTimers();
});

// No seed, Compreensão conceitual e Autonomia provadas; nenhum item de Fluência, de problemas
// nem de Explicação. Sem a Explicação a provar, o que falta fica todo parado: o Ofício aguarda.
const CAL2 = 'SEEDCAL0200000000000000000';
const MATERIA_CAL = 'SEEDCAL0000000000000000000';

type Aviso = { kind: string; skillId: string | null; count: number | null; text: string };
async function avisos(): Promise<Aviso[]> {
  const resposta = await GET(new Request('http://localhost/api/jane-requests'));
  expect(resposta.status).toBe(200);
  return ((await resposta.json()) as { requests: Aviso[] }).requests;
}
const resumo = async () => (await avisos()).map(({ kind, skillId }) => `${kind} ${skillId}`);

const naoSeAplica = (skillId: string, dimensoes: string[]) =>
  db.$client.execute({
    sql: 'UPDATE skills SET not_applicable_json = ? WHERE id = ?',
    args: [JSON.stringify(dimensoes), skillId],
  });
const explicacaoSemNota = () =>
  insertRow(db.$client, 'review_logs', {
    id: '01KJANE0000000000000000001',
    item_id: 'SEEDCAL0100000000000000I22',
    skill_id: 'SEEDCAL0100000000000000000',
    reviewed_at: '2026-12-14T15:00:00.000Z',
    mode: 'sessao',
    correct: 0,
    answer_ms: 60_000,
    response: 'Texto de teste.',
    created_at: '2026-12-14T15:00:00.000Z',
  });
const contar = async (tabela: string) =>
  Number((await db.$client.execute(`SELECT count(*) AS n FROM ${tabela}`)).rows[0]?.['n']);

describe('GET /api/jane-requests', () => {
  test('sem pendência: lista vazia', async () => {
    expect(await avisos()).toEqual([]);
  });

  test('só problemas', async () => {
    await naoSeAplica(CAL2, ['explicacao', 'fluencia']);
    expect(await resumo()).toEqual([`problemas ${CAL2}`]);
  });

  test('só Explicações, com a contagem', async () => {
    await explicacaoSemNota();
    expect(await avisos()).toMatchObject([
      { kind: 'explicacoes', skillId: null, count: 1, text: '1 Explicação esperando avaliação' },
    ]);
  });

  test('os dois: Explicações primeiro', async () => {
    await explicacaoSemNota();
    await naoSeAplica(CAL2, ['explicacao', 'fluencia']);
    expect(await resumo()).toEqual(['explicacoes null', `problemas ${CAL2}`]);
  });

  test('Fluência sem exercícios também é aviso (D-121)', async () => {
    await naoSeAplica(CAL2, ['explicacao', 'problemas']);
    expect(await resumo()).toEqual([`fluencia ${CAL2}`]);
  });

  test('Ofício com duas causas dá dois avisos', async () => {
    await naoSeAplica(CAL2, ['explicacao']);
    expect(await resumo()).toEqual([`fluencia ${CAL2}`, `problemas ${CAL2}`]);
  });

  test('não grava plano', async () => {
    await naoSeAplica(CAL2, ['explicacao']);
    await avisos();
    expect(await contar('plans')).toBe(0);
  });

  test('matéria arquivada: o Ofício não avisa, a Explicação dela conta', async () => {
    await naoSeAplica(CAL2, ['explicacao']);
    await explicacaoSemNota();
    await db.$client.execute({
      sql: 'UPDATE subjects SET archived_at = ? WHERE id = ?',
      args: [AGORA, MATERIA_CAL],
    });
    expect(await resumo()).toEqual(['explicacoes null']);
  });

  test('busca com parâmetro é 400; host desconhecido é 403', async () => {
    expect(await codigo(await GET(new Request('http://localhost/api/jane-requests?x=1')))).toBe(
      'campo_desconhecido',
    );
    const outroHost = new Request('http://localhost/api/jane-requests', {
      headers: { Host: 'evil.example' },
    });
    const recusada = await GET(outroHost);
    expect([recusada.status, await codigo(recusada)]).toEqual([403, 'host_recusado']);
  });
});

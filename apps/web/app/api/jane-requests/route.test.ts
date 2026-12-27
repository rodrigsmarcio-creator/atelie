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

// No seed, CAL2 tem Compreensão conceitual e Autonomia provadas e nenhum item de Fluência, de
// problemas nem de Explicação. Fica no bloco 2, mas pede conteúdo (D-136); sem a Explicação a
// provar, o que falta fica todo parado: o Ofício aguarda. Ao todo, 5 Ofícios pedem conteúdo.
const CAL2 = 'SEEDCAL0200000000000000000';
const MATERIA_CAL = 'SEEDCAL0000000000000000000';

type Aviso = { kind: string; skillId?: string; waiting?: boolean; count?: number; text: string };
async function ler(): Promise<{ requests: Aviso[]; prompt: string | null }> {
  const resposta = await GET(new Request('http://localhost/api/jane-requests'));
  expect(resposta.status).toBe(200);
  return (await resposta.json()) as { requests: Aviso[]; prompt: string | null };
}
const avisos = async () => (await ler()).requests;
const resumo = async () =>
  (await avisos()).map(({ kind, skillId }) =>
    skillId === undefined ? kind : `${kind} ${skillId}`,
  );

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
const arquivar = (materia?: string) =>
  db.$client.execute({
    sql: `UPDATE subjects SET archived_at = ?${materia === undefined ? '' : ' WHERE id = ?'}`,
    args: materia === undefined ? [AGORA] : [AGORA, materia],
  });

describe('GET /api/jane-requests', () => {
  test('sem pendência: lista vazia e prompt null', async () => {
    await arquivar();
    expect(await ler()).toEqual({ requests: [], prompt: null });
  });

  test('só Explicações, com a contagem e o texto para colar no Duet', async () => {
    await arquivar();
    await explicacaoSemNota();
    const { requests, prompt } = await ler();
    expect(requests).toMatchObject([
      { kind: 'explicacoes', count: 1, text: '1 Explicação esperando avaliação' },
    ]);
    expect(prompt).toContain('Jane, no Ateliê:\n- avalie a Explicação esperando nota;');
  });

  test('um aviso por Ofício que pede conteúdo, mesmo no bloco 2', async () => {
    const lista = await avisos();
    expect(lista).toHaveLength(5);
    expect(lista[0]).toMatchObject({ kind: 'conteudo', skillId: CAL2, waiting: false });
  });

  test('Explicações primeiro, depois o aguardando', async () => {
    await explicacaoSemNota();
    await naoSeAplica(CAL2, ['explicacao', 'fluencia']);
    const lista = await avisos();
    expect((await resumo()).slice(0, 2)).toEqual(['explicacoes', `conteudo ${CAL2}`]);
    expect(lista[1]).toMatchObject({ waiting: true });
    expect(lista[1]?.text).toContain('(aguardando): faltam problemas inéditos');
  });

  test('não grava plano', async () => {
    await naoSeAplica(CAL2, ['explicacao']);
    await avisos();
    expect(await contar('plans')).toBe(0);
  });

  test('matéria arquivada: o Ofício não avisa, a Explicação dela conta', async () => {
    await naoSeAplica(CAL2, ['explicacao']);
    await explicacaoSemNota();
    await arquivar(MATERIA_CAL);
    const lista = await resumo();
    expect(lista[0]).toBe('explicacoes');
    expect(lista.some((linha) => linha.includes('SEEDCAL'))).toBe(false);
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

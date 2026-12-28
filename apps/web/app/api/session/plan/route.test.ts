import type { Db } from '@atelie/db';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { AGORA, bancoComSeed, codigo, pedidoJson } from '../../../../lib/banco-de-teste';

let db: Db;
vi.mock('../../../../lib/banco', () => ({ abrirBanco: () => Promise.resolve(db) }));

import { GET } from '../route';
import { DELETE, PUT } from './route';

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ['Date'], now: new Date(AGORA) });
  db = await bancoComSeed();
});
afterEach(() => {
  db.$client.close();
  vi.useRealTimers();
});

interface Sessao {
  planId: string;
  plan: { source: string; minutes: number; reason: string[] };
  notices: { subjectId: string | null; text: string }[];
  recommended: { minutes: number };
  chosen: unknown;
  options: { subjects: { subjectId: string; archived: boolean }[] };
}

const escolher = (corpo: unknown, cabecalhos?: Record<string, string>) =>
  PUT(pedidoJson('/api/session/plan', 'PUT', corpo, cabecalhos));
const ler = async (modo = 'completa') =>
  (await (await GET(new Request(`http://localhost/api/session?mode=${modo}`))).json()) as Sessao;
const escolhaGravada = async () =>
  (await db.$client.execute("SELECT value_json FROM settings WHERE key = 'plano_do_dia'")).rows;
const materias = async () =>
  (await db.$client.execute('SELECT id FROM subjects ORDER BY name')).rows.map((l) => String(l.id));

test('com plano: o PUT e o GET dão a mesma sessão e o mesmo planId, e recarregar é igual', async () => {
  const resposta = await escolher({ mode: 'completa', minutes: 30 });
  expect(resposta.status).toBe(200);
  const guardada = (await resposta.json()) as Sessao;
  expect(guardada.chosen).toEqual({ mode: 'completa', minutes: 30 });
  expect(guardada.plan).toMatchObject({ source: 'personalizado', minutes: 30 });
  expect(await ler()).toEqual(guardada);
  expect(await ler()).toEqual(guardada);
});

test('o mode da busca diferente da escolha: a escolha vale, só o recomendado muda', async () => {
  const guardada = (await (await escolher({ mode: 'completa', minutes: 30 })).json()) as Sessao;
  const curta = await ler('curta');
  expect(curta.planId).toBe(guardada.planId);
  expect(curta.chosen).toEqual(guardada.chosen);
  expect(curta.plan).toEqual(guardada.plan);
  expect(curta.recommended.minutes).not.toBe(guardada.recommended.minutes);
});

test('trocar no mesmo dia: vale o segundo PUT', async () => {
  await escolher({ minutes: 30 });
  await escolher({ mode: 'curta', minutes: 20 });
  expect(await escolhaGravada()).toHaveLength(1);
  expect((await ler()).chosen).toEqual({ mode: 'curta', minutes: 20 });
});

test('plano estranho é ajustado, não recusado: minutos negativos e matéria arquivada', async () => {
  const [arquivada] = await materias();
  await db.$client.execute({
    sql: 'UPDATE subjects SET archived_at = ? WHERE id = ?',
    args: [AGORA, arquivada ?? ''],
  });
  const resposta = await escolher({
    minutes: -10,
    subjects: [{ subjectId: arquivada }, { subjectId: 'nao-existe', minutes: 99999 }],
    methods: { leitura: 99999, exercicios: 2.5 },
  });
  expect(resposta.status).toBe(200);
  const sessao = (await resposta.json()) as Sessao;
  // A matéria vai pelo `subjectId`; a tela põe o nome (D-138).
  expect(sessao.notices).toContainEqual({ subjectId: arquivada, text: 'arquivada, sai do plano' });
  expect(sessao.notices).toContainEqual({
    subjectId: 'nao-existe',
    text: 'não existe, sai do plano',
  });
  expect(sessao.plan.reason.join(' ')).toContain('teto');
  expect(sessao.plan.minutes).toBe(240);
  expect(sessao.options.subjects).toContainEqual({
    subjectId: arquivada,
    name: expect.any(String) as string,
    archived: true,
  });
  expect(await escolhaGravada()).toHaveLength(1);
});

test('"Começar" com só o modo ou {} não apaga a escolha (D-139)', async () => {
  await escolher({ minutes: 30 });
  const vazio = await escolher({});
  expect(vazio.status).toBe(200);
  expect(((await vazio.json()) as Sessao).chosen).toEqual({ minutes: 30 });
  const curta = (await (await escolher({ mode: 'curta' })).json()) as Sessao;
  expect(curta.chosen).toEqual({ mode: 'curta', minutes: 30 });
  expect(await escolhaGravada()).toHaveLength(1);
});

test('sem escolha, só o modo não grava, e o GET da Curta dá a Curta', async () => {
  const curta = await ler('curta');
  const resposta = await escolher({ mode: 'curta' });
  expect(((await resposta.json()) as Sessao).chosen).toBeNull();
  expect(await escolhaGravada()).toHaveLength(0);
  expect(await ler('curta')).toEqual(curta);
});

const apagar = (busca = '?mode=curta', cabecalhos?: Record<string, string>) =>
  DELETE(
    new Request(`http://localhost/api/session/plan${busca}`, {
      method: 'DELETE',
      ...(cabecalhos === undefined ? {} : { headers: cabecalhos }),
    }),
  );

test('DELETE apaga a escolha e dá o GET do modo; repetido, 200 igual', async () => {
  const curta = await ler('curta');
  await escolher({ minutes: 30 });
  const resposta = await apagar();
  expect(resposta.status).toBe(200);
  expect(await resposta.json()).toEqual(curta);
  expect(await escolhaGravada()).toHaveLength(0);
  const deNovo = await apagar();
  expect([deNovo.status, await deNovo.json()]).toEqual([200, curta]);
});

test('DELETE de outra origem é 403 e sem modo é 400, sem apagar', async () => {
  await escolher({ minutes: 30 });
  const outra = await apagar('?mode=curta', { Origin: 'https://exemplo.com' });
  expect([outra.status, await codigo(outra)]).toEqual([403, 'origem_recusada']);
  const semModo = await apagar('');
  expect([semModo.status, await codigo(semModo)]).toEqual([400, 'entrada_invalida']);
  expect(await escolhaGravada()).toHaveLength(1);
});

test('virada do dia: às 0h10 a escolha das 23h50 não vale mais', async () => {
  vi.setSystemTime(new Date('2026-12-16T02:50:00.000Z')); // 23h50 em São Paulo
  await escolher({ minutes: 30 });
  expect((await ler()).chosen).not.toBeNull();
  vi.setSystemTime(new Date('2026-12-16T03:10:00.000Z')); // 0h10 do dia seguinte
  const sessao = await ler();
  expect(sessao.chosen).toBeNull();
  expect(sessao.plan.source).toBe('recomendado');
  expect(sessao.plan).toEqual(sessao.recommended);
});

test.each([
  ['chave estranha', { minutes: 30, dia: 1 }, 400, 'campo_desconhecido'],
  ['chave estranha nos métodos', { methods: { video: 5 } }, 400, 'campo_desconhecido'],
  ['texto no lugar de número', { minutes: '30' }, 400, 'entrada_invalida'],
  ['modo que não existe', { mode: 'longa' }, 400, 'entrada_invalida'],
  ['matéria sem ID', { subjects: [{ minutes: 5 }] }, 400, 'entrada_invalida'],
  [
    '101 matérias',
    { subjects: Array.from({ length: 101 }, (_, i) => ({ subjectId: `m${i}` })) },
    400,
    'entrada_invalida',
  ],
  [
    'subjectId com 101 caracteres',
    { subjects: [{ subjectId: 'x'.repeat(101) }] },
    400,
    'entrada_invalida',
  ],
  ['número infinito', '{"minutes":1e999}', 400, 'entrada_invalida'],
  ['JSON ruim', '{"minutes":', 400, 'json_invalido'],
])('recusa %s sem gravar nada', async (_nome, corpo, status, erro) => {
  const resposta = await escolher(corpo);
  expect(resposta.status).toBe(status);
  expect(await codigo(resposta)).toBe(erro);
  expect(await escolhaGravada()).toHaveLength(0);
  expect((await db.$client.execute('SELECT 1 FROM plans')).rows).toHaveLength(0);
});

test('no limite, 100 matérias e subjectId de 100 caracteres passam e viram aviso', async () => {
  const longo = 'x'.repeat(100);
  const cem = Array.from({ length: 99 }, (_, i) => ({ subjectId: `m${i}` }));
  const resposta = await escolher({ subjects: [...cem, { subjectId: longo }] });
  expect(resposta.status).toBe(200);
  const sessao = (await resposta.json()) as Sessao;
  expect(sessao.notices).toContainEqual({ subjectId: longo, text: 'não existe, sai do plano' });
  expect(await escolhaGravada()).toHaveLength(1);
});

test('recusa outra origem e outro tipo de conteúdo, sem gravar', async () => {
  const outra = await escolher({ minutes: 30 }, { Origin: 'https://exemplo.com' });
  expect(outra.status).toBe(403);
  expect(await codigo(outra)).toBe('origem_recusada');
  const tipo = await escolher({ minutes: 30 }, { 'Content-Type': 'text/plain' });
  expect(tipo.status).toBe(415);
  expect(await codigo(tipo)).toBe('tipo_invalido');
  expect(await escolhaGravada()).toHaveLength(0);
});

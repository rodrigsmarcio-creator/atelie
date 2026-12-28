import type { Db } from '@atelie/db';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { AGORA, bancoComSeed, codigo, pedidoJson } from '../../../../../lib/banco-de-teste';

let db: Db;
vi.mock('../../../../../lib/banco', () => ({ abrirBanco: () => Promise.resolve(db) }));

import { PUT as putPlan } from '../../../session/plan/route';
import { GET as getSession } from '../../../session/route';
import { GET as getSkills } from '../../route';
import { GET } from './route';

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ['Date'], now: new Date(AGORA) });
  db = await bancoComSeed();
});
afterEach(() => {
  db.$client.close();
  vi.useRealTimers();
});

type Exercicio = { itemId: string; goal: string | null; item: { id: string; prompt: string } };
type Lista = {
  skillId: string;
  inSession: boolean;
  minutes: number;
  learnMinutes: number;
  reason: string[];
  exercises: Exercicio[];
};
type Sessao = {
  blocks: { kind: string; items: { skillId: string; itemIds: string[]; minutes: number }[] }[];
};
type Oficios = { skills: { id: string; status: string; estimatedMinutes: number }[] };

const pedir = (id: string, busca = '') =>
  GET(new Request(`http://localhost/api/skills/${id}/exercises${busca}`), {
    params: Promise.resolve({ id }),
  });
async function ler<T>(resposta: Response): Promise<T> {
  expect(resposta.status).toBe(200);
  return (await resposta.json()) as T;
}
const sessao = async (mode = 'completa') =>
  ler<Sessao>(await getSession(new Request(`http://localhost/api/session?mode=${mode}`)));
const oficios = async () =>
  ler<Oficios>(await getSkills(new Request('http://localhost/api/skills')));
const contar = async () =>
  (
    await db.$client.execute(
      'SELECT (SELECT count(*) FROM plans) + (SELECT count(*) FROM review_logs) AS n',
    )
  ).rows[0]?.n;

describe('GET /api/skills/[id]/exercises', () => {
  test('Ofício do bloco 2: a mesma lista do Painel, com o conteúdo de cada questão', async () => {
    const painel = await sessao();
    const bloco2 = painel.blocks.find(({ kind }) => kind === 'materia_nova')?.items ?? [];
    expect(bloco2.length).toBeGreaterThan(0);
    for (const item of bloco2) {
      const lista = await ler<Lista>(await pedir(item.skillId));
      expect(lista.inSession).toBe(true);
      expect(lista.minutes).toBe(item.minutes);
      expect(lista.exercises.map(({ itemId }) => itemId)).toEqual(item.itemIds);
      for (const { itemId, item: questao } of lista.exercises) {
        expect(questao.id).toBe(itemId);
        expect(questao.prompt.length).toBeGreaterThan(0);
      }
    }
  });

  test('horas depois, sem resposta nova, ainda é a sessão do plano gravado (D-099)', async () => {
    // No seed, o vencido conta por dia e a sessão não muda dentro do dia: este teste guarda que
    // a lista continua a do Painel, mas não distingue a hora do plano da hora do pedido.
    const painel = await sessao();
    const bloco2 = painel.blocks.find(({ kind }) => kind === 'materia_nova')?.items ?? [];
    vi.setSystemTime(new Date(Date.parse(AGORA) + 3 * 3_600_000));
    for (const item of bloco2) {
      const lista = await ler<Lista>(await pedir(item.skillId));
      expect(lista.inSession).toBe(true);
      expect(lista.exercises.map(({ itemId }) => itemId)).toEqual(item.itemIds);
    }
  });

  test('fora do bloco 2: o tempo estimado do Ofício, sem item de outro bloco', async () => {
    const painel = await sessao();
    const usados = new Set(painel.blocks.flatMap(({ items }) => items.flatMap((i) => i.itemIds)));
    const noBloco2 = new Set(
      painel.blocks.find(({ kind }) => kind === 'materia_nova')?.items.map((i) => i.skillId),
    );
    const fora = (await oficios()).skills.filter(
      ({ id, status }) => status !== 'bloqueado' && !noBloco2.has(id),
    );
    expect(fora.length).toBeGreaterThan(0);
    for (const oficio of fora) {
      const lista = await ler<Lista>(await pedir(oficio.id));
      expect(lista.inSession).toBe(false);
      expect(lista.minutes).toBe(oficio.estimatedMinutes);
      expect(lista.exercises.filter(({ itemId }) => usados.has(itemId))).toEqual([]);
    }
  });

  test('só lê: sem plano gravado antes, continua sem plano', async () => {
    const [oficio] = (await oficios()).skills.filter(({ status }) => status !== 'bloqueado');
    const antes = await contar();
    await ler<Lista>(await pedir(oficio?.id ?? ''));
    expect(await contar()).toBe(antes);
  });

  test('Ofício bloqueado e de matéria arquivada são 409', async () => {
    const lista = (await oficios()).skills;
    const bloqueado = lista.find(({ status }) => status === 'bloqueado');
    const resposta = await pedir(bloqueado?.id ?? '');
    expect(resposta.status).toBe(409);
    const corpo = (await resposta.json()) as { error: { code: string; reason: string[] } };
    expect(corpo.error.code).toBe('oficio_bloqueado');
    expect(corpo.error.reason.length).toBeGreaterThan(0);

    await db.$client.execute({ sql: 'UPDATE subjects SET archived_at = ?', args: [AGORA] });
    const arquivado = await pedir(lista.find(({ status }) => status !== 'bloqueado')?.id ?? '');
    expect([arquivado.status, await codigo(arquivado)]).toEqual([409, 'materia_arquivada']);
  });

  test('inexistente é 404; modo estranho, ID inválido e parâmetro desconhecido são 400', async () => {
    const inexistente = await pedir('Z'.repeat(26));
    expect([inexistente.status, await codigo(inexistente)]).toEqual([404, 'oficio_inexistente']);
    const [oficio] = (await oficios()).skills;
    expect(await codigo(await pedir(oficio?.id ?? '', '?mode=longa'))).toBe('entrada_invalida');
    expect(await codigo(await pedir('abc'))).toBe('entrada_invalida');
    expect(await codigo(await pedir(oficio?.id ?? '', '?x=1'))).toBe('campo_desconhecido');
  });

  test('com o plano escolhido de hoje: a lista é a da sessão escolhida', async () => {
    const completa = await sessao();
    await putPlan(pedidoJson('/api/session/plan', 'PUT', { mode: 'completa', minutes: 30 }));
    const escolhida = await sessao();
    const bloco2 = escolhida.blocks.find(({ kind }) => kind === 'materia_nova')?.items ?? [];
    expect(bloco2.length).toBeGreaterThan(0);
    for (const item of bloco2) {
      const lista = await ler<Lista>(await pedir(item.skillId));
      expect([lista.inSession, lista.minutes]).toEqual([true, item.minutes]);
      expect(lista.exercises.map(({ itemId }) => itemId)).toEqual(item.itemIds);
    }
    // O que estava no bloco 2 da Completa e saiu da escolhida agora vem fora da sessão.
    const saiu = (completa.blocks.find(({ kind }) => kind === 'materia_nova')?.items ?? []).filter(
      ({ skillId }) => !bloco2.some((item) => item.skillId === skillId),
    );
    for (const { skillId } of saiu) {
      expect((await ler<Lista>(await pedir(skillId))).inSession).toBe(false);
    }
  });

  test('modo curto: a lista acompanha a sessão curta', async () => {
    const painel = await sessao('curta');
    const [item] = painel.blocks.find(({ kind }) => kind === 'materia_nova')?.items ?? [];
    expect(item).toBeDefined();
    const lista = await ler<Lista>(await pedir(item?.skillId ?? '', '?mode=curta'));
    expect(lista.minutes).toBe(item?.minutes);
  });
});

import { dueItems } from '@atelie/core';
import { getStateSnapshot, type Db } from '@atelie/db';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { AGORA, bancoComSeed, codigo } from '../../lib/banco-de-teste';

let db: Db;
vi.mock('../../lib/banco', () => ({ abrirBanco: () => Promise.resolve(db) }));

import { getProgress as lerProgresso } from '@atelie/db';
import { GET as getItems } from './items/route';
import { GET as getProgress } from './progress/route';
import { GET as getSkills } from './skills/route';

const CAL1 = 'SEEDCAL0100000000000000000';

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ['Date'], now: new Date(AGORA) });
  db = await bancoComSeed();
});
afterEach(() => {
  db.$client.close();
  vi.useRealTimers();
});

const pedir = (rota: (r: Request) => Promise<Response>, busca = '') =>
  rota(new Request(`http://localhost/api/x${busca}`));
async function ler<T>(resposta: Response): Promise<T> {
  expect(resposta.status).toBe(200);
  return (await resposta.json()) as T;
}

describe('/api/skills', () => {
  type Skill = Record<string, unknown> & { id: string; subjectId: string; status: string };
  type Lista = { subjects: { id: string; archived: boolean }[]; skills: Skill[] };

  test('os 8 Ofícios com domínio, estado, motivo e "precisa revisar"', async () => {
    const { subjects, skills } = await ler<Lista>(await pedir(getSkills));
    expect(subjects).toHaveLength(2);
    expect(skills).toHaveLength(8);
    expect(skills.find(({ id }) => id === CAL1)).toMatchObject({
      name: 'Derivada e regra da potência',
      status: 'dominado',
      statusReason: ['5 de 5 dimensões provadas'],
      confidence: 1,
      mastery: { dimensions: 5, applicable: 5, missing: [] },
      prereqIds: [],
    });
    const estados = skills.map(({ status }) => status);
    expect(estados.filter((status) => status === 'liberado')).toHaveLength(2);
    expect(estados).toContain('bloqueado');
    expect(skills.some(({ needsReview }) => needsReview === true)).toBe(true);
  });

  test('por matéria, sem perder o pré-requisito que está em outra', async () => {
    const todas = await ler<Lista>(await pedir(getSkills));
    const materia = todas.subjects[0]?.id ?? '';
    const uma = await ler<Lista>(await pedir(getSkills, `?subject=${materia}`));
    expect(uma.subjects.map(({ id }) => id)).toEqual([materia]);
    expect(uma.skills).toEqual(todas.skills.filter(({ subjectId }) => subjectId === materia));
  });

  test('matéria inexistente é 404; parâmetro errado, desconhecido ou repetido é 400', async () => {
    expect((await pedir(getSkills, `?subject=${'Z'.repeat(26)}`)).status).toBe(404);
    expect(await codigo(await pedir(getSkills, '?subject=x'))).toBe('entrada_invalida');
    expect(await codigo(await pedir(getSkills, '?materia=x'))).toBe('campo_desconhecido');
    const repetido = await pedir(getSkills, `?subject=${CAL1}&subject=${CAL1}`);
    expect(await codigo(repetido)).toBe('entrada_invalida');
  });
});

describe('/api/items', () => {
  type Pagina = { items: { id: string; skillId: string; kind: string }[]; nextCursor: string };

  test('páginas até o fim, sem repetir nem pular item', async () => {
    const vistos: string[] = [];
    let cursor: string | null = null;
    let paginas = 0;
    do {
      const pagina: Pagina = await ler<Pagina>(
        await pedir(getItems, `?limit=40${cursor === null ? '' : `&cursor=${cursor}`}`),
      );
      vistos.push(...pagina.items.map(({ id }) => id));
      cursor = pagina.nextCursor;
      paginas += 1;
    } while (cursor !== null);
    expect(paginas).toBe(3);
    expect(new Set(vistos).size).toBe(95);
    expect(vistos).toHaveLength(95);
  });

  test('página exata não promete outra; o arquivado não aparece', async () => {
    const tudo = await ler<Pagina>(await pedir(getItems, `?skill=${CAL1}&limit=25`));
    expect(tudo.items).toHaveLength(25);
    expect(tudo.nextCursor).toBeNull();
    await db.$client.execute({
      sql: 'UPDATE items SET archived_at = ? WHERE id = ?',
      args: [AGORA, tudo.items[0]?.id ?? ''],
    });
    expect((await ler<Pagina>(await pedir(getItems, `?skill=${CAL1}`))).items).toHaveLength(24);
  });

  test('vencidos: a mesma lista e a mesma ordem do Gregor, com o total', async () => {
    const esperado = dueItems(await getStateSnapshot(db, AGORA, 'America/Sao_Paulo'));
    expect(esperado.length).toBeGreaterThan(2);
    type Vencidos = { items: { id: string; daysLate: number }[]; total: number };
    const lista = await ler<Vencidos>(await pedir(getItems, '?due=true&limit=2'));
    expect(lista.total).toBe(esperado.length);
    expect(lista.items.map(({ id, daysLate }) => ({ itemId: id, daysLate }))).toEqual(
      esperado.slice(0, 2),
    );
    const cartoes = await ler<Pagina>(await pedir(getItems, '?due=true&kind=cartao'));
    expect(cartoes.items.length).toBeGreaterThan(0);
    expect(cartoes.items.every(({ kind }) => kind === 'cartao')).toBe(true);
  });

  test('por IDs: na ordem pedida, sem o arquivado, com o que não veio', async () => {
    const { items } = await ler<Pagina>(await pedir(getItems, '?limit=3'));
    const [a, b, c] = items.map(({ id }) => id);
    await db.$client.execute({
      sql: 'UPDATE items SET archived_at = ? WHERE id = ?',
      args: [AGORA, b ?? ''],
    });
    const inexistente = 'Z'.repeat(26);
    type PorIds = { items: { id: string; prompt: string; answer: string }[]; missing: string[] };
    const lidos = await ler<PorIds>(
      await pedir(getItems, `?ids=${c ?? ''},${inexistente},${b ?? ''},${a ?? ''}`),
    );
    expect(lidos.items.map(({ id }) => id)).toEqual([c, a]);
    expect(lidos.missing).toEqual([inexistente, b]);
    expect(lidos.items[0]?.prompt.length).toBeGreaterThan(0);
  });

  test('por IDs: 100 é o teto', async () => {
    const cem = Array.from({ length: 100 }, (_, i) => `ZZ${String(i).padStart(24, '0')}`);
    expect(
      (await ler<{ missing: string[] }>(await pedir(getItems, `?ids=${cem.join(',')}`))).missing,
    ).toHaveLength(100);
    const cento = [...cem, `ZY${'0'.repeat(24)}`].join(',');
    expect(await codigo(await pedir(getItems, `?ids=${cento}`))).toBe('entrada_invalida');
  });

  test.each([
    ['vazio', '?ids=', 'entrada_invalida'],
    ['inválido', '?ids=abc', 'entrada_invalida'],
    ['repetido', `?ids=${CAL1},${CAL1}`, 'entrada_invalida'],
    ['vírgula sobrando', `?ids=${CAL1},`, 'entrada_invalida'],
    ['com outro filtro', `?ids=${CAL1}&kind=cartao`, 'campo_desconhecido'],
    ['com limite', `?ids=${CAL1}&limit=5`, 'campo_desconhecido'],
    ['com vencidos', `?ids=${CAL1}&due=true`, 'campo_desconhecido'],
  ])('por IDs recusa %s', async (_nome, busca, esperado) => {
    expect(await codigo(await pedir(getItems, busca))).toBe(esperado);
  });

  test.each(['?limit=0', '?limit=101', '?limit=x', '?kind=prova', `?due=true&cursor=${CAL1}`])(
    'recusa %s',
    async (busca) => {
      expect(await codigo(await pedir(getItems, busca))).toBe('entrada_invalida');
    },
  );
});

test('a ofensiva do Painel vira o dia no fuso do usuário', async () => {
  // 22h de hoje em São Paulo; já é amanhã em UTC.
  const { streak } = await lerProgresso(db, '2026-12-16T01:00:00.000Z');
  expect(streak).toEqual({ current: 7, best: 14, activeToday: true });
});

test('/api/progress: XP, nível e ofensiva do seed', async () => {
  const { attempts } = await getStateSnapshot(db, AGORA, 'America/Sao_Paulo');
  expect(attempts.length).toBeGreaterThan(0);
  expect(await ler(await pedir(getProgress))).toEqual({
    xp: 1265,
    level: 5,
    xpInLevel: 265,
    xpToNext: 235,
    streak: { current: 7, best: 14, activeToday: true },
    mastery: expect.any(Object) as unknown,
  });
});

test('/api/progress: domínio geral e por matéria, igual ao que /api/skills mostra', async () => {
  type Grupo = {
    skills: number;
    byStatus: Record<string, number>;
    proven: number;
    applicable: number;
    percent: number | null;
  };
  type Progresso = {
    mastery: { overall: Grupo; subjects: (Grupo & { subjectId: string; name: string })[] };
  };
  type Lista = {
    subjects: { id: string; name: string }[];
    skills: {
      subjectId: string;
      status: string;
      mastery: { dimensions: number; applicable: number };
    }[];
  };
  const { mastery } = await ler<Progresso>(await pedir(getProgress));
  const lista = await ler<Lista>(await pedir(getSkills));
  expect(mastery.subjects.map(({ subjectId, name }) => ({ id: subjectId, name }))).toEqual(
    lista.subjects.map(({ id, name }) => ({ id, name })),
  );
  for (const materia of mastery.subjects) {
    const oficios = lista.skills.filter(({ subjectId }) => subjectId === materia.subjectId);
    const provadas = oficios.reduce((soma, { mastery: m }) => soma + m.dimensions, 0);
    const aplicaveis = oficios.reduce((soma, { mastery: m }) => soma + m.applicable, 0);
    expect(materia).toMatchObject({
      skills: oficios.length,
      proven: provadas,
      applicable: aplicaveis,
      percent: Math.floor((100 * provadas) / aplicaveis),
    });
    for (const [estado, quantos] of Object.entries(materia.byStatus)) {
      expect(oficios.filter(({ status }) => status === estado)).toHaveLength(quantos);
    }
  }
  expect(mastery.overall.skills).toBe(lista.skills.length);
});

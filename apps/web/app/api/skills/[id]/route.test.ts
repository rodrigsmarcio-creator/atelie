import type { Db } from '@atelie/db';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { AGORA, bancoComSeed, codigo } from '../../../../lib/banco-de-teste';

let db: Db;
vi.mock('../../../../lib/banco', () => ({ abrirBanco: () => Promise.resolve(db) }));

import { GET as getSkills } from '../route';
import { GET } from './route';

const CAL1 = 'SEEDCAL0100000000000000000';
const LIVRO = 'NOITELIVRO0000000000000001';
const LINK = 'NOITELINK00000000000000001';
const APAGADO = 'NOITEAPAGADO00000000000001';

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ['Date'], now: new Date(AGORA) });
  db = await bancoComSeed();
});
afterEach(() => {
  db.$client.close();
  vi.useRealTimers();
});

const pedir = (id: string, busca = '') =>
  GET(new Request(`http://localhost/api/skills/${id}${busca}`), {
    params: Promise.resolve({ id }),
  });

// O seed não tem texto de estudo nem materiais (só dado fictício): o teste grava os seus.
async function comEstudo() {
  const gravar = (sql: string, args: (string | number | null)[]) =>
    db.$client.execute({ sql, args });
  await gravar(
    `INSERT INTO materials (id, kind, title, path, url, pages, created_at, updated_at)
     VALUES (?, 'pdf', 'Apostila fictícia', 'apostila.pdf', NULL, 120, ?, ?),
            (?, 'link', 'Vídeo fictício', NULL, 'https://example.com/aula', NULL, ?, ?)`,
    [LIVRO, AGORA, AGORA, LINK, AGORA, AGORA],
  );
  await gravar(
    `INSERT INTO material_skills (material_id, skill_id, page_from, page_to, created_at)
     VALUES (?, ?, 10, 14, ?)`,
    [LIVRO, CAL1, AGORA],
  );
  await gravar(
    `UPDATE skills SET study_explanation = ?, study_guidance = ?,
       study_recommendations_json = ?, study_faq_json = ? WHERE id = ?`,
    [
      'A derivada mede a taxa de variação.',
      'Refaça os exemplos sem olhar.',
      JSON.stringify([
        { material_id: LIVRO, page_from: 10, page_to: 14, note: 'os exemplos resolvidos' },
        { material_id: LINK },
        { material_id: APAGADO },
      ]),
      JSON.stringify([{ question: 'Por que a potência desce?', answer: 'Pela regra do limite.' }]),
      CAL1,
    ],
  );
}

describe('GET /api/skills/[id]', () => {
  test('o estudo, com o material de cada recomendação, e os materiais ligados', async () => {
    await comEstudo();
    const resposta = await pedir(CAL1);
    expect(resposta.status).toBe(200);
    expect(await resposta.json()).toEqual({
      id: CAL1,
      subjectId: expect.any(String) as string,
      name: 'Derivada e regra da potência',
      label: 'Derivada',
      description: expect.anything() as unknown,
      estimatedMinutes: expect.any(Number) as number,
      study: {
        explanation: 'A derivada mede a taxa de variação.',
        recommendations: [
          {
            materialId: LIVRO,
            material: {
              id: LIVRO,
              kind: 'pdf',
              title: 'Apostila fictícia',
              author: null,
              path: 'apostila.pdf',
              url: null,
              pages: 120,
            },
            pageFrom: 10,
            pageTo: 14,
            note: 'os exemplos resolvidos',
          },
          {
            materialId: LINK,
            material: expect.objectContaining({ kind: 'link', url: 'https://example.com/aula' }),
            pageFrom: null,
            pageTo: null,
            note: null,
          },
          // Sem FK dentro do JSON: o material apagado não derruba a resposta.
          { materialId: APAGADO, material: null, pageFrom: null, pageTo: null, note: null },
        ],
        guidance: 'Refaça os exemplos sem olhar.',
        faq: [{ question: 'Por que a potência desce?', answer: 'Pela regra do limite.' }],
      },
      materials: [
        {
          id: LIVRO,
          kind: 'pdf',
          title: 'Apostila fictícia',
          author: null,
          path: 'apostila.pdf',
          url: null,
          pages: 120,
          pageFrom: 10,
          pageTo: 14,
        },
      ],
      // Dominado no seed: as 5 dimensões provadas, sem conta.
      progress: ['conceitual', 'fluencia', 'problemas', 'autonomia', 'explicacao'].map(
        (dimension) => ({ dimension, proven: true, parts: [], awaitingGrade: 0 }),
      ),
    });
  });

  test('o progresso bate com o que falta provar em /api/skills, Ofício por Ofício', async () => {
    type Lista = { skills: { id: string; mastery: { missing: string[] } }[] };
    const lista = (await (
      await getSkills(new Request('http://localhost/api/skills'))
    ).json()) as Lista;
    let comFalta = 0;
    for (const { id, mastery } of lista.skills) {
      type Lido = { progress: { dimension: string; proven: boolean; parts: unknown[] }[] };
      const { progress } = (await (await pedir(id)).json()) as Lido;
      const faltando = progress.filter(({ proven }) => !proven);
      expect(faltando.map(({ dimension }) => dimension)).toEqual(mastery.missing);
      expect(faltando.every(({ parts }) => parts.length > 0)).toBe(true);
      comFalta += faltando.length;
    }
    expect(comFalta).toBeGreaterThan(0);
  });

  test('Ofício sem texto de estudo: campos vazios, listas vazias', async () => {
    const lido = (await (await pedir(CAL1)).json()) as Record<string, unknown>;
    expect(lido.study).toEqual({ explanation: null, recommendations: [], guidance: null, faq: [] });
    expect(lido.materials).toEqual([]);
  });

  test('não devolve o texto guardado do material', async () => {
    await comEstudo();
    await db.$client.execute({
      sql: "UPDATE materials SET kind = 'markdown', path = 'apostila.md', body = ? WHERE id = ?",
      args: ['texto longo', LIVRO],
    });
    expect(JSON.stringify(await (await pedir(CAL1)).json())).not.toContain('texto longo');
  });

  test('só lê: nada muda no banco', async () => {
    await comEstudo();
    const contar = async () =>
      (
        await db.$client.execute(
          'SELECT (SELECT count(*) FROM plans) + (SELECT count(*) FROM review_logs) AS n',
        )
      ).rows[0]?.n;
    const antes = await contar();
    await pedir(CAL1);
    expect(await contar()).toBe(antes);
  });

  test('Ofício inexistente é 404; ID inválido e parâmetro na busca são 400', async () => {
    const inexistente = await pedir('Z'.repeat(26));
    expect([inexistente.status, await codigo(inexistente)]).toEqual([404, 'oficio_inexistente']);
    expect(await codigo(await pedir('abc'))).toBe('entrada_invalida');
    expect(await codigo(await pedir(CAL1, '?x=1'))).toBe('campo_desconhecido');
  });
});

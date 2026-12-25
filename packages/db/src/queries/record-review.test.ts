import { and, eq } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { rebuildMemory } from '../rebuild-memory';
import { items, memoryStates, proofs, reviewLogs, skills } from '../schema';
import { seedDatabase } from '../seed';
import { baseRows, insertRow, openMigratedDrizzle, type Row } from '../test-db';
import { openItem } from './openings';
import { recordReview, type ReviewInput, type ReviewOutcome } from './record-review';
import { getProblemRound } from './round';
import { getStateSnapshot } from './snapshot';

const NOW = '2026-12-15T15:00:00.000Z';
const day = (n: number, minutes = 0) =>
  new Date(Date.parse(NOW) + n * 86_400_000 + minutes * 60_000).toISOString();
const skillId = (short: string) => `SEED${short}`.padEnd(26, '0');
const itemId = (short: string, n: number) =>
  `SEED${short}`.padEnd(23, '0') + `I${String(n).padStart(2, '0')}`;

let db: Awaited<ReturnType<typeof openMigratedDrizzle>>;
let next: number;
beforeEach(async () => {
  db = await openMigratedDrizzle();
  await seedDatabase(db, NOW);
  next = 0;
});
afterEach(() => {
  vi.restoreAllMocks();
  db.$client.close();
});

const attemptId = (n: number) => `01KTENTATIVA${String(n).padStart(14, '0')}`;
function input(item: string, overrides: Partial<ReviewInput> = {}): ReviewInput {
  next += 1;
  return {
    id: attemptId(next),
    itemId: item,
    mode: 'sessao',
    answerMs: 20_000,
    viewedSolution: false,
    timed: false,
    ...overrides,
  };
}
async function ok(data: ReviewInput, now = NOW): Promise<ReviewOutcome> {
  const result = await recordReview(db, data, now);
  if (result.status !== 'ok') throw new Error(`${result.code}: ${result.message}`);
  return result.outcome;
}
async function refusal(data: ReviewInput, now = NOW): Promise<string> {
  const result = await recordReview(db, data, now);
  return result.status === 'recusada' ? result.code : 'ok';
}
const savedLog = async (id: string) =>
  (await db.select().from(reviewLogs).where(eq(reviewLogs.id, id)))[0];
const dump = async () => [
  await db.select().from(reviewLogs).orderBy(reviewLogs.id),
  await db.select().from(memoryStates).orderBy(memoryStates.itemId),
  await db.select().from(proofs).orderBy(proofs.skillId, proofs.kind),
];
const addItem = (id: string, row: Row) =>
  insertRow(db.$client, 'items', { ...baseRows.items, id, ...row });

const RED2 = skillId('RED02');
const ME = itemId('CAL04', 3); // certa: 1
const OPEN = itemId('CAL04', 4);
const CARD = itemId('CAL04', 8); // com alternativas; certa: 3
const WRITTEN_CARD = itemId('CAL04', 9);
const EXPLANATION = itemId('CAL01', 22);

describe('cada tipo de item', () => {
  test('múltipla escolha: o servidor corrige, agenda e dá XP', async () => {
    const data = input(ME, { choices: [1], reasoning: 'Onde a derivada se anula.' });
    const outcome = await ok(data);
    expect(outcome).toMatchObject({
      id: data.id,
      correct: true,
      awaitingGrade: false,
      proofsEarned: [], // a Autonomia já existia
      unlocked: [],
      dominated: false,
      xpGained: 10,
      streak: { current: 7, activeToday: true },
    });
    const [memory] = await db.select().from(memoryStates).where(eq(memoryStates.itemId, ME));
    expect(outcome.nextDueAt).toBe(memory?.dueAt);
    expect(memory?.lastReviewAt).toBe(NOW);
    expect(await savedLog(data.id)).toMatchObject({
      skillId: skillId('CAL04'),
      reviewedAt: NOW,
      response: '[1]',
      attempt: null,
    });
  });

  test('erro: sem XP, e o Ofício ganha um erro recente', async () => {
    expect(await ok(input(ME, { choices: [0] }))).toMatchObject({ correct: false, xpGained: 0 });
    const { skills: all } = await getStateSnapshot(db, NOW, 'America/Sao_Paulo');
    expect(all.find(({ id }) => id === skillId('CAL04'))?.errors).toContain(NOW);
  });

  test('aberta: vale o que o Márcio disse', async () => {
    expect(await ok(input(OPEN, { correct: true, response: '(0, 4)' }))).toMatchObject({
      correct: true,
      xpGained: 10,
    });
    expect(await ok(input(OPEN, { correct: false }))).toMatchObject({ xpGained: 0 });
  });

  test('solução vista: grava, conta para a ofensiva e não agenda nem dá XP', async () => {
    const before = await db.select().from(memoryStates).orderBy(memoryStates.itemId);
    for (const item of [ME, OPEN, CARD, EXPLANATION]) {
      expect(await ok(input(item, { viewedSolution: true }), day(1))).toMatchObject({
        correct: false,
        awaitingGrade: false,
        xpGained: 0,
        proofsEarned: [],
        streak: { current: 8, activeToday: true },
      });
    }
    expect(await db.select().from(memoryStates).orderBy(memoryStates.itemId)).toEqual(before);
  });

  test.each([
    [[3], 1, true, 7],
    [[0, 3], 2, true, 5],
    [[2, 0, 3], 3, true, 3],
    [[0, 1, 2], 3, false, 0],
  ])('cartão de alternativas %j: tentativa %i', async (choices, attempt, correct, xpGained) => {
    const data = input(CARD, { choices, grade: 4 });
    expect(await ok(data)).toMatchObject({ correct, xpGained });
    // A nota fica como foi dada; o teto é aplicado na conta da revisão.
    expect(await savedLog(data.id)).toMatchObject({
      attempt,
      grade: 4,
      response: JSON.stringify(choices),
    });
  });

  test('cartão dissertativo: o XP vem do mínimo escrito; o acerto, da nota', async () => {
    const text = 'Uma resposta com mais de vinte letras.';
    expect(await ok(input(WRITTEN_CARD, { grade: 1, response: text }))).toMatchObject({
      correct: false,
      xpGained: 3,
    });
    expect(await ok(input(WRITTEN_CARD, { grade: 3, response: 'curta' }))).toMatchObject({
      correct: true,
      xpGained: 0,
    });
  });

  test('Explicação: aguarda a nota, sem XP, sem erro, sem revisão e sem Autonomia', async () => {
    const id = 'EXPLICACAO'.padEnd(26, '0');
    await addItem(id, {
      skill_id: RED2,
      kind: 'aberta',
      options_json: null,
      dimension: 'explicacao',
      followup: 'E se...?',
      rubric_json: '{}',
    });
    const data = input(id, { response: 'Um texto.', followupAnswer: 'Outra resposta.' });
    expect(await ok(data)).toMatchObject({
      correct: null,
      awaitingGrade: true,
      proofsEarned: [],
      xpGained: 0,
      nextDueAt: null,
      streak: { activeToday: true },
    });
    expect(await savedLog(data.id)).toMatchObject({ correct: false, response: 'Um texto.' });
    expect(await db.select().from(memoryStates).where(eq(memoryStates.itemId, id))).toEqual([]);
    const { skills: all } = await getStateSnapshot(db, NOW, 'America/Sao_Paulo');
    expect(all.find((skill) => skill.id === RED2)).toMatchObject({ errors: [], proofs: [] });
  });
});

describe('XP da resposta', () => {
  test.each<[string, Partial<ReviewInput>]>([
    ['com a solução vista', { viewedSolution: true, response: 'x'.repeat(30) }],
    ['curto, só esticado com espaços', { grade: 3, response: `curta${' '.repeat(30)}` }],
  ])('cartão dissertativo %s não dá XP', async (_name, data) => {
    expect((await ok(input(WRITTEN_CARD, data))).xpGained).toBe(0);
  });

  test('prova da Explicação que chega depois não muda o reenvio', async () => {
    const data = input(EXPLANATION, { response: 'Um texto.', followupAnswer: 'Outra.' });
    const outcome = await ok(data);
    await db
      .delete(proofs)
      .where(and(eq(proofs.skillId, skillId('CAL01')), eq(proofs.kind, 'explicacao')));
    await db.insert(proofs).values({
      skillId: skillId('CAL01'),
      kind: 'explicacao',
      reviewLogId: data.id,
      earnedAt: day(1),
    });
    expect(await recordReview(db, data, day(2))).toEqual({
      status: 'ok',
      replayed: true,
      outcome,
    });
  });
});

describe('provas', () => {
  test('a primeira resposta certa prova a Autonomia: 10 + 40', async () => {
    expect(
      await ok(input(itemId('RED02', 1), { choices: [await rightOf('RED02', 1)] })),
    ).toMatchObject({
      proofsEarned: ['autonomia'],
      xpGained: 50,
      dominated: false,
    });
  });

  const rightOf = async (skill: string, n: number) => {
    const [item] = await db
      .select()
      .from(items)
      .where(eq(items.id, itemId(skill, n)));
    return Number(item?.answer);
  };

  test('a Conceitual em 2 dias domina o Ofício e abre o seguinte', async () => {
    await db
      .update(skills)
      .set({ notApplicableJson: ['fluencia', 'problemas', 'explicacao'] })
      .where(eq(skills.id, skillId('CAL04')));
    for (const evidence of ['reconhecimento', 'representacao', 'discriminacao']) {
      await addItem(evidence.toUpperCase().padEnd(26, '0'), {
        skill_id: skillId('CAL04'),
        dimension: 'conceitual',
        evidence,
        answer: '0',
      });
    }
    const answer = (evidence: string, now: string) =>
      ok(input(evidence.padEnd(26, '0'), { choices: [0] }), now);
    expect((await answer('RECONHECIMENTO', NOW)).proofsEarned).toEqual([]);
    expect((await answer('REPRESENTACAO', NOW)).proofsEarned).toEqual([]);
    expect(await answer('DISCRIMINACAO', day(1))).toMatchObject({
      proofsEarned: ['conceitual'],
      dominated: true,
      unlocked: [{ id: skillId('CAL05'), name: 'Otimização' }],
      xpGained: 50,
    });
  });

  test('responder em Ofício já Dominado não diz que dominou agora', async () => {
    await db
      .update(skills)
      .set({ notApplicableJson: ['fluencia', 'problemas', 'explicacao'] })
      .where(eq(skills.id, skillId('CAL04')));
    await db
      .insert(proofs)
      .values({
        skillId: skillId('CAL04'),
        kind: 'conceitual',
        reviewLogId: (await db.select().from(reviewLogs))[0]?.id ?? '',
        earnedAt: day(-1),
      })
      .onConflictDoNothing();
    expect((await ok(input(ME, { choices: [1] }))).dominated).toBe(false);
    const { skills: all } = await getStateSnapshot(db, NOW, 'America/Sao_Paulo');
    expect(all.find(({ id }) => id === skillId('CAL04'))?.proofs.length).toBeGreaterThan(1);
  });

  test('prova que faltava de antes não entra: fica para o memory:rebuild', async () => {
    await db.delete(proofs).where(eq(proofs.kind, 'fluencia'));
    await ok(input(itemId('CAL01', 1), { choices: [1] }));
    expect(await db.select().from(proofs).where(eq(proofs.kind, 'fluencia'))).toEqual([]);
    const rebuilt = await rebuildMemory(db, { saveProofs: false });
    expect(rebuilt).toMatchObject({ missingProofs: [{ kind: 'fluencia' }] });
  });

  test('depois de várias respostas, o memory:rebuild não muda nada', async () => {
    await ok(input(ME, { choices: [1] }));
    await ok(input(ME, { choices: [0] })); // no mesmo milissegundo
    await ok(input(CARD, { choices: [0, 3], grade: 3 }), day(1));
    await ok(input(itemId('RED02', 1), { choices: [await rightOf('RED02', 1)] }), day(1));
    await ok(input(ME, { choices: [1] }), day(2));
    await ok(input(OPEN, { viewedSolution: true }), day(3));
    const before = await dump();
    expect(await rebuildMemory(db, { saveProofs: true })).toMatchObject({ missingProofs: [] });
    expect(await dump()).toEqual(before);
  });
});

describe('hora gravada', () => {
  test('no mesmo milissegundo, vale a ordem de chegada, e não a do ID', async () => {
    const first = input(ME, { id: attemptId(90), choices: [1] });
    const second = input(ME, { id: attemptId(10), choices: [0] });
    await ok(first);
    await ok(second);
    expect((await savedLog(second.id))?.reviewedAt).toBe(day(0, 1 / 60_000));
  });

  test('data errada no futuro não puxa as seguintes', async () => {
    await ok(input(ME, { choices: [1] }), day(30));
    const data = input(ME, { choices: [1] });
    await ok(data);
    expect((await savedLog(data.id))?.reviewedAt).toBe(NOW);
  });
});

describe('recusas: nada é gravado', () => {
  const text = 'texto';
  test.each<[name: string, item: string, data: Partial<ReviewInput>]>([
    ['múltipla escolha sem escolha', ME, {}],
    ['múltipla escolha com duas', ME, { choices: [0, 1] }],
    ['múltipla escolha com o acerto dito pela tela', ME, { choices: [0], correct: true }],
    ['múltipla escolha com nota', ME, { choices: [1], grade: 3 }],
    ['múltipla escolha com texto', ME, { choices: [1], response: text }],
    ['cartão sem nota', CARD, { choices: [3] }],
    ['cartão que para antes da hora', CARD, { choices: [0, 1], grade: 1 }],
    ['cartão que segue depois da certa', CARD, { choices: [3, 0], grade: 1 }],
    ['cartão com alternativa repetida', CARD, { choices: [0, 0, 3], grade: 1 }],
    ['cartão dissertativo sem nota', WRITTEN_CARD, { response: text }],
    ['cartão dissertativo com escolha', WRITTEN_CARD, { choices: [1], grade: 3 }],
    ['cartão com raciocínio', CARD, { choices: [3], grade: 3, reasoning: text }],
    ['aberta sem dizer se acertou', OPEN, { response: text }],
    ['aberta com pergunta complementar', OPEN, { correct: true, followupAnswer: text }],
    ['Explicação sem a complementar', EXPLANATION, { response: text }],
    ['Explicação em branco', EXPLANATION, { response: '  ', followupAnswer: text }],
    ['Explicação com acerto', EXPLANATION, { response: text, followupAnswer: text, correct: true }],
    ['acerto com a solução vista', OPEN, { viewedSolution: true, correct: true }],
    ['rodada fora de problemas', OPEN, { correct: true, roundId: 'R'.repeat(26) }],
  ])('%s', async (_name, item, data) => {
    const before = await dump();
    expect(await refusal(input(item, data))).toBe('campos_do_item');
    expect(await dump()).toEqual(before);
  });

  test('item que não existe ou foi arquivado', async () => {
    expect(await refusal(input('Z'.repeat(26), { choices: [1] }))).toBe('item_inexistente');
    await db.update(items).set({ archivedAt: NOW }).where(eq(items.id, ME));
    expect(await refusal(input(ME, { choices: [1] }))).toBe('item_arquivado');
  });
});

describe('reenvio', () => {
  test('o mesmo envio devolve o mesmo resultado, sem gravar outra linha', async () => {
    const sent = input(OPEN, { correct: true, response: '(0, 4)' });
    const outcome = await ok(sent);
    const before = await dump();
    const again = await recordReview(db, sent, day(3));
    expect(again).toEqual({ status: 'ok', replayed: true, outcome });
    expect(await dump()).toEqual(before);
  });

  test('o que veio depois não muda a resposta, nem o item arquivado a impede', async () => {
    const data = input(ME, { choices: [1] });
    const outcome = await ok(data);
    await ok(input(ME, { choices: [0] }), day(1));
    await ok(input(ME, { choices: [1] }), day(2));
    await db
      .update(items)
      .set({ archivedAt: day(2) })
      .where(eq(items.id, ME));
    expect(await recordReview(db, data, day(3))).toEqual({ status: 'ok', replayed: true, outcome });
  });

  test.each<[name: string, item: string, sent: Partial<ReviewInput>, other: Partial<ReviewInput>]>([
    ['outra escolha, também errada', ME, { choices: [0] }, { choices: [2] }],
    ['outro caminho no cartão', CARD, { choices: [0, 3], grade: 2 }, { choices: [1, 3], grade: 2 }],
    ['outro acerto', OPEN, { correct: true }, { correct: false }],
    ['sem o acerto', OPEN, { correct: true }, { correct: undefined }],
    ['outro tempo', ME, { choices: [1] }, { answerMs: 1 }],
    ['outro texto', OPEN, { correct: true, response: 'a' }, { response: 'b' }],
    ['outro item', ME, { choices: [1] }, { itemId: itemId('CAL04', 1) }],
    ['outra sessão', ME, { choices: [1] }, { sessionId: 'S'.repeat(26) }],
    ['outro modo', ME, { choices: [1] }, { mode: 'prova' }],
    ['com relógio', ME, { choices: [1] }, { timed: true }],
    ['solução vista', ME, { choices: [1] }, { viewedSolution: true }],
    ['outra nota', CARD, { choices: [3], grade: 3 }, { grade: 4 }],
    ['outro raciocínio', ME, { choices: [1], reasoning: 'a' }, { reasoning: 'b' }],
    [
      'outra complementar',
      EXPLANATION,
      { response: 'a', followupAnswer: 'b' },
      { followupAnswer: 'c' },
    ],
    ['outra rodada', ME, { choices: [1] }, { roundId: 'R'.repeat(26) }],
  ])('mesmo ID com %s é recusado', async (_name, item, sent, other) => {
    const data = input(item, sent);
    await ok(data);
    const before = await dump();
    expect(await refusal({ ...data, ...other })).toBe('tentativa_diferente');
    expect(await dump()).toEqual(before);
  });
});

// O `id` da abertura registrada às `at` (hora do servidor).
async function openedAt(item: string, at: string): Promise<string> {
  const result = await openItem(db, item, at);
  if (result.status !== 'ok') throw new Error(result.code);
  return result.opening.id;
}

describe('abertura da questão (D-116, D-125)', () => {
  // 23h50 de 15/12 e 00h05 de 16/12 em São Paulo.
  const OPENED = '2026-12-16T02:50:00.000Z';
  const SENT = '2026-12-16T03:05:00.000Z';

  test('aberta às 23h50 e enviada às 00h05: a tentativa guarda as duas horas', async () => {
    const opening = await openedAt(ME, OPENED);
    const data = input(ME, { choices: [1], openingId: opening });
    expect(await ok(data, SENT)).toMatchObject({ correct: true });
    expect(await savedLog(data.id)).toMatchObject({
      openingId: opening,
      openedAt: OPENED,
      reviewedAt: SENT,
    });
    const { attempts } = await getStateSnapshot(db, SENT, 'America/Sao_Paulo');
    expect(attempts.at(-1)).toMatchObject({ at: SENT, openedAt: OPENED });
  });

  test('sem abertura, grava como sempre, com as duas colunas nulas', async () => {
    const data = input(ME, { choices: [1] });
    await ok(data);
    expect(await savedLog(data.id)).toMatchObject({ openingId: null, openedAt: null });
  });

  test('abertura antiga vale: quem decide o dia é o Gregor', async () => {
    const opening = await openedAt(ME, day(-3));
    const data = input(ME, { choices: [1], openingId: opening });
    await ok(data);
    expect(await savedLog(data.id)).toMatchObject({ openedAt: day(-3), reviewedAt: NOW });
  });

  test('reenvio igual devolve o mesmo; com outra abertura ou sem ela, é outra tentativa', async () => {
    const opening = await openedAt(ME, OPENED);
    const data = input(ME, { choices: [1], openingId: opening });
    const first = await recordReview(db, data, SENT);
    expect(await recordReview(db, data, SENT)).toEqual({ ...first, replayed: true });
    const other = await openedAt(ME, OPENED);
    expect(await refusal({ ...data, openingId: other }, SENT)).toBe('tentativa_diferente');
    expect(await refusal({ ...data, openingId: undefined }, SENT)).toBe('tentativa_diferente');
    const logs = await db.select().from(reviewLogs).where(eq(reviewLogs.id, data.id));
    expect(logs).toHaveLength(1);
  });

  test('a mesma abertura não serve a outra resposta', async () => {
    const opening = await openedAt(ME, OPENED);
    await ok(input(ME, { choices: [1], openingId: opening }), SENT);
    const before = await dump();
    expect(await refusal(input(ME, { choices: [0], openingId: opening }), SENT)).toBe(
      'abertura_invalida',
    );
    expect(await dump()).toEqual(before);
  });

  test('abertura inventada, de outro item ou depois do envio é recusada, sem gravar', async () => {
    const mine = await openedAt(ME, OPENED);
    const others = await openedAt(OPEN, OPENED);
    const before = await dump();
    const cases: [string, string][] = [
      ['01KABERTURA000000000000000', SENT], // nunca registrada
      [others, SENT],
      [mine, '2026-12-16T02:49:59.999Z'], // o relógio do servidor voltou
    ];
    for (const [openingId, now] of cases) {
      expect(await refusal(input(ME, { choices: [1], openingId }), now)).toBe('abertura_invalida');
    }
    expect(await dump()).toEqual(before);
  });

  test('as recusas do item vêm antes da abertura', async () => {
    expect(await refusal(input(ME, { choices: [0, 1], openingId: 'X'.repeat(26) }))).toBe(
      'campos_do_item',
    );
  });

  test('duas respostas com a mesma abertura ao mesmo tempo: uma grava, a outra é recusada', async () => {
    const opening = await openedAt(ME, OPENED);
    const results = await Promise.all([
      recordReview(db, input(ME, { choices: [1], openingId: opening }), SENT),
      recordReview(db, input(ME, { choices: [0], openingId: opening }), SENT),
    ]);
    expect(results.map((result) => result.status).sort()).toEqual(['ok', 'recusada']);
    expect(results.find((result) => result.status === 'recusada')).toMatchObject({
      code: 'abertura_invalida',
    });
    const used = await db.select().from(reviewLogs).where(eq(reviewLogs.openingId, opening));
    expect(used).toHaveLength(1);
  });

  test('abrir: item inexistente ou arquivado é recusado; abrir de novo é outra abertura', async () => {
    expect(await openItem(db, 'Z'.repeat(26), NOW)).toMatchObject({ code: 'item_inexistente' });
    const first = await openedAt(ME, NOW);
    const second = await openedAt(ME, NOW);
    expect(second).not.toBe(first);
    await db.update(items).set({ archivedAt: NOW }).where(eq(items.id, ME));
    expect(await openItem(db, ME, NOW)).toMatchObject({ code: 'item_arquivado' });
  });
});

describe('dia da abertura (D-126)', () => {
  // 23h50 de 16/12 e 00h05 de 17/12 em São Paulo; o seed tem tentativas até 15/12.
  const OPENED = '2026-12-17T02:50:00.000Z';
  const SENT = '2026-12-17T03:05:00.000Z';
  const memoryOf = async (item: string) =>
    (await db.select().from(memoryStates).where(eq(memoryStates.itemId, item)))[0];

  test('aberta às 23h50 e enviada às 00h05: a ofensiva não perde o dia 16', async () => {
    const opening = await openedAt(ME, OPENED);
    const outcome = await ok(input(ME, { choices: [1], openingId: opening }), SENT);
    expect(outcome.streak).toEqual({ current: 8, best: 14, activeToday: false });
    const memory = await memoryOf(ME);
    expect(memory).toMatchObject({ lastReviewAt: OPENED, updatedAt: OPENED });
    expect(outcome.nextDueAt).toBe(memory?.dueAt);
    expect(Date.parse(outcome.nextDueAt ?? '')).toBeGreaterThan(Date.parse(SENT));
  });

  test('sem abertura conta no envio, e o dia 16 fica vazio', async () => {
    const outcome = await ok(input(ME, { choices: [1] }), SENT);
    expect(outcome.streak).toEqual({ current: 1, best: 14, activeToday: true });
    expect(await memoryOf(ME)).toMatchObject({ lastReviewAt: SENT });
  });

  test('abas cruzadas: ao vivo igual ao memory:rebuild, e o reenvio devolve o mesmo', async () => {
    // A aberta às 23h50 e enviada às 00h05; B aberta e enviada às 23h58; C aberta às 23h45 e
    // enviada às 00h10. Chegam B, A, C; o dia de todas é o 16.
    const at = (minutes: number) => new Date(Date.parse(OPENED) + minutes * 60_000).toISOString();
    const [openA, openB, openC] = [
      await openedAt(ME, OPENED),
      await openedAt(ME, at(8)),
      await openedAt(ME, at(-5)),
    ];
    const a = input(ME, { choices: [1], openingId: openA });
    const b = input(ME, { choices: [1], openingId: openB });
    const c = input(ME, { choices: [1], openingId: openC });
    const outB = await ok(b, at(8));
    const first = await recordReview(db, a, SENT);
    const outC = await ok(c, at(20));
    expect(first).toMatchObject({ status: 'ok' });
    // O primeiro acerto do dia 16, pelo envio, é o de B: A e C não pagam o acerto de novo.
    expect([outB.xpGained, first.status === 'ok' && first.outcome.xpGained, outC.xpGained]).toEqual(
      [10, 0, 0],
    );
    expect(await memoryOf(ME)).toMatchObject({ lastReviewAt: at(8), updatedAt: at(8) });
    expect(outC.streak).toEqual({ current: 8, best: 14, activeToday: false });
    expect(await recordReview(db, a, SENT)).toEqual({ ...first, replayed: true });
    const before = await dump();
    expect(await rebuildMemory(db, { saveProofs: true })).toMatchObject({ missingProofs: [] });
    expect(await dump()).toEqual(before);
  });

  test('a prova vai à primeira enviada, ao vivo e no rebuild do zero', async () => {
    // RED02 não tem tentativa nem prova no seed: o primeiro acerto prova a Autonomia. A aberta
    // às 23h50 conta antes, mas a prova segue a ordem do envio.
    const item = itemId('RED02', 1);
    const [row] = await db.select().from(items).where(eq(items.id, item));
    const right = Number(row?.answer);
    const late = input(item, { choices: [right], openingId: await openedAt(item, OPENED) });
    const early = input(item, { choices: [right], openingId: await openedAt(item, SENT) });
    const outEarly = await ok(early, '2026-12-17T03:06:00.000Z');
    const outLate = await ok(late, '2026-12-17T03:07:00.000Z');
    expect([outEarly.proofsEarned, outLate.proofsEarned]).toEqual([['autonomia'], []]);
    const before = await dump();
    await db.delete(proofs).where(eq(proofs.skillId, RED2));
    expect(await rebuildMemory(db, { saveProofs: true })).toMatchObject({
      missingProofs: [{ kind: 'autonomia' }],
    });
    expect(await dump()).toEqual(before);
  });
});

describe('dois pedidos juntos e falha no meio', () => {
  // Roda `work` logo antes do lote que grava, e só na primeira vez. A gravação é o único
  // lote que começa pela guarda; os outros só leem.
  function beforeWrite(work: () => Promise<unknown>) {
    const batch = db.batch.bind(db) as (...args: unknown[]) => Promise<never>;
    const count = { writes: 0 };
    vi.spyOn(db, 'batch').mockImplementation((async (...args: unknown[]) => {
      const [first] = args[0] as object[];
      const isWrite = first?.constructor.name === 'SQLiteRaw'; // o `db.run` da guarda
      if (isWrite) {
        count.writes += 1;
        if (count.writes === 1) await work();
      }
      return batch(...args);
    }) as never);
    return count;
  }

  test('outra resposta do mesmo item entra no meio: refaz a conta com ela', async () => {
    const other = input(ME, { choices: [0] });
    const count = beforeWrite(() => recordReview(db, other, NOW));
    expect(await ok(input(ME, { choices: [1] }))).toMatchObject({ correct: true });
    expect(count.writes).toBe(3); // a que caiu, a outra e a refeita
    vi.restoreAllMocks();
    const own = await db.select().from(reviewLogs).where(eq(reviewLogs.itemId, ME));
    expect(own.filter(({ reviewedAt }) => reviewedAt >= NOW)).toHaveLength(2);
    const before = await dump();
    await rebuildMemory(db, { saveProofs: true });
    expect(await dump()).toEqual(before);
  });

  test('o mesmo envio duas vezes ao mesmo tempo: uma linha, o mesmo resultado', async () => {
    const data = input(ME, { choices: [1] });
    let first: unknown;
    const count = beforeWrite(async () => {
      first = await recordReview(db, data, NOW);
    });
    const second = await recordReview(db, data, NOW);
    expect(count.writes).toBe(2);
    expect(first).toMatchObject({ status: 'ok', replayed: false });
    expect(second).toEqual({ ...(first as object), replayed: true });
    vi.restoreAllMocks();
    const both = input(OPEN, { correct: true });
    const results = await Promise.all([ok(both), ok(both)]);
    expect(results[0]).toEqual(results[1]);
    expect(await db.select().from(reviewLogs).where(eq(reviewLogs.id, both.id))).toHaveLength(1);
  });

  test('o mesmo envio com abertura grava antes da leitura do outro: o reenvio devolve', async () => {
    const opening = await openedAt(ME, NOW);
    const data = input(ME, { choices: [1], openingId: opening });
    // O primeiro grava logo depois do `findReplay` do segundo, antes do lote que lê a abertura.
    const batch = db.batch.bind(db) as (...args: unknown[]) => Promise<never>;
    let first: unknown;
    vi.spyOn(db, 'batch').mockImplementation((async (...args: unknown[]) => {
      if (first === undefined) {
        first = 'gravando';
        first = await recordReview(db, data, NOW);
      }
      return batch(...args);
    }) as never);
    const second = await recordReview(db, data, NOW);
    expect(first).toMatchObject({ status: 'ok', replayed: false });
    expect(second).toEqual({ ...(first as object), replayed: true });
    expect(await db.select().from(reviewLogs).where(eq(reviewLogs.id, data.id))).toHaveLength(1);
  });

  test('outra resposta usa a mesma abertura no meio: recusa, sem gravar', async () => {
    const opening = await openedAt(ME, NOW);
    const count = beforeWrite(() => ok(input(ME, { choices: [1], openingId: opening })));
    const late = input(ME, { choices: [0], openingId: opening });
    expect(await refusal(late)).toBe('abertura_invalida');
    expect(count.writes).toBe(2); // a outra e a que caiu
    expect(await savedLog(late.id)).toBeUndefined();
  });

  test('item reimportado no meio: refaz a conta com ele', async () => {
    const count = beforeWrite(() =>
      db
        .update(items)
        .set({ updatedAt: day(1) })
        .where(eq(items.id, ME)),
    );
    await ok(input(ME, { choices: [1] }));
    expect(count.writes).toBe(2);
  });

  test('item arquivado no meio: recusa, sem gravar', async () => {
    const data = input(ME, { choices: [1] });
    beforeWrite(() => db.update(items).set({ archivedAt: NOW }).where(eq(items.id, ME)));
    expect(await refusal(data)).toBe('item_arquivado');
    expect(await savedLog(data.id)).toBeUndefined();
  });

  test('o banco não para de mudar: desiste depois de 3 vezes', async () => {
    const data = input(ME, { choices: [1] });
    const batch = db.batch.bind(db) as (...args: unknown[]) => Promise<never>;
    let extra = 0;
    vi.spyOn(db, 'batch').mockImplementation((async (...args: unknown[]) => {
      extra += 1;
      await insertRow(db.$client, 'review_logs', {
        ...baseRows.review_logs,
        id: `extra-${extra}`,
        item_id: OPEN,
        skill_id: skillId('CAL04'),
      });
      return batch(...args);
    }) as never);
    expect(await refusal(data)).toBe('conflito');
    expect(await savedLog(data.id)).toBeUndefined();
  });

  test('falha ao gravar a prova: nem o log nem a revisão ficam, e o erro aparece', async () => {
    await db.$client.execute(
      `CREATE TRIGGER falha BEFORE INSERT ON proofs BEGIN SELECT RAISE(ABORT, 'parou'); END`,
    );
    const before = await dump();
    const item = itemId('RED02', 1);
    const [row] = await db.select().from(items).where(eq(items.id, item));
    const data = input(item, { choices: [Number(row?.answer)] });
    const count = beforeWrite(() => Promise.resolve());
    await expect(recordReview(db, data, NOW)).rejects.toThrow();
    expect(count.writes).toBe(1); // defeito não é corrida: não tenta de novo
    expect(await dump()).toEqual(before);
  });
});

describe('rodada de problemas', () => {
  const problem = (n: number) => `PROBLEMA${n}`.padEnd(26, '0');
  const CATEGORIES = ['rotineira', 'rotineira', 'nao_rotineira', 'nao_rotineira', 'transferencia'];
  beforeEach(async () => {
    for (const [i, category] of [...CATEGORIES, ...CATEGORIES].entries()) {
      await addItem(problem(i), {
        skill_id: RED2,
        kind: 'aberta',
        options_json: null,
        dimension: 'problemas',
        category,
      });
    }
  });
  const round = async (now = NOW) => {
    const current = await getProblemRound(db, now, RED2);
    if (current === undefined) throw new Error('sem Ofício');
    return { ...current, roundId: current.roundId ?? '' };
  };
  const answer = (item: string, roundId: string, overrides: Partial<ReviewInput> = {}) =>
    input(item, { correct: true, roundId, ...overrides });

  test('pedir duas vezes dá a mesma rodada, sem gravar nada', async () => {
    const before = await dump();
    const first = await round();
    expect(first.itemIds).toHaveLength(5);
    expect(first.roundId).toMatch(/^[0-7][0-9A-HJKMNP-TV-Z]{25}$/);
    expect(await round(day(2))).toEqual(first);
    expect(await dump()).toEqual(before);
    expect(await getProblemRound(db, NOW, 'Z'.repeat(26))).toBeUndefined();
  });

  test('interrompida em cada ponto, continua a mesma e conquista a prova', async () => {
    const { roundId, itemIds } = await round();
    for (const [i, item] of itemIds.entries()) {
      expect(await round(day(i))).toMatchObject({
        roundId,
        answered: i,
        itemIds: itemIds.slice(i),
      });
      const outcome = await ok(answer(item, roundId, { correct: i !== 1 }), day(i));
      expect(outcome.proofsEarned.includes('problemas')).toBe(i === 4);
    }
    expect(await round(day(6))).toMatchObject({ roundId: '', itemIds: [] });
  });

  test('a prova completada por um erro dá só os 40', async () => {
    const { roundId, itemIds } = await round();
    // A transferência antes, para o último ser um que pode errar.
    const [last, ...others] = itemIds;
    for (const item of others) await ok(answer(item, roundId));
    expect(await ok(answer(last ?? '', roundId, { correct: false }))).toMatchObject({
      correct: false,
      proofsEarned: ['problemas'],
      xpGained: 40,
    });
  });

  test('recusa item repetido, categoria completa, rodada de outro ID e rodada encerrada', async () => {
    const { roundId, itemIds } = await round();
    const [r1, r2, n1] = itemIds;
    expect(await refusal(answer(r1 ?? '', 'R'.repeat(26)))).toBe('rodada_invalida');
    await ok(answer(r1 ?? '', roundId));
    expect(await refusal(answer(r1 ?? '', roundId))).toBe('rodada_invalida');
    await ok(answer(r2 ?? '', roundId));
    expect(await refusal(answer(problem(5), roundId))).toBe('rodada_invalida'); // a 3ª rotineira
    await ok(input(n1 ?? '', { roundId, viewedSolution: true }));
    expect(await refusal(answer(problem(4), roundId))).toBe('rodada_invalida');
    const fresh = await round();
    expect(fresh).toMatchObject({ answered: 0 });
    expect(fresh.roundId).not.toBe(roundId);
    expect(fresh.itemIds).toEqual([5, 6, 3, 7, 4].map(problem));
  });

  test('quem chega com a hora velha entra depois e não perde a prova', async () => {
    const { roundId, itemIds } = await round();
    const [last, ...others] = itemIds;
    for (const item of others) await ok(answer(item, roundId), day(0, 0.001));
    const late = answer(last ?? '', roundId);
    expect((await ok(late)).proofsEarned).toContain('problemas');
    expect((await savedLog(late.id))?.reviewedAt).toBe(
      new Date(Date.parse(day(0, 0.001)) + others.length).toISOString(),
    );
  });

  test('inédito da mesma categoria vale, mesmo não sendo o escolhido', async () => {
    const { roundId } = await round();
    await ok(answer(problem(9), roundId)); // a outra de transferência
    expect(await round()).toMatchObject({ roundId, answered: 1 });
  });
});

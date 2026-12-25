import { afterEach, beforeEach, describe, expect, test } from 'vitest';
import { rebuildMemory } from '../rebuild-memory';
import { baseRows, insertRow, openMigratedDrizzle, type Row } from '../test-db';
import { getStateSnapshot } from './snapshot';

const NOW = '2026-01-10T12:00:00.000Z';
const TIMEZONE = 'America/Sao_Paulo';

let db: Awaited<ReturnType<typeof openMigratedDrizzle>>;
beforeEach(async () => {
  db = await openMigratedDrizzle();
});
afterEach(() => {
  db.$client.close();
});

const snapshot = () => getStateSnapshot(db, NOW, TIMEZONE);

async function addContent() {
  await insertRow(db.$client, 'programs', baseRows.programs);
  await insertRow(db.$client, 'subjects', baseRows.subjects);
  await insertRow(db.$client, 'skills', baseRows.skills);
  await insertRow(db.$client, 'items', baseRows.items);
}

const addLog = (id: string, row: Row = {}) =>
  insertRow(db.$client, 'review_logs', { ...baseRows.review_logs, id, ...row });

const addCard = () =>
  insertRow(db.$client, 'items', { ...baseRows.items, id: 'card-1', kind: 'cartao' });

test('banco vazio devolve listas vazias', async () => {
  expect(await snapshot()).toEqual({
    now: NOW,
    timezone: TIMEZONE,
    skills: [],
    memory: [],
    traps: [],
    subjects: [],
    attempts: [],
  });
});

test('conteúdo sem histórico: Ofício sem prova nem erro, item sem cartão', async () => {
  await addContent();
  const { skills, memory, attempts } = await snapshot();
  expect(skills).toEqual([
    {
      id: 'skill-1',
      subjectId: 'subject-1',
      name: 'Ofício de teste',
      depth: 1,
      prereqIds: [],
      notApplicable: [],
      proofs: [],
      errors: [],
      estimatedMinutes: 20,
      hasStudy: false,
    },
  ]);
  expect(memory).toMatchObject([{ itemId: 'item-1', card: null }]);
  expect(attempts).toEqual([]);
});

test.each([
  ['explicação', { study_explanation: 'Texto.' }, true],
  ['orientações', { study_guidance: 'Comece por aqui.' }, true],
  ['recomendação', { study_recommendations_json: '[{"material_id":"m"}]' }, true],
  ['dúvida', { study_faq_json: '[{"question":"P?","answer":"R."}]' }, true],
  [
    'só espaços e quebras de linha',
    { study_explanation: ' \n\t\r\n ', study_guidance: '  ' },
    false,
  ],
  ['listas vazias', { study_recommendations_json: '[]', study_faq_json: '[]' }, false],
])('texto de estudo: %s', async (_name, study: Row, expected) => {
  await insertRow(db.$client, 'programs', baseRows.programs);
  await insertRow(db.$client, 'subjects', baseRows.subjects);
  await insertRow(db.$client, 'skills', { ...baseRows.skills, ...study });
  expect((await snapshot()).skills.map((skill) => skill.hasStudy)).toEqual([expected]);
});

test('só exercício válido errado entra em errors', async () => {
  await addContent();
  await addCard();
  await addLog('log-1', { correct: 0, reviewed_at: '2026-01-02T12:00:00.000Z' });
  await addLog('log-2', { correct: 0, viewed_solution: 1 });
  await addLog('log-3', { correct: 0, item_id: 'card-1', grade: 1, attempt: 3 });
  await addLog('log-4', { correct: 1 });
  const { skills, attempts } = await snapshot();
  expect(skills[0]?.errors).toEqual(['2026-01-02T12:00:00.000Z']);
  expect(attempts).toHaveLength(4);
});

test('tentativas em ordem de data e, no empate, de ID', async () => {
  await addContent();
  await addCard();
  await addLog('log-c', { reviewed_at: '2026-01-03T12:00:00.000Z' });
  await addLog('log-b', { item_id: 'card-1', grade: 2, attempt: 2 });
  await addLog('log-a');
  const { attempts } = await snapshot();
  expect(attempts.map((a) => [a.kind, a.at.slice(0, 10), a.grade, a.cardTry])).toEqual([
    ['exercicio', '2026-01-01', null, null],
    ['cartao', '2026-01-01', 2, 2],
    ['exercicio', '2026-01-03', null, null],
  ]);
});

test('openedAt só aparece na tentativa que tem abertura (D-125)', async () => {
  await addContent();
  const opened = '2026-01-06T02:50:00.000Z';
  await insertRow(db.$client, 'item_openings', { ...baseRows.item_openings, opened_at: opened });
  await addLog('log-a');
  await addLog('log-b', {
    reviewed_at: '2026-01-06T03:05:00.000Z',
    opening_id: 'opening-1',
    opened_at: opened,
  });
  const { attempts } = await snapshot();
  expect(attempts[0]).not.toHaveProperty('openedAt');
  expect(attempts[1]).toMatchObject({ at: '2026-01-06T03:05:00.000Z', openedAt: opened });
});

test('uma tentativa pode levar duas provas, e só o tamanho do texto sai', async () => {
  await addContent();
  await db.$client.execute("UPDATE items SET kind = 'aberta', options_json = NULL");
  await addLog('log-1', { response: '  resposta  ' });
  await insertRow(db.$client, 'proofs', { ...baseRows.proofs, kind: 'autonomia' });
  await insertRow(db.$client, 'proofs', baseRows.proofs);
  const { skills, attempts } = await snapshot();
  expect(attempts).toMatchObject([{ writtenChars: 8, proofsEarned: ['autonomia', 'conceitual'] }]);
  expect(JSON.stringify(attempts)).not.toContain('resposta');
  expect(skills[0]?.proofs.map((p) => p.itemId)).toEqual(['item-1', 'item-1']);
});

test('em item com alternativas, as marcadas não contam como texto escrito', async () => {
  await addContent();
  await addLog('log-1', { response: '[1,2,0]' });
  expect((await snapshot()).attempts).toMatchObject([{ writtenChars: 0 }]);
});

test('item arquivado sai da memória, mas a tentativa dele fica', async () => {
  await addContent();
  await addLog('log-1');
  await db.$client.execute({ sql: 'UPDATE items SET archived_at = ?', args: [NOW] });
  const { memory, attempts } = await snapshot();
  expect(memory).toEqual([]);
  expect(attempts).toHaveLength(1);
});

describe('armadilhas (D-124)', () => {
  // Cartão de alternativas ligado ao exercício `item-1`; a alternativa 2 engana.
  const trap = (id: string, row: Row = {}): Row => ({
    ...baseRows.items,
    id,
    kind: 'cartao',
    answer: '0',
    trap_of: 'item-1',
    trap_lure: 2,
    ...row,
  });

  test('a armadilha sai de memory e entra em traps; a tentativa nela é de cartão', async () => {
    await addContent();
    await insertRow(db.$client, 'items', trap('trap-1'));
    await addLog('log-trap', { item_id: 'trap-1', correct: 0 });
    const { memory, traps, attempts, skills } = await snapshot();
    expect(memory.map(({ itemId }) => itemId)).toEqual(['item-1']);
    expect(traps).toEqual([
      { itemId: 'trap-1', skillId: 'skill-1', trapOf: 'item-1', archived: false, card: null },
    ]);
    expect(attempts).toMatchObject([{ itemId: 'trap-1', kind: 'cartao' }]);
    // Erro na armadilha não vai para o reforço: é cartão.
    expect(skills[0]?.errors).toEqual([]);
  });

  test('armadilha arquivada fica, marcada; a de origem arquivada sai', async () => {
    await addContent();
    await insertRow(db.$client, 'items', { ...baseRows.items, id: 'item-2' });
    await insertRow(db.$client, 'items', trap('trap-2', { archived_at: NOW }));
    await insertRow(db.$client, 'items', trap('trap-1'));
    await insertRow(db.$client, 'items', trap('trap-3', { trap_of: 'item-2' }));
    await db.$client.execute(
      "UPDATE items SET archived_at = '2026-01-09T12:00:00.000Z' WHERE id = 'item-2'",
    );
    const { memory, traps } = await snapshot();
    expect(memory.map(({ itemId }) => itemId)).toEqual(['item-1']);
    expect(traps).toEqual([
      { itemId: 'trap-1', skillId: 'skill-1', trapOf: 'item-1', archived: false, card: null },
      { itemId: 'trap-2', skillId: 'skill-1', trapOf: 'item-1', archived: true, card: null },
    ]);
  });

  test('o cartão da armadilha vem do memory_states refeito pelo rebuild (D-130)', async () => {
    await addContent();
    await insertRow(db.$client, 'items', trap('trap-1'));
    await addLog('log-trap', { item_id: 'trap-1', correct: 1, grade: 3, attempt: 1 });
    await rebuildMemory(db, { saveProofs: false });
    const [found] = (await snapshot()).traps;
    expect(found?.card).toMatchObject({ reps: 1, lastReviewAt: baseRows.review_logs.reviewed_at });
    expect(Date.parse(found?.card?.dueAt ?? '')).toBeGreaterThan(
      Date.parse(String(baseRows.review_logs.reviewed_at)),
    );
  });
});

test('cartão incompleto no banco é "sem revisão agendada"', async () => {
  await addContent();
  // A linha de base não tem data nem estabilidade.
  await insertRow(db.$client, 'memory_states', baseRows.memory_states);
  expect((await snapshot()).memory[0]?.card).toBeNull();
});

test('matéria arquivada fica no snapshot, marcada, com os Ofícios dela', async () => {
  await addContent();
  expect((await snapshot()).subjects).toEqual([{ id: 'subject-1', weight: 0, archived: false }]);
  await db.$client.execute({ sql: 'UPDATE subjects SET archived_at = ?', args: [NOW] });
  const { subjects, skills } = await snapshot();
  expect(subjects).toEqual([{ id: 'subject-1', weight: 0, archived: true }]);
  expect(skills).toHaveLength(1);
});

test('Explicação: `correct` sai null, mesmo com 1 gravado, e não vira erro; a rodada sai junto', async () => {
  await addContent();
  await insertRow(db.$client, 'items', {
    ...baseRows.items,
    id: 'texto',
    kind: 'aberta',
    options_json: null,
    dimension: 'explicacao',
    followup: 'E se...?',
    rubric_json: '{}',
  });
  await addLog('log-1', { item_id: 'texto', correct: 0 });
  await addLog('log-2', { item_id: 'texto', correct: 1 });
  await addLog('log-3', { correct: 0, round_id: 'rodada' });
  const { skills, attempts } = await snapshot();
  expect(attempts.map((a) => [a.correct, a.roundId])).toEqual([
    [null, null],
    [null, null],
    [false, 'rodada'],
  ]);
  expect(skills[0]?.errors).toHaveLength(1);
});

describe('Explicação esperando a nota (awaitingGrade)', () => {
  const addExplanation = () =>
    insertRow(db.$client, 'items', {
      ...baseRows.items,
      id: 'texto',
      kind: 'aberta',
      options_json: null,
      dimension: 'explicacao',
      followup: 'E se...?',
      rubric_json: '{}',
    });
  const addGrade = (ranAt: string) =>
    insertRow(db.$client, 'imports', { ...baseRows.imports, ran_at: ranAt }).then(() =>
      insertRow(db.$client, 'explanation_grades', baseRows.explanation_grades),
    );
  const awaiting = async () => (await snapshot()).attempts.map((a) => a.awaitingGrade);

  beforeEach(async () => {
    await addContent();
    await addExplanation();
  });

  test('sem nota: aguarda', async () => {
    await addLog('log-1', { item_id: 'texto', correct: 0 });
    expect(await awaiting()).toEqual([true]);
  });

  test('com a nota importada até `now`: não aguarda', async () => {
    await addLog('log-1', { item_id: 'texto', correct: 0 });
    await addGrade(NOW);
    expect(await awaiting()).toEqual([false]);
  });

  test('com a nota importada depois de `now`: ainda aguarda', async () => {
    await addLog('log-1', { item_id: 'texto', correct: 0 });
    await addGrade('2026-01-10T12:00:01.000Z');
    expect(await awaiting()).toEqual([true]);
  });

  test('com a solução vista ou em outra dimensão: não aguarda', async () => {
    await addLog('log-1', { item_id: 'texto', correct: 0, viewed_solution: 1 });
    await addLog('log-2', { correct: 0 });
    await addLog('log-3', { correct: 1 });
    expect(await awaiting()).toEqual([false, false, false]);
  });
});

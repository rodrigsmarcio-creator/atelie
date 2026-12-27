import { describe, expect, test } from 'vitest';
import fixture from '../../test/fixtures/seed.json';
import { makeAttempt, makeItem, makeSkill, makeState, NOW } from '../testing/builders';
import { expectDeterministic } from '../testing/expect-deterministic';
import type { Attempt, ItemCategory, MemoryItem, StateSnapshot } from '../types';
import { planSession } from './session';
import { checkWaiting, stalledDimensions } from './waiting';

// Ofício aguardando (docs/03-gregor.md, seção 5; D-119).

const YESTERDAY = '2026-12-14T15:00:00.000Z';
const JANE = 'Explicação: esperando a nota da Jane';
const NO_PROBLEMS = 'Resolução de problemas: sem problemas novos';

// W já provou o resto: só faltam a Explicação e os problemas.
const almost = (id: string, overrides: Parameters<typeof makeSkill>[0] = {}) =>
  makeSkill({
    id,
    name: `Ofício ${id}`,
    proofs: ['conceitual', 'fluencia', 'autonomia'],
    ...overrides,
  });
const onlyExplanation = (id: string) => almost(id, { notApplicable: ['problemas'] });
const onlyProblems = (id: string) => almost(id, { notApplicable: ['explicacao'] });

const explanationItem = (skillId: string): MemoryItem =>
  makeItem(`${skillId}-expl`, { skillId, dimension: 'explicacao' });
const explained = (skillId: string, at: string, overrides: Partial<Attempt> = {}): Attempt =>
  makeAttempt(`${skillId}-expl`, at, { skillId, correct: null, awaitingGrade: true, ...overrides });

// `count` itens de Fluência ativos; a prova pede 6 diferentes (D-121).
const fluencyItems = (skillId: string, count: number): MemoryItem[] =>
  Array.from({ length: count }, (_, i) =>
    makeItem(`${skillId}-f${i + 1}`, { skillId, dimension: 'fluencia' }),
  );

const problem = (skillId: string, n: number, category: ItemCategory): MemoryItem =>
  makeItem(`${skillId}-p${n}`, { skillId, dimension: 'problemas', category });
// Uma rodada inteira de inéditos: 2 rotineiros, 2 não rotineiros e 1 de transferência.
const fullRound = (skillId: string): MemoryItem[] => [
  problem(skillId, 1, 'rotineira'),
  problem(skillId, 2, 'rotineira'),
  problem(skillId, 3, 'nao_rotineira'),
  problem(skillId, 4, 'nao_rotineira'),
  problem(skillId, 5, 'transferencia'),
];

// O próximo Ofício, com a Compreensão conceitual por fazer: nunca aguarda.
const next = makeSkill({ id: 'N', name: 'Próximo' });

const studied = (state: StateSnapshot) =>
  planSession(state, 'completa').blocks[1]?.items.map((item) => item.skillId);

describe('a Explicação espera a nota da Jane', () => {
  const state = makeState({
    skills: [onlyExplanation('W'), next],
    memory: [explanationItem('W')],
    attempts: [explained('W', YESTERDAY)],
  });

  test('aguarda, sai do bloco 2 e o próximo entra no lugar', () => {
    const session = planSession(state, 'completa');
    expect(session.waiting).toEqual([
      { skillId: 'W', causes: ['nota_da_jane'], since: YESTERDAY, reason: [JANE] },
    ]);
    expect(studied(state)).toEqual(['N']);
    expect(session.blocks[1]?.reason).toEqual([
      '1 Ofício para estudar',
      '1 Ofício aguardando, fora do bloco',
    ]);
  });

  test('reprovada (a mais recente sem nota pendente): volta ao bloco 2 como em andamento', () => {
    const failed = { ...state, attempts: [explained('W', YESTERDAY, { awaitingGrade: false })] };
    const session = planSession(failed, 'completa');
    expect(session.waiting).toEqual([]);
    expect(session.blocks[1]?.items[0]).toMatchObject({ skillId: 'W' });
    expect(session.blocks[1]?.items[0]?.reason).toContain('Ofício em andamento');
  });

  test('uma antiga sem nota e a mais recente reprovada: não aguarda', () => {
    const attempts = [
      explained('W', '2026-12-10T15:00:00.000Z'),
      explained('W', YESTERDAY, { awaitingGrade: false }),
    ];
    expect(checkWaiting(onlyExplanation('W'), { ...state, attempts }).waiting).toBeNull();
  });

  test('só com a solução vista: não aguarda', () => {
    const attempts = [explained('W', YESTERDAY, { viewedSolution: true, awaitingGrade: false })];
    expect(checkWaiting(onlyExplanation('W'), { ...state, attempts }).waiting).toBeNull();
  });

  test('enviada sem nota e depois vista com a solução: continua aguardando a primeira', () => {
    const attempts = [
      explained('W', '2026-12-13T15:00:00.000Z'),
      explained('W', YESTERDAY, { viewedSolution: true, awaitingGrade: false }),
    ];
    expect(checkWaiting(onlyExplanation('W'), { ...state, attempts }).waiting).toMatchObject({
      causes: ['nota_da_jane'],
      since: '2026-12-13T15:00:00.000Z',
    });
  });

  test('a tentativa vale mesmo 30 s depois de `now`', () => {
    const soon = '2026-12-15T15:00:30.000Z';
    const attempts = [explained('W', soon)];
    expect(checkWaiting(onlyExplanation('W'), { ...state, attempts }).waiting?.since).toBe(soon);
  });

  test('Explicação já provada não espera', () => {
    const skill = makeSkill({
      id: 'W',
      proofs: ['conceitual', 'fluencia', 'autonomia', 'explicacao'],
      notApplicable: ['problemas'],
    });
    expect(stalledDimensions(skill, state)).toEqual({});
  });
});

describe('sem problemas novos', () => {
  test('sem nenhum problema inédito: aguarda, com o que falta para a Jane gerar', () => {
    const state = makeState({
      skills: [onlyProblems('W'), next],
      attempts: [makeAttempt('x', NOW)],
    });
    expect(planSession(state, 'completa').waiting).toEqual([
      {
        skillId: 'W',
        causes: ['sem_problemas'],
        since: null,
        reason: [
          NO_PROBLEMS,
          'faltam problemas inéditos: 2 rotineiros, 2 não rotineiros, 1 de transferência',
        ],
      },
    ]);
    expect(studied(state)).toEqual(['N']);
  });

  test('rodada de 5 terminada sem a prova e sem inéditos: aguarda', () => {
    const attempts = fullRound('W').map((item) =>
      makeAttempt(item.itemId, YESTERDAY, { skillId: 'W', correct: false, roundId: 'r1' }),
    );
    const state = makeState({
      skills: [onlyProblems('W'), next],
      memory: fullRound('W'),
      attempts,
    });
    expect(planSession(state, 'completa').waiting.map((w) => w.causes)).toEqual([
      ['sem_problemas'],
    ]);
  });

  test('rodada começada com 2 de 5 e inéditos para completar: não aguarda (D-100)', () => {
    const memory = fullRound('W');
    const attempts = memory
      .slice(0, 2)
      .map((item) => makeAttempt(item.itemId, YESTERDAY, { skillId: 'W', roundId: 'r1' }));
    const state = makeState({ skills: [onlyProblems('W'), next], memory, attempts });
    expect(planSession(state, 'completa').waiting).toEqual([]);
    expect(studied(state)).toContain('W');
  });

  test('problemas novos chegam: volta ao bloco 2', () => {
    const state = makeState({
      skills: [onlyProblems('W'), next],
      memory: fullRound('W'),
      attempts: [makeAttempt('x', NOW)],
    });
    expect(planSession(state, 'completa').waiting).toEqual([]);
    expect(studied(state)?.[0]).toBe('W');
  });
});

describe('as duas causas e as outras provas', () => {
  test('Explicação esperando e sem problemas: duas causas, na ordem das dimensões', () => {
    const state = makeState({
      skills: [almost('W'), next],
      memory: [explanationItem('W')],
      attempts: [explained('W', YESTERDAY)],
    });
    const [waiting] = planSession(state, 'completa').waiting;
    expect(waiting?.causes).toEqual(['sem_problemas', 'nota_da_jane']);
    expect(waiting?.since).toBe(YESTERDAY);
    expect(waiting?.reason[0]).toBe(NO_PROBLEMS);
    expect(waiting?.reason).toContain(JANE);
  });

  test('Fluência por fazer: fica no bloco 2, com a linha da dimensão parada', () => {
    const skill = makeSkill({
      id: 'W',
      proofs: ['conceitual', 'autonomia'],
      notApplicable: ['problemas'],
    });
    const state = makeState({
      skills: [skill],
      memory: [explanationItem('W'), ...fluencyItems('W', 6)],
      attempts: [explained('W', YESTERDAY)],
    });
    const session = planSession(state, 'completa');
    expect(session.waiting).toEqual([]);
    expect(session.blocks[1]?.items[0]?.skillId).toBe('W');
    expect(session.blocks[1]?.items[0]?.reason).toContain(JANE);
    expect(stalledDimensions(skill, state)).toEqual({
      explicacao: { cause: 'nota_da_jane', lacking: null, reason: [JANE] },
    });
  });

  test('a lista sai na ordem da seção 4: maior peso antes', () => {
    const state = makeState({
      subjects: [
        { id: 'leve', weight: 30, archived: false },
        { id: 'pesada', weight: 70, archived: false },
      ],
      skills: [
        { ...onlyProblems('A'), subjectId: 'leve' },
        { ...onlyProblems('B'), subjectId: 'pesada' },
      ],
      attempts: [makeAttempt('x', NOW)],
    });
    expect(planSession(state, 'completa').waiting.map((w) => w.skillId)).toEqual(['B', 'A']);
  });
});

describe('Fluência sem exercícios diferentes para a prova (D-121)', () => {
  // W já provou o resto: só falta a Fluência.
  const onlyFluency = makeSkill({
    id: 'W',
    name: 'Ofício W',
    proofs: ['conceitual', 'autonomia'],
    notApplicable: ['problemas', 'explicacao'],
  });
  const stateWith = (count: number) =>
    makeState({ skills: [onlyFluency, next], memory: fluencyItems('W', count) });

  test.each([
    [0, 'faltam 6 exercícios de Fluência: peça à Jane'],
    [1, 'faltam 5 exercícios de Fluência: peça à Jane'],
    [5, 'falta 1 exercício de Fluência: peça à Jane'],
  ])('%i itens ativos: aguarda, com quantos faltam', (count, lacking) => {
    const session = planSession(stateWith(count), 'completa');
    expect(session.waiting).toEqual([
      {
        skillId: 'W',
        causes: ['sem_exercicios'],
        since: null,
        reason: ['Fluência procedimental: sem exercícios diferentes para a prova', lacking],
      },
    ]);
    expect(studied(stateWith(count))).toEqual(['N']);
    expect(stalledDimensions(onlyFluency, stateWith(count)).fluencia?.lacking).toBe(6 - count);
  });

  test('6 itens ativos: fica no bloco 2', () => {
    const state = stateWith(6);
    expect(stalledDimensions(onlyFluency, state)).toEqual({});
    expect(planSession(state, 'completa').waiting).toEqual([]);
    expect(studied(state)?.[0]).toBe('W');
  });

  test('item de outro Ofício ou de outra dimensão não conta', () => {
    const memory = [
      ...fluencyItems('W', 5),
      makeItem('N-f1', { skillId: 'N', dimension: 'fluencia' }),
      makeItem('W-c1', { skillId: 'W', dimension: 'conceitual' }),
    ];
    const state = makeState({ skills: [onlyFluency, next], memory });
    expect(stalledDimensions(onlyFluency, state).fluencia?.cause).toBe('sem_exercicios');
  });

  test('Fluência já provada não para', () => {
    const proven = makeSkill({
      id: 'W',
      proofs: ['conceitual', 'autonomia', 'fluencia'],
      notApplicable: ['problemas', 'explicacao'],
    });
    expect(stalledDimensions(proven, stateWith(0))).toEqual({});
  });

  test('com a Compreensão conceitual por fazer: fica no bloco 2, com a linha da Fluência', () => {
    const skill = makeSkill({ id: 'W', name: 'Ofício W' });
    const state = makeState({ skills: [skill], memory: fluencyItems('W', 2) });
    const session = planSession(state, 'completa');
    expect(session.waiting).toEqual([]);
    expect(session.blocks[1]?.items[0]?.reason).toContain(
      'faltam 4 exercícios de Fluência: peça à Jane',
    );
  });
});

describe('todos aguardando', () => {
  test('bloco 2 pulado com o motivo; revisão, reforço e cartões seguem', () => {
    const state = makeState({
      skills: [onlyExplanation('W'), { ...onlyProblems('V'), errors: [YESTERDAY] }],
      memory: [
        explanationItem('W'),
        makeItem('w-due', { skillId: 'W', dimension: 'conceitual', dueAt: YESTERDAY }),
        makeItem('v-wrong', { skillId: 'V', dimension: 'conceitual' }),
        makeItem('w-card', { skillId: 'W', kind: 'cartao', dueAt: YESTERDAY }),
      ],
      attempts: [
        explained('W', YESTERDAY),
        makeAttempt('v-wrong', YESTERDAY, { skillId: 'V', correct: false }),
      ],
    });
    const session = planSession(state, 'completa');
    expect(session.blocks.map((block) => block.skipped)).toEqual([false, true, false, false]);
    expect(session.blocks[1]?.reason).toEqual(['nenhum Ofício para estudar: 2 aguardando']);
    expect(session.waiting.map((w) => w.skillId)).toEqual(['V', 'W']);
    expect(session.blocks[0]?.items.map((item) => item.skillId)).toEqual(['W']);
    expect(session.blocks[2]?.items.map((item) => item.skillId)).toEqual(['V']);
    expect(session.blocks[3]?.items.map((item) => item.skillId)).toEqual(['W']);
  });

  test('o aguardando não dá prioridade de pré-requisito na revisão', () => {
    const prereq = makeSkill({
      id: 'P',
      proofs: ['conceitual', 'autonomia', 'fluencia', 'problemas', 'explicacao'],
    });
    const state = makeState({
      skills: [prereq, { ...onlyExplanation('W'), prereqIds: ['P'] }],
      memory: [explanationItem('W'), makeItem('p-due', { skillId: 'P', dueAt: YESTERDAY })],
      attempts: [explained('W', YESTERDAY)],
    });
    const [review] = planSession(state, 'completa').blocks;
    expect(review?.items[0]).toMatchObject({ skillId: 'P', breakdown: { preRequisito: 0 } });
    expect(review?.items[0]?.reason.join()).not.toContain('pré-requisito');
  });
});

describe('casos de borda e determinismo', () => {
  test.each([
    ['seed', fixture as StateSnapshot],
    ['usuário novo', makeState({ skills: [makeSkill({ id: 'W' }), next] })],
    ['sem tentativa, sem item, Árvore vazia', makeState()],
    ['snapshot vazio', makeState({ subjects: [] })],
  ])('%s: ninguém aguarda', (_name, state) => {
    expect(planSession(state, 'completa').waiting).toEqual([]);
  });

  test('mesma entrada, mesma saída', () => {
    const state = makeState({
      skills: [almost('W'), onlyProblems('V'), next],
      memory: [explanationItem('W')],
      attempts: [explained('W', YESTERDAY)],
    });
    expectDeterministic((input: StateSnapshot) => planSession(input, 'curta'), state);
  });
});

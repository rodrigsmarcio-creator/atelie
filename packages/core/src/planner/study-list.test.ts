import { describe, expect, test } from 'vitest';
import {
  makeAttempt,
  makeItem,
  makeSkill,
  makeState,
  makeTrap,
  NOW,
  seededRng,
} from '../testing/builders';
import type {
  Attempt,
  ItemCategory,
  MemoryItem,
  ProofKind,
  SkillState,
  StateSnapshot,
} from '../types';
import { fixationStates } from './fixation';
import { planSession } from './session';
import { studyList } from './study-list';

// A lista de exercícios do bloco 2 (docs/03-gregor.md, seção 5; D-122).

const YESTERDAY = '2026-12-14T15:00:00.000Z';
const daysAgo = (days: number) => new Date(Date.parse(NOW) - days * 86_400_000).toISOString();
const EARLIER_TODAY = '2026-12-15T13:00:00.000Z'; // 10h em São Paulo, antes de NOW

const CATEGORIES: ItemCategory[] = [
  'rotineira',
  'rotineira',
  'nao_rotineira',
  'nao_rotineira',
  'transferencia',
];

// Um Ofício completo: 2 conceituais, 6 de fluência, uma rodada de problemas, 1 geral e
// 1 Explicação. IDs em ordem alfabética dentro de cada dimensão.
const bank = (fluency = 6): MemoryItem[] => [
  makeItem('c1', { dimension: 'conceitual' }),
  makeItem('c2', { dimension: 'conceitual' }),
  ...Array.from({ length: fluency }, (_, i) => makeItem(`f${i + 1}`, { dimension: 'fluencia' })),
  ...CATEGORIES.map((category, i) => makeItem(`p${i + 1}`, { dimension: 'problemas', category })),
  makeItem('g1'),
  makeItem('x1', { dimension: 'explicacao' }),
];

const stateOf = (skill: SkillState, memory: MemoryItem[], attempts: Attempt[] = []) =>
  makeState({ skills: [skill], memory, attempts });

const list = (state: StateSnapshot, minutes: number, rng?: () => number) => {
  const skill = state.skills[0];
  if (skill === undefined) throw new Error('sem Ofício');
  return studyList(skill, state, minutes, rng);
};
const idsOf = (result: ReturnType<typeof list>) => result.exercises.map((e) => e.itemId);
const goalsOf = (result: ReturnType<typeof list>) => result.exercises.map((e) => e.goal);
const total = (result: ReturnType<typeof list>) =>
  result.exercises.reduce((sum, e) => sum + e.minutes, 0);

describe('ordem das dimensões', () => {
  test('sem nada provado: conceitual, fluência, problemas e Explicação; a prática por último', () => {
    const result = list(stateOf(makeSkill(), bank()), 60);
    expect(goalsOf(result)).toEqual([
      ...Array<ProofKind>(2).fill('conceitual'),
      ...Array<ProofKind>(6).fill('fluencia'),
      ...Array<ProofKind>(5).fill('problemas'),
      'explicacao',
      null,
    ]);
    expect(idsOf(result).at(-1)).toBe('g1');
    // A Autonomia não ganha item: qualquer acerto da lista a conquista.
    expect(result.reason).toEqual([
      '14 exercícios para as provas que faltam',
      'Autonomia: um acerto sem consultar, na lista, a conquista',
      '1 exercício de prática',
      'sobram 7 min',
    ]);
    expect(total(result)).toBe(53);
  });

  test('cada exercício traz minutos de ITEM_MINUTES, motivo e roundId só em problema', () => {
    const result = list(stateOf(makeSkill(), bank()), 60);
    const byGoal = new Map(result.exercises.map((e) => [e.goal, e]));
    expect(byGoal.get('conceitual')).toMatchObject({
      minutes: 2,
      roundId: null,
      reason: ['Compreensão conceitual: ainda não feito'],
    });
    expect(byGoal.get('problemas')).toMatchObject({
      minutes: 5,
      roundId: null,
      reason: ['Resolução de problemas: rodada nova'],
    });
    expect(byGoal.get('explicacao')).toMatchObject({ minutes: 10, roundId: null });
    expect(byGoal.get(null)?.reason).toEqual(['prática: exercício geral', 'ainda não feito']);
  });

  test('com a conceitual provada, a Explicação vem primeiro se ainda cabem 4 de Fluência', () => {
    const skill = makeSkill({ proofs: ['conceitual'] });
    const result = list(stateOf(skill, bank()), 25);
    expect(goalsOf(result).slice(0, 7)).toEqual([
      'explicacao',
      ...Array<ProofKind>(6).fill('fluencia'),
    ]);
    expect(result.reason).toContain(
      'Explicação primeiro: a nota da Jane vem enquanto pratica o resto',
    );
  });

  test('sem lugar para os 4 de Fluência depois dela, a Explicação fica na ordem canônica', () => {
    const skill = makeSkill({ proofs: ['conceitual'] });
    const result = list(stateOf(skill, bank()), 17);
    expect(goalsOf(result)).toEqual([...Array<ProofKind>(6).fill('fluencia'), 'problemas']);
    expect(result.reason.some((line) => line.startsWith('Explicação primeiro'))).toBe(false);
  });

  test('a Autonomia ganha item próprio só quando nada da lista a conquista', () => {
    // A Explicação vem primeiro (sem Fluência a fazer) e não conquista a Autonomia (D-100).
    const skill = makeSkill({ proofs: ['conceitual', 'fluencia', 'problemas'] });
    const result = list(stateOf(skill, bank()), 25);
    expect(result.exercises.slice(0, 2)).toMatchObject([
      { itemId: 'x1', goal: 'explicacao' },
      {
        itemId: 'g1',
        goal: 'autonomia',
        reason: ['Autonomia: um acerto sem consultar conquista a prova'],
      },
    ]);
  });
});

describe('dentro da dimensão', () => {
  test('nunca feito antes do feito; entre os feitos, a tentativa mais antiga', () => {
    const memory = ['c1', 'c2', 'c3'].map((id) => makeItem(id, { dimension: 'conceitual' }));
    const attempts = [
      makeAttempt('c1', YESTERDAY, { correct: false }),
      makeAttempt('c3', daysAgo(3)),
    ];
    const result = list(stateOf(makeSkill(), memory, attempts), 6);
    expect(idsOf(result)).toEqual(['c2', 'c3', 'c1']);
    expect(result.exercises.map((e) => e.reason)).toEqual([
      ['Compreensão conceitual: ainda não feito'],
      ['Compreensão conceitual: feito há 3 dias'],
      ['Compreensão conceitual: feito há 1 dia'],
    ]);
  });

  test('o acertado hoje não entra; o errado hoje volta, por último', () => {
    const memory = ['c1', 'c2', 'c3'].map((id) => makeItem(id, { dimension: 'conceitual' }));
    const attempts = [
      makeAttempt('c1', EARLIER_TODAY),
      makeAttempt('c2', EARLIER_TODAY, { correct: false }),
    ];
    expect(idsOf(list(stateOf(makeSkill(), memory, attempts), 20))).toEqual(['c3', 'c2']);
  });

  test('Fluência: não repete item e para no teto de 6 por dia', () => {
    const skill = makeSkill({ proofs: ['conceitual'], notApplicable: ['problemas', 'explicacao'] });
    const result = list(stateOf(skill, bank(8)), 60);
    const fluency = result.exercises.filter((e) => e.goal === 'fluencia').map((e) => e.itemId);
    expect(fluency).toEqual(['f1', 'f2', 'f3', 'f4', 'f5', 'f6']);
    expect(result.reason).toContain(
      'Fluência procedimental: até 6 exercícios hoje, pelo teto de 6 por dia',
    );
  });

  test('Fluência feita hoje desconta do teto e dos minutos', () => {
    const skill = makeSkill({ proofs: ['conceitual'], notApplicable: ['problemas', 'explicacao'] });
    const attempts = ['f1', 'f2'].map((id) => makeAttempt(id, EARLIER_TODAY));
    const result = list(stateOf(skill, bank(8), attempts), 60);
    expect(result.exercises.filter((e) => e.goal === 'fluencia').map((e) => e.itemId)).toEqual([
      'f3',
      'f4',
      'f5',
      'f6',
    ]);
    expect(result.reason).toContain('4 min já feitos hoje');
  });

  test('o desconto vale no fuso: 23h de ontem em São Paulo (02:00 UTC de hoje) não conta hoje', () => {
    const skill = makeSkill({ proofs: ['conceitual'], notApplicable: ['problemas', 'explicacao'] });
    const lateYesterday = '2026-12-15T02:00:00.000Z';
    const attempts = ['f1', 'f2'].map((id) => makeAttempt(id, lateYesterday));
    const result = list(stateOf(skill, bank(8), attempts), 60);
    expect(result.exercises.filter((e) => e.goal === 'fluencia')).toHaveLength(6);
    expect(result.reason.join()).not.toContain('já feitos hoje');
  });

  test('Fluência com os 6 do dia feitos: nenhuma, com o motivo', () => {
    const skill = makeSkill({ proofs: ['conceitual'], notApplicable: ['problemas', 'explicacao'] });
    const attempts = ['f1', 'f2', 'f3', 'f4', 'f5', 'f6'].map((id) =>
      makeAttempt(id, EARLIER_TODAY),
    );
    const result = list(stateOf(skill, bank(8), attempts), 60);
    expect(result.exercises.some((e) => e.goal === 'fluencia')).toBe(false);
    expect(result.reason).toContain('Fluência procedimental: o teto de 6 por dia já foi feito');
  });

  test('Explicação: uma por dia', () => {
    const skill = makeSkill({ proofs: ['conceitual', 'fluencia', 'problemas', 'autonomia'] });
    const memory = [...bank(), makeItem('x2', { dimension: 'explicacao' })];
    expect(goalsOf(list(stateOf(skill, memory), 30)).filter((g) => g === 'explicacao')).toEqual([
      'explicacao',
    ]);
    // Reprovada hoje (sem esperar a nota): a dimensão não para, mas a de hoje já foi.
    const attempts = [makeAttempt('x1', EARLIER_TODAY, { correct: null })];
    const result = list(stateOf(skill, memory, attempts), 30);
    expect(result.exercises.some((e) => e.goal === 'explicacao')).toBe(false);
    expect(result.reason).toContain('Explicação: já feita hoje');
  });
});

// O exercício guardado para a fixação volta à lista da prova que falta (D-144).
describe('exercício em fixação', () => {
  // Errado há 3 dias e acertado há 2: em fixação desde então, com o 1º teste vencido ontem.
  const fixing = (ids: string[], dimension: 'fluencia' | 'conceitual' | null = 'fluencia') => ({
    memory: ids.map((id) => makeItem(id, { dimension })),
    attempts: [
      ...ids.map((id) => makeAttempt(id, daysAgo(3), { correct: false })),
      ...ids.map((id) => makeAttempt(id, daysAgo(2))),
    ],
  });
  const F = ['f1', 'f2', 'f3', 'f4', 'f5', 'f6', 'f7'];
  const onlyFluency = makeSkill({ proofs: ['conceitual', 'problemas', 'autonomia', 'explicacao'] });
  const trapsOf = (ids: string[], archived = false) =>
    ids.map((id) => makeTrap(`t-${id}`, id, { archived }));

  test('todos em fixação: a lista traz os 6 do dia, com o motivo, e a armadilha segue no bloco 4', () => {
    const state = makeState({ skills: [onlyFluency], ...fixing(F), traps: trapsOf(F) });
    const result = list(state, 20);
    expect(idsOf(result)).toEqual(['f1', 'f2', 'f3', 'f4', 'f5', 'f6']);
    expect(goalsOf(result)).toEqual(Array<ProofKind>(6).fill('fluencia'));
    expect(result.exercises[0]?.reason).toEqual([
      'Fluência procedimental: feito há 2 dias',
      'guardado para a fixação: volta porque esta prova ainda falta',
    ]);
    const { blocks } = planSession(state, 'completa');
    expect(blocks[1]?.items[0]?.itemIds).toHaveLength(6);
    expect(blocks[3]?.items.flatMap((item) => item.itemIds).sort()).toEqual(
      F.map((id) => `t-${id}`),
    );
  });

  test('os livres vêm antes, e a fixação só completa o teto do dia', () => {
    const held = fixing(['f1', 'f2', 'f3', 'f4']);
    const free = ['f5', 'f6', 'f7', 'f8'];
    const state = makeState({
      skills: [onlyFluency],
      memory: [...held.memory, ...free.map((id) => makeItem(id, { dimension: 'fluencia' }))],
      attempts: [...held.attempts, ...free.map((id) => makeAttempt(id, YESTERDAY))],
      traps: trapsOf(['f1', 'f2', 'f3', 'f4']),
    });
    expect(idsOf(list(state, 20))).toEqual([...free, 'f1', 'f2']);
  });

  test('Compreensão conceitual: também volta', () => {
    const state = makeState({
      skills: [makeSkill({ proofs: ['autonomia'] })],
      ...fixing(['c1', 'c2'], 'conceitual'),
      traps: trapsOf(['c1', 'c2']),
    });
    expect(idsOf(list(state, 20))).toEqual(['c1', 'c2']);
  });

  test('Autonomia sem nenhum outro exercício: o em fixação serve', () => {
    const state = makeState({
      skills: [makeSkill({ proofs: ['conceitual', 'fluencia', 'problemas', 'explicacao'] })],
      ...fixing(['g1', 'g2'], null),
      traps: trapsOf(['g1', 'g2']),
    });
    const result = list(state, 20);
    expect(idsOf(result)).toEqual(['g1']);
    expect(goalsOf(result)).toEqual(['autonomia']);
  });

  test('dimensão já provada: continua fora, também da prática', () => {
    const state = makeState({
      skills: [makeSkill({ proofs: ['fluencia', 'autonomia'] })],
      ...fixing(F),
      traps: trapsOf(F),
    });
    expect(list(state, 20).exercises).toEqual([]);
  });

  test('sem armadilha ativa também volta, depois dos com armadilha', () => {
    const state = makeState({
      skills: [onlyFluency],
      ...fixing(F),
      traps: [...trapsOf(['f6', 'f7']), ...trapsOf(['f1'], true)],
    });
    expect(idsOf(list(state, 20))).toEqual(['f6', 'f7', 'f1', 'f2', 'f3', 'f4']);
  });

  test('sem armadilha, o item da lista não se repete no bloco 4', () => {
    const state = makeState({ skills: [onlyFluency], ...fixing(F) });
    const { blocks } = planSession(state, 'completa');
    const ids = blocks.flatMap((block) => block.items.flatMap((item) => item.itemIds));
    expect(blocks[1]?.items[0]?.itemIds).toHaveLength(6);
    expect(new Set(ids).size).toBe(ids.length);
  });

  test('com armadilha, respondê-lo na lista não é teste: o acerto não muda a fixação, o erro volta ao reforço', () => {
    const { memory, attempts } = fixing(['f1']);
    const base = { skills: [onlyFluency], memory, traps: trapsOf(['f1']) };
    const before = fixationStates(makeState({ ...base, attempts }));
    const answered = (correct: boolean) =>
      fixationStates(
        makeState({
          ...base,
          attempts: [...attempts, makeAttempt('f1', EARLIER_TODAY, { correct })],
        }),
      );
    expect(before[0]).toMatchObject({ phase: 'fixacao', hits: 0, daysLate: 1 });
    expect(answered(true)).toEqual(before);
    expect(answered(false)[0]).toMatchObject({ phase: 'reforco', testError: false });
  });
});

describe('rodada de problemas', () => {
  const skill = makeSkill({ proofs: ['conceitual', 'fluencia', 'autonomia', 'explicacao'] });

  test('a rodada do problemRound, inteira, com roundId null quando é nova', () => {
    const result = list(stateOf(skill, bank()), 25);
    expect(idsOf(result)).toEqual(['p1', 'p2', 'p3', 'p4', 'p5']);
    expect(result.exercises.every((e) => e.goal === 'problemas' && e.roundId === null)).toBe(true);
  });

  test('rodada começada: só o que falta, com o roundId dela', () => {
    const attempts = [
      makeAttempt('p1', YESTERDAY, { roundId: 'r1' }),
      makeAttempt('p3', YESTERDAY, { roundId: 'r1' }),
    ];
    const result = list(stateOf(skill, bank(), attempts), 25);
    expect(result.exercises.slice(0, 3)).toMatchObject([
      { itemId: 'p2', roundId: 'r1', reason: ['Resolução de problemas: rodada começada'] },
      { itemId: 'p4', roundId: 'r1' },
      { itemId: 'p5', roundId: 'r1' },
    ]);
  });

  test('cortada em 2 dias, a rodada continua com o mesmo roundId', () => {
    const problems = (result: ReturnType<typeof list>) =>
      result.exercises.filter((e) => e.goal === 'problemas');
    const day1 = list(stateOf(skill, bank()), 12);
    expect(problems(day1).map((e) => e.itemId)).toEqual(['p1', 'p2']);
    expect(day1.reason).toContain('entram 2 de 5 problemas da rodada');
    // O app dá o ID quando o aluno começa a rodada nova (D-093).
    const attempts = problems(day1).map((e) => makeAttempt(e.itemId, YESTERDAY, { roundId: 'r1' }));
    const day2 = list(stateOf(skill, bank(), attempts), 15);
    expect(problems(day2).map((e) => [e.itemId, e.roundId])).toEqual([
      ['p3', 'r1'],
      ['p4', 'r1'],
      ['p5', 'r1'],
    ]);
  });

  test('a prática nunca usa problema inédito, só o já tentado', () => {
    const proven = makeSkill({ proofs: ['conceitual', 'fluencia', 'problemas', 'autonomia'] });
    const attempts = [makeAttempt('p1', daysAgo(5))];
    const practice = list(stateOf(proven, bank(), attempts), 60).exercises.filter(
      (e) => e.goal === null,
    );
    expect(practice.map((e) => e.itemId)).toContain('p1');
    expect(practice.map((e) => e.itemId).filter((id) => id.startsWith('p'))).toEqual(['p1']);
    expect(practice.some((e) => e.itemId.startsWith('x'))).toBe(false);
  });
});

describe('corte pelos minutos', () => {
  test('pula o que não cabe e segue com o próximo', () => {
    // Falta a conceitual e a Explicação: a Explicação (10) não cabe nos 2 min que sobram.
    const skill = makeSkill({ proofs: ['fluencia', 'autonomia'], notApplicable: ['problemas'] });
    const memory = [
      makeItem('c1', { dimension: 'conceitual' }),
      makeItem('x1', { dimension: 'explicacao' }),
      makeItem('g1'),
    ];
    const result = list(stateOf(skill, memory), 4);
    expect(result.exercises.map((e) => [e.itemId, e.goal])).toEqual([
      ['c1', 'conceitual'],
      ['g1', null],
    ]);
    expect(result.reason).not.toContain('sobram 0 min');
  });

  test('o que sobra fica no motivo, e a soma nunca passa dos minutos', () => {
    for (const minutes of [0, 1, 3, 7, 10, 18, 25, 40]) {
      const result = list(stateOf(makeSkill(), bank()), minutes);
      expect(total(result), `${minutes} min`).toBeLessThanOrEqual(minutes);
      const left = minutes - total(result);
      expect(result.reason.includes(`sobram ${left} min`), `${minutes} min`).toBe(left > 0);
    }
  });

  test('Ofício de 10 min: a Fluência enche o dia e a Explicação fica para depois', () => {
    const skill = makeSkill({ proofs: ['conceitual'], notApplicable: ['problemas'] });
    expect(goalsOf(list(stateOf(skill, bank()), 10))).toEqual(Array<ProofKind>(5).fill('fluencia'));
    const late = makeSkill({ proofs: ['conceitual', 'fluencia', 'autonomia'] });
    const result = list(stateOf({ ...late, notApplicable: ['problemas'] }, bank()), 10);
    expect(result.exercises).toMatchObject([{ itemId: 'x1', goal: 'explicacao', minutes: 10 }]);
  });

  test('a fase Aprender sai antes: a sessão passa os minutos sem a leitura', () => {
    const skill = makeSkill({ hasStudy: true, estimatedMinutes: 20 });
    const session = planSession(stateOf(skill, bank()), 'completa');
    const item = session.blocks[1]?.items[0];
    expect(item).toMatchObject({ minutes: 20, learnMinutes: 10 });
    expect(item?.exercises).toEqual(list(stateOf(skill, bank()), 10).exercises);
  });

  test('plano refeito no meio do dia: desconta o feito e o bloco acaba', () => {
    const skill = makeSkill({ notApplicable: ['problemas'] });
    let state = stateOf(skill, bank());
    const minutes = 20;
    const done = new Set<string>();
    let spent = 0;
    for (let round = 0; round < 20; round++) {
      const [next] = list(state, minutes).exercises;
      if (next === undefined) break;
      expect(done.has(next.itemId)).toBe(false);
      done.add(next.itemId);
      spent += next.minutes;
      expect(spent).toBeLessThanOrEqual(minutes);
      const correct = next.goal === 'explicacao' ? null : true;
      state = {
        ...state,
        attempts: [...state.attempts, makeAttempt(next.itemId, EARLIER_TODAY, { correct })],
      };
    }
    const last = list(state, minutes);
    expect(last.exercises).toEqual([]);
    expect(last.reason).toContain(`${spent} min já feitos hoje`);
  });
});

describe('na sessão', () => {
  test('blocos 1 e 3 sem os itens do bloco 2, sem perder vencidos', () => {
    // A tem a conceitual por fazer: c1 vence hoje e c2 foi errado ontem. g1 vence hoje e não
    // é da lista (a Autonomia já tem quem a conquiste). B só tem um vencido.
    const a = makeSkill({ id: 'A', errors: [YESTERDAY] });
    const b = makeSkill({ id: 'B', proofs: ['conceitual'] });
    const memory = [
      makeItem('c1', { dimension: 'conceitual', dueAt: NOW }),
      makeItem('c2', { dimension: 'conceitual' }),
      makeItem('g1', { dueAt: NOW }),
      makeItem('b1', { skillId: 'B', dimension: 'conceitual', dueAt: NOW }),
    ];
    const attempts = [
      makeAttempt('c2', YESTERDAY, { correct: false }),
      makeAttempt('b1', daysAgo(6)),
    ];
    const session = planSession(makeState({ skills: [a, b], memory, attempts }), 'completa');
    const [review, study, reinforcement] = session.blocks;
    const ids = (items: { itemIds: string[] }[] | undefined) =>
      (items ?? []).flatMap((item) => item.itemIds);
    const listed = ids(study?.items.filter((item) => item.skillId === 'A'));
    expect(listed).toEqual(expect.arrayContaining(['c1', 'c2']));
    expect(listed).not.toContain('g1');
    for (const itemId of listed) {
      expect(ids(review?.items)).not.toContain(itemId);
      expect(ids(reinforcement?.items)).not.toContain(itemId);
    }
    // Cada vencido aparece uma vez, em algum bloco.
    const all = [...ids(review?.items), ...ids(study?.items), ...ids(reinforcement?.items)];
    for (const due of ['c1', 'g1', 'b1']) {
      expect(
        all.filter((id) => id === due),
        due,
      ).toHaveLength(1);
    }
  });

  test('Fluência no teto do dia: os blocos 1 e 3 não trazem a 7ª; ela volta amanhã', () => {
    // 4 de Fluência feitas hoje e a lista com mais 2: f7, errado ontem, iria ao reforço, e
    // f8, vencido hoje, à revisão.
    const skill = makeSkill({
      errors: [YESTERDAY],
      proofs: ['conceitual'],
      notApplicable: ['problemas', 'explicacao'],
    });
    const memory = bank(8).map((item) =>
      item.itemId === 'f8' ? makeItem('f8', { dimension: 'fluencia', dueAt: NOW }) : item,
    );
    const attempts = [
      ...['f1', 'f2', 'f3', 'f4'].map((id) => makeAttempt(id, EARLIER_TODAY)),
      makeAttempt('f7', YESTERDAY, { correct: false }),
      makeAttempt('f8', daysAgo(6)),
    ];
    const state = stateOf(skill, memory, attempts);
    const fluencyIds = memory.filter((m) => m.dimension === 'fluencia').map((m) => m.itemId);
    const [review, study, reinforcement] = planSession(state, 'completa').blocks;
    const ids = (block: typeof review) => (block?.items ?? []).flatMap((item) => item.itemIds);
    const fluencyIn = (block: typeof review) => ids(block).filter((id) => fluencyIds.includes(id));
    expect(fluencyIn(study)).toEqual(['f5', 'f6']);
    expect(fluencyIn(review)).toEqual([]);
    expect(fluencyIn(reinforcement)).toEqual([]);
    expect(review?.reason).toContain(
      'Ofício A: 1 exercício de Fluência para amanhã, pelo teto de 6 por dia',
    );
    expect(reinforcement?.reason).toContain(
      'Ofício A: 1 exercício de Fluência para amanhã, pelo teto de 6 por dia',
    );

    const tomorrow = planSession({ ...state, now: '2026-12-16T15:00:00.000Z' }, 'completa');
    const all = tomorrow.blocks.flatMap((block) => ids(block));
    expect(all).toEqual(expect.arrayContaining(['f7', 'f8']));
  });

  test('Fluência perto do teto: o reforço traz só o que falta para os 6 do dia', () => {
    // 4 de Fluência hoje; a lista de 4 min só tem lugar para a conceitual. f5, f6 e f7,
    // errados ontem, iriam ao reforço: entram 2.
    const skill = makeSkill({
      estimatedMinutes: 4,
      errors: [YESTERDAY],
      notApplicable: ['problemas', 'explicacao'],
    });
    const attempts = [
      ...['f1', 'f2', 'f3', 'f4'].map((id) => makeAttempt(id, EARLIER_TODAY)),
      ...['f5', 'f6', 'f7'].map((id) => makeAttempt(id, YESTERDAY, { correct: false })),
    ];
    const session = planSession(stateOf(skill, bank(8), attempts), 'completa');
    const [, study, reinforcement] = session.blocks;
    const fluency = (block: typeof study) =>
      (block?.items ?? []).flatMap((item) => item.itemIds).filter((id) => id.startsWith('f'));
    expect(fluency(study)).toEqual([]);
    expect(fluency(reinforcement)).toHaveLength(2);
    expect(reinforcement?.reason).toContain(
      'Ofício A: 1 exercício de Fluência para amanhã, pelo teto de 6 por dia',
    );
  });

  test('itemIds do bloco 2 são os da lista, na mesma ordem; nos outros, a lista é vazia', () => {
    const session = planSession(stateOf(makeSkill(), bank()), 'completa');
    for (const block of session.blocks) {
      for (const item of block.items) {
        if (block.kind === 'materia_nova') {
          expect(item.itemIds).toEqual(item.exercises.map((e) => e.itemId));
          expect(item.exercises.length).toBeGreaterThan(0);
        } else {
          expect(item.exercises).toEqual([]);
        }
      }
    }
  });

  test('dimensão sem item: a lista diz, e a prática enche o tempo', () => {
    // Faltam a conceitual e a Explicação, sem item; Fluência e problemas param sem item.
    const skill = makeSkill({ proofs: ['autonomia'] });
    const result = list(stateOf(skill, [makeItem('g1')]), 20);
    expect(result.exercises).toMatchObject([{ itemId: 'g1', goal: null }]);
    expect(result.reason.slice(0, 2)).toEqual([
      'nenhum exercício para as provas que faltam',
      '1 exercício de prática',
    ]);
  });

  test('a prática não tira do bloco 1 o vencido de hoje', () => {
    const skill = makeSkill({ proofs: ['conceitual', 'autonomia'], notApplicable: ['fluencia'] });
    const memory = [
      makeItem('c1', { dimension: 'conceitual', dueAt: NOW }),
      makeItem('c2', { dimension: 'conceitual' }),
    ];
    const attempts = [makeAttempt('c1', daysAgo(6)), makeAttempt('c2', daysAgo(6))];
    const session = planSession(stateOf(skill, memory, attempts), 'completa');
    expect(session.blocks[0]?.items.flatMap((item) => item.itemIds)).toEqual(['c1']);
    expect(session.blocks[1]?.items[0]?.exercises.map((e) => [e.itemId, e.goal])).toEqual([
      ['c2', null],
    ]);
  });
});

describe('determinismo', () => {
  const state = stateOf(makeSkill(), bank(), [makeAttempt('f6', YESTERDAY)]);

  test('mesma entrada, mesma lista; a ordem da entrada não importa', () => {
    expect(list(state, 40)).toEqual(list(state, 40));
    const reversed = { ...state, memory: [...state.memory].reverse() };
    expect(list(reversed, 40)).toEqual(list(state, 40));
  });

  test('rng só troca de lugar os nunca feitos dentro da dimensão e a rodada', () => {
    const plain = list(state, 40);
    const shuffledLists = [1, 2, 3, 4, 5].map((seed) => list(state, 40, seededRng(seed)));
    for (const result of shuffledLists) {
      expect(result.reason).toEqual(plain.reason);
      expect(goalsOf(result)).toEqual(goalsOf(plain));
      expect([...idsOf(result)].sort()).toEqual([...idsOf(plain)].sort());
      // O já feito (f6) não sai do lugar: é o último da Fluência.
      expect(idsOf(result).indexOf('f6')).toBe(idsOf(plain).indexOf('f6'));
      expect(idsOf(plain).indexOf('f6')).toBe(7);
    }
    expect(new Set(shuffledLists.map((r) => idsOf(r).join())).size).toBeGreaterThan(1);
    // Com a mesma semente, a mesma lista.
    expect(list(state, 40, seededRng(7))).toEqual(list(state, 40, seededRng(7)));
  });
});

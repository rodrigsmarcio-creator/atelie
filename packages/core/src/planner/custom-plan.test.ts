import { describe, expect, test } from 'vitest';
import fixture from '../../test/fixtures/seed.json';
import * as params from '../params';
import { makeAttempt, makeItem, makeSkill, makeState, NOW } from '../testing/builders';
import type { CustomPlan, DaySession, StateSnapshot } from '../types';
import { planSession, recommendPlan } from './session';
import { splitByWeight } from './split';

// As regras do plano personalizado (docs/03-gregor.md, seção 5; D-118, D-128).

const seed = fixture as StateSnapshot;
const CAL = 'SEEDCAL0000000000000000000';
const RED = 'SEEDRED0000000000000000000';

const block = (session: DaySession, kind: string) => {
  const found = session.blocks.find((candidate) => candidate.kind === kind);
  if (found === undefined) throw new Error(kind);
  return found;
};
const subjectOf = (skillId: string) => seed.skills.find((skill) => skill.id === skillId)?.subjectId;

describe('ajustes, nunca recusa', () => {
  const methodsOf = (plan: CustomPlan) => {
    const { methods, reason } = planSession(seed, plan).plan;
    return {
      minutes: Object.fromEntries(Object.entries(methods).map(([k, v]) => [k, v.minutes])),
      reason,
      methods,
    };
  };

  test('minutos inválidos viram 0, frações vão para baixo, acima do teto é cortado', () => {
    const { minutes, methods } = methodsOf({
      methods: { leitura: Number.NaN, exercicios: 12.7, revisoes: -5, cartoes: 999 },
    });
    expect(minutes.leitura).toBe(0);
    expect(minutes.exercicios).toBe(12);
    expect(minutes.revisoes).toBe(0);
    expect(methods.leitura.reason).toEqual([
      '0 min escolhidos',
      'leitura: valor inválido, vira 0 min',
    ]);
    expect(methods.exercicios.reason).toContain('exercícios: 12.7 min arredondados para 12');
    expect(methods.cartoes.reason).toContain(
      `cartões: 999 min acima de ${params.PLAN_MAX_MINUTES}, cortados no teto`,
    );
  });

  test('o teto corta o total depois da soma', () => {
    const { minutes, reason } = methodsOf({ methods: { exercicios: 200, cartoes: 200 } });
    expect(minutes).toEqual({ leitura: 0, exercicios: 120, revisoes: 0, cartoes: 120 });
    expect(reason).toContain('tempo total de 400 min acima de 240: cortado no teto');
  });

  test('método ausente com outro dado é 0; métodos escalados ao total escolhido', () => {
    const { minutes, reason, methods } = methodsOf({
      minutes: 30,
      methods: { exercicios: 30, revisoes: 10 },
    });
    expect(minutes).toEqual({ leitura: 0, exercicios: 23, revisoes: 7, cartoes: 0 });
    expect(reason).toContain('métodos ajustados de 40 para 30 min, o tempo total escolhido');
    expect(methods.leitura.reason).toEqual(['0 min: método não escolhido']);
    expect(methods.exercicios.reason).toEqual([
      '30 min escolhidos',
      'ajustado de 30 para 23 min, pelo tempo total',
    ]);
  });

  test('só o total: os métodos do recomendado na proporção do tempo escolhido', () => {
    const recommended = recommendPlan(seed, 'completa'); // 0 / 50 / 8 / 11
    const { minutes } = methodsOf({ minutes: 138 });
    expect(recommended.minutes).toBe(69);
    expect(minutes).toEqual({ leitura: 0, exercicios: 100, revisoes: 16, cartoes: 22 });
  });

  test('matéria repetida, inexistente ou arquivada sai, com motivo', () => {
    const state: StateSnapshot = {
      ...seed,
      subjects: [...seed.subjects, { id: 'ARQ', weight: 10, archived: true }],
    };
    const session = planSession(state, {
      subjects: [
        { subjectId: CAL },
        { subjectId: CAL },
        { subjectId: 'NADA' },
        { subjectId: 'ARQ' },
      ],
      methods: { exercicios: 30 },
    });
    expect(session.plan.reason).toEqual([
      'plano personalizado a partir da sessão Completa: 30 min',
      'matéria de "Derivada e regra da potência": repetida, vale a primeira',
      'matéria NADA: não existe, sai do plano',
      'matéria ARQ: arquivada, sai do plano',
    ]);
    expect(session.plan.subjects.map((s) => s.subjectId)).toEqual([CAL]);
  });

  test('minutos por matéria só valem com minutos em todas as escolhidas', () => {
    const session = planSession(seed, {
      subjects: [{ subjectId: CAL, minutes: 25 }, { subjectId: RED }],
      methods: { exercicios: 30 },
    });
    expect(session.plan.reason).toContain(
      'minutos por matéria só valem com minutos em todas as escolhidas: divisão pelo peso',
    );
    expect(session.plan.subjects.map((s) => s.reason[0])).toEqual([
      '18 min pelo peso 60 da matéria',
      '12 min pelo peso 40 da matéria',
    ]);
  });
});

describe('a sessão dentro do plano', () => {
  test('método com 0 min: o bloco é pulado com "fora do plano escolhido"', () => {
    const session = planSession(seed, { methods: { exercicios: 30 } });
    expect(session.blocks.map((b) => [b.skipped, b.reason[0]])).toEqual([
      [true, 'fora do plano escolhido: 0 min de revisões'],
      [false, '2 Ofícios para estudar'],
      [true, 'fora do plano escolhido: 0 min de revisões'],
      [true, 'fora do plano escolhido: 0 min de cartões'],
    ]);
    expect(block(session, 'materia_nova').minutes).toBe(30);
  });

  test('revisões repartidas 1:2 entre os blocos 1 e 3; o que o 1 não usa vai ao 3', () => {
    const session = planSession(seed, { methods: { revisoes: 30 } });
    const review = block(session, 'revisao_previa');
    const reinforcement = block(session, 'reforco');
    expect(review.minutes).toBeLessThanOrEqual(10);
    expect(review.minutes + reinforcement.minutes).toBeLessThanOrEqual(30);
    // No recomendado o reforço tem 2 min; aqui fica com os 20 dele mais a sobra do bloco 1.
    expect(reinforcement.minutes).toBeGreaterThanOrEqual(
      recommendPlan(seed, 'completa').methods.revisoes.minutes - review.minutes,
    );
  });

  test('minutos por matéria: a fatia é a escolhida, sem piso, com "N min escolhidos"', () => {
    const session = planSession(seed, {
      subjects: [
        { subjectId: CAL, minutes: 25 },
        { subjectId: RED, minutes: 5 },
      ],
      methods: { exercicios: 30 },
    });
    expect(session.plan.subjects.map((s) => [s.subjectId, s.minutes, s.reason[0]])).toEqual([
      [CAL, 25, '25 min escolhidos'],
      [RED, 5, '5 min escolhidos'],
    ]);
    // A soma bate com leitura + exercícios: o único aviso é o das revisões e cartões de fora.
    expect(session.notices.some((n) => n.startsWith('as matérias somam'))).toBe(false);
  });

  test('split: com `chosen`, sem piso e o motivo da proporção', () => {
    const slices = splitByWeight(
      [
        { subjectId: 'a', weight: 40 },
        { subjectId: 'b', weight: 20 },
      ],
      30,
      0,
      { rotation: false, chosen: true },
    );
    expect(slices.map((s) => [s.minutes, s.reason])).toEqual([
      [20, ['20 min, na proporção dos 40 min escolhidos']],
      [10, ['10 min, na proporção dos 20 min escolhidos']],
    ]);
  });

  test('só as matérias escolhidas, nos blocos 1 a 4; o resto vira aviso', () => {
    const session = planSession(seed, {
      subjects: [{ subjectId: CAL }],
      methods: { exercicios: 30, revisoes: 30, cartoes: 20 },
    });
    const study = block(session, 'materia_nova');
    expect(study.items.every((item) => subjectOf(item.skillId) === CAL)).toBe(true);
    for (const kind of ['reforco', 'cartoes']) {
      expect(block(session, kind).items.every((item) => subjectOf(item.skillId) === CAL)).toBe(
        true,
      );
    }
    expect(
      session.notices.some((n) => n.includes('de matéria fora do plano: inclua a matéria')),
    ).toBe(true);
  });

  test('a revisão pré-matéria traz o pré-requisito direto do bloco 2, de outra matéria', () => {
    const state = makeState({
      subjects: [
        { id: 'base', weight: 50, archived: false },
        { id: 'nova', weight: 50, archived: false },
      ],
      skills: [
        makeSkill({ id: 'B1', subjectId: 'base', proofs: ['conceitual', 'autonomia'] }),
        makeSkill({ id: 'N1', subjectId: 'nova', prereqIds: ['B1'] }),
      ],
      memory: [
        makeItem('b1', { skillId: 'B1', dueAt: NOW }),
        makeItem('n1', { skillId: 'N1', dimension: 'conceitual' }),
      ],
    });
    const session = planSession(state, {
      subjects: [{ subjectId: 'nova' }],
      methods: { exercicios: 20, revisoes: 6 },
    });
    expect(block(session, 'revisao_previa').items.map((i) => i.itemIds)).toEqual([['b1']]);
    expect(block(session, 'revisao_previa').items[0]?.reason).toContain(
      'pré-requisito de Ofício N1',
    );
  });

  test('leitura nos Ofícios com texto, inclusive na releitura; o que não cabe vira aviso', () => {
    const yesterday = new Date(Date.parse(NOW) - 86_400_000).toISOString();
    const state = makeState({
      skills: [
        makeSkill({ id: 'A', estimatedMinutes: 20, hasStudy: true }),
        makeSkill({ id: 'B', estimatedMinutes: 20 }),
      ],
      attempts: [makeAttempt('a0', yesterday)],
    });
    const session = planSession(state, { methods: { leitura: 30, exercicios: 10 } });
    const [first, second] = block(session, 'materia_nova').items;
    expect(first?.skillId).toBe('A');
    expect(first?.learnMinutes).toBe(20);
    expect(first?.reason).toContain('releitura: 20 min de leitura escolhidos');
    expect(second?.learnMinutes).toBe(0);
    expect(session.plan.methods.leitura.minutes).toBe(30);
    expect(session.notices).toContain(
      'a leitura coube em 20 dos 30 min escolhidos: o resto fica nos exercícios',
    );
  });

  test('sem Ofício com texto, a leitura fica nos exercícios, com aviso', () => {
    const session = planSession(seed, { methods: { leitura: 10, exercicios: 20 } });
    expect(block(session, 'materia_nova').items.every((i) => i.learnMinutes === 0)).toBe(true);
    expect(session.notices).toContain(
      'nenhum Ofício de hoje tem texto de estudo: os 10 min de leitura ficam nos exercícios',
    );
  });

  test('a soma das matérias diferente de leitura + exercícios vira aviso', () => {
    const session = planSession(seed, {
      subjects: [
        { subjectId: CAL, minutes: 30 },
        { subjectId: RED, minutes: 30 },
      ],
      methods: { exercicios: 30 },
    });
    expect(session.notices[0]).toBe(
      'as matérias somam 60 min e leitura + exercícios, 30: as matérias ficam na proporção dos minutos escolhidos',
    );
    expect(session.plan.subjects.map((s) => s.minutes)).toEqual([15, 15]);
  });

  test('o plano do mesmo jeito que o recomendado é a sessão do modo', () => {
    for (const mode of ['completa', 'curta'] as const) {
      const plan = recommendPlan(seed, mode);
      const echoed = planSession(seed, {
        mode,
        minutes: plan.minutes,
        subjects: plan.subjects.map(({ subjectId, minutes }) => ({ subjectId, minutes })),
        methods: Object.fromEntries(Object.entries(plan.methods).map(([k, v]) => [k, v.minutes])),
      });
      expect(echoed).toEqual(planSession(seed, mode));
    }
  });
});

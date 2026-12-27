import { describe, expect, test } from 'vitest';
import fixture from '../../test/fixtures/seed.json';
import * as params from '../params';
import { ALL_PROOFS, makeAttempt, makeItem, makeSkill, makeState, NOW } from '../testing/builders';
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
    const recommended = recommendPlan(seed, 'completa'); // 0 / 50 / 6 / 12
    const { minutes } = methodsOf({ minutes: 136 });
    expect(recommended.minutes).toBe(68);
    expect(minutes).toEqual({ leitura: 0, exercicios: 100, revisoes: 12, cartoes: 24 });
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
    ]);
    // O nome fica com a tela, pelo `subjectId` (D-123, D-138).
    expect(session.notices.filter((n) => n.subjectId !== null)).toEqual([
      { subjectId: CAL, text: 'repetida, vale a primeira' },
      { subjectId: 'NADA', text: 'não existe, sai do plano' },
      { subjectId: 'ARQ', text: 'arquivada, sai do plano' },
    ]);
    expect(JSON.stringify(session.notices)).not.toContain('matéria de');
    expect(session.plan.subjects.map((s) => s.subjectId)).toEqual([CAL]);
  });

  test('só a matéria arquivada escolhida: cai no recomendado, mas avisa', () => {
    const state = {
      ...seed,
      subjects: [...seed.subjects, { id: 'ARQ', weight: 0, archived: true }],
    };
    const session = planSession(state, { subjects: [{ subjectId: 'ARQ' }] });
    expect(session.plan.source).toBe('recomendado');
    expect(session.blocks).toEqual(planSession(state, 'completa').blocks);
    expect(session.notices).toEqual([{ subjectId: 'ARQ', text: 'arquivada, sai do plano' }]);
  });

  test('minutos da matéria arredondados ou cortados: o motivo vai sem o nome', () => {
    const session = planSession(seed, {
      subjects: [
        { subjectId: CAL, minutes: 20.5 },
        { subjectId: RED, minutes: 500 },
      ],
      methods: { exercicios: 30 },
    });
    const reasons = new Map(session.plan.subjects.map((s) => [s.subjectId, s.reason]));
    expect(reasons.get(CAL)).toContain('20.5 min arredondados para 20');
    expect(reasons.get(RED)).toContain('500 min acima de 240, cortados no teto');
    expect(JSON.stringify(session.plan)).not.toContain('matéria de');
  });

  test('matéria com minuto inválido sai, com o motivo e o `subjectId`', () => {
    const session = planSession(seed, {
      subjects: [{ subjectId: CAL }, { subjectId: RED, minutes: -1 }],
      methods: { exercicios: 30 },
    });
    expect(session.notices.filter((n) => n.subjectId === RED)).toEqual([
      { subjectId: RED, text: 'valor inválido, sai do plano' },
    ]);
  });

  test('matéria desmarcada (0 min) sai calada, sem aviso', () => {
    const session = planSession(seed, {
      subjects: [{ subjectId: CAL }, { subjectId: RED, minutes: 0 }],
      methods: { exercicios: 30 },
    });
    expect(session.notices.filter((n) => n.subjectId === RED)).toEqual([]);
    expect(session.plan.subjects.map((s) => s.subjectId)).not.toContain(RED);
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

  test('revisões vão primeiro às vencidas do bloco 1; o que sobra vai ao 3', () => {
    const session = planSession(seed, { methods: { revisoes: 30 } });
    const review = block(session, 'revisao_previa');
    const reinforcement = block(session, 'reforco');
    const recommended = planSession(seed, 'completa');
    // Todas as vencidas do recomendado entram no bloco 1; o reforço fica com o resto.
    expect(review.items.flatMap((i) => i.itemIds)).toEqual(
      expect.arrayContaining(block(recommended, 'revisao_previa').items.flatMap((i) => i.itemIds)),
    );
    expect(reinforcement.minutes).toBeLessThanOrEqual(30 - review.minutes);
    expect(review.minutes + reinforcement.minutes).toBeLessThanOrEqual(30);
  });

  // Ofício A provado com as vencidas `due`; Ofício W provado, com erro ontem em `wrong`. Dois
  // cartões vencidos de A enchem os 3 min de cartões, para o aviso de sobra só falar de revisões.
  function reviewsState(due: string[], wrong: string[]): StateSnapshot {
    const yesterday = new Date(Date.parse(NOW) - 86_400_000).toISOString();
    return makeState({
      skills: [
        makeSkill({ id: 'A', proofs: ALL_PROOFS }),
        makeSkill({
          id: 'W',
          proofs: ALL_PROOFS,
          errors: wrong.length > 0 ? [yesterday] : [],
        }),
      ],
      memory: [
        ...due.map((id) => makeItem(id, { dueAt: NOW })),
        ...['k1', 'k2'].map((id) => makeItem(id, { kind: 'cartao', dueAt: NOW })),
        ...wrong.map((id) => makeItem(id, { skillId: 'W' })),
      ],
      attempts: wrong.map((id) => makeAttempt(id, yesterday, { skillId: 'W', correct: false })),
    });
  }
  const reviewIds = (session: DaySession) =>
    ['revisao_previa', 'reforco'].flatMap((kind) =>
      block(session, kind).items.flatMap((item) => item.itemIds),
    );
  const neededOf = (session: DaySession): number | null => {
    const notice = session.notices.find((n) => n.text.includes('de revisão'));
    const match = notice?.text.match(/com (\d+) min de revisões/);
    return match?.[1] === undefined ? null : Number(match[1]);
  };

  test.each([0, 6, 12, 18])(
    '3 vencidas e nenhum ponto fraco, com %i min: o aviso diz o menor número que traz todas',
    (minutes) => {
      const state = reviewsState(['r1', 'r2', 'r3'], []);
      const plan = (revisoes: number): CustomPlan => ({ methods: { cartoes: 3, revisoes } });
      const session = planSession(state, plan(minutes));
      const needed = neededOf(session);
      if (minutes >= 6) {
        expect(reviewIds(session).sort()).toEqual(['r1', 'r2', 'r3']);
        expect(needed).toBeNull();
      } else {
        expect(needed).toBe(6);
      }
      // Com o número do aviso entram as 3; com 1 min a menos, não.
      expect(reviewIds(planSession(state, plan(6))).sort()).toEqual(['r1', 'r2', 'r3']);
      expect(reviewIds(planSession(state, plan(5)))).toHaveLength(2);
      // Enquanto deixa vencida de fora, nada "sobra"; com todas dentro, sobra o que elas não usam.
      expect(session.notices.filter((n) => n.text.includes('sobram')).map((n) => n.text)).toEqual(
        minutes > 6
          ? [`a sessão tem 9 dos ${minutes + 3} min escolhidos: sobram ${minutes - 6} min`]
          : [],
      );
    },
  );

  test('vencidas e reforço juntos: o bloco 1 primeiro, o 3 com o resto, o aviso exato', () => {
    const state = reviewsState(['r1', 'r2'], ['w1', 'w2']);
    const plan = (revisoes: number): CustomPlan => ({ methods: { cartoes: 3, revisoes } });
    const recommended = planSession(state, 'completa');
    expect(
      block(recommended, 'reforco')
        .items.flatMap((i) => i.itemIds)
        .sort(),
    ).toEqual(['w1', 'w2']);

    const four = planSession(state, plan(4));
    expect(
      block(four, 'revisao_previa')
        .items.flatMap((i) => i.itemIds)
        .sort(),
    ).toEqual(['r1', 'r2']);
    expect(block(four, 'reforco').reason).toEqual([
      'os 4 min de revisões ficaram com as revisões vencidas do bloco 1',
    ]);
    expect(four.notices).toContainEqual({
      subjectId: null,
      text: '2 exercícios de revisão ficaram de fora: com 8 min de revisões eles entram',
    });

    const six = planSession(state, plan(6));
    expect(block(six, 'reforco').items.flatMap((i) => i.itemIds)).toHaveLength(1);
    expect(block(six, 'reforco').reason).toContain(
      '2 dos 6 min de revisões, os que as vencidas do bloco 1 não usaram',
    );
    expect(neededOf(six)).toBe(8);
    expect(six.notices.some((n) => n.text.includes('sobram'))).toBe(false);

    const eight = planSession(state, plan(8));
    expect(reviewIds(eight).sort()).toEqual(['r1', 'r2', 'w1', 'w2']);
    expect(neededOf(eight)).toBeNull();
    expect(reviewIds(planSession(state, plan(7)))).toHaveLength(3);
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
    expect(session.notices.some((n) => n.text.startsWith('as matérias somam'))).toBe(false);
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
      session.notices.some((n) => n.text.includes('de matéria fora do plano: inclua a matéria')),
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
    expect(session.notices).toContainEqual({
      subjectId: null,
      text: 'a leitura coube em 20 dos 30 min escolhidos: o resto fica nos exercícios',
    });
  });

  test('Ofício respondido hoje pela primeira vez: leitura contada no dia da primeira resposta', () => {
    const state = makeState({
      skills: [makeSkill({ id: 'A', estimatedMinutes: 20, hasStudy: true })],
      attempts: [makeAttempt('a0', NOW)],
    });
    const session = planSession(state, { methods: { leitura: 8, exercicios: 12 } });
    expect(block(session, 'materia_nova').items[0]?.reason).toContain(
      'fase Aprender: 8 min de leitura escolhidos, contados no dia da primeira resposta',
    );
  });

  test('sem Ofício com texto, a leitura fica nos exercícios, com aviso', () => {
    const session = planSession(seed, { methods: { leitura: 10, exercicios: 20 } });
    expect(block(session, 'materia_nova').items.every((i) => i.learnMinutes === 0)).toBe(true);
    expect(session.notices).toContainEqual({
      subjectId: null,
      text: 'nenhum Ofício de hoje tem texto de estudo: os 10 min de leitura ficam nos exercícios',
    });
  });

  test('a soma das matérias diferente de leitura + exercícios vira aviso', () => {
    const session = planSession(seed, {
      subjects: [
        { subjectId: CAL, minutes: 30 },
        { subjectId: RED, minutes: 30 },
      ],
      methods: { exercicios: 30 },
    });
    expect(session.notices[0]?.text).toBe(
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

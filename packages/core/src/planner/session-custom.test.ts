import { describe, expect, test } from 'vitest';
import fixture from '../../test/fixtures/seed.json';
import { DAY_MS } from '../calendar';
import { makeAttempt, makeItem, makeSkill, makeState, NOW, seededRng } from '../testing/builders';
import { expectDeterministic } from '../testing/expect-deterministic';
import type { CustomPlan, DaySession, SessionMode, StateSnapshot, StudyPlan } from '../types';
import { planSession, recommendPlan } from './session';

// O plano personalizado de ponta a ponta (D-117, D-118, D-128): o exemplo do Márcio, os avisos,
// o plano vazio, os ajustes e o determinismo.

const seed = fixture as StateSnapshot;
const daysAgo = (days: number) => new Date(Date.parse(NOW) - days * DAY_MS).toISOString();

const block = (session: DaySession, kind: string) => {
  const found = session.blocks.find((candidate) => candidate.kind === kind);
  if (found === undefined) throw new Error(kind);
  return found;
};

// O plano recomendado mandado de volta como plano personalizado, como a janela faria.
const echo = (plan: StudyPlan, mode?: CustomPlan['mode']): CustomPlan => ({
  ...(mode === undefined ? {} : { mode }),
  minutes: plan.minutes,
  subjects: plan.subjects.map(({ subjectId, minutes }) => ({ subjectId, minutes })),
  methods: Object.fromEntries(Object.entries(plan.methods).map(([k, v]) => [k, v.minutes])),
});

// Cálculo (peso 60) e História (peso 40), cada uma com um Ofício com texto e 5 exercícios
// conceituais (2 min cada). `tried`: os dois já começados ontem.
function marcio(tried: boolean): StateSnapshot {
  const conceptual = (skillId: string) =>
    [1, 2, 3, 4, 5].map((n) => makeItem(`${skillId}-c${n}`, { skillId, dimension: 'conceitual' }));
  return makeState({
    subjects: [
      { id: 'calc', weight: 60, archived: false },
      { id: 'hist', weight: 40, archived: false },
    ],
    skills: [
      makeSkill({ id: 'C1', subjectId: 'calc', estimatedMinutes: 30, hasStudy: true }),
      makeSkill({ id: 'H1', subjectId: 'hist', estimatedMinutes: 20, hasStudy: true }),
    ],
    memory: [...conceptual('C1'), ...conceptual('H1')],
    attempts: tried
      ? [
          makeAttempt('C1-c1', daysAgo(1), { skillId: 'C1', correct: false }),
          makeAttempt('H1-c1', daysAgo(1), { skillId: 'H1', correct: false }),
        ]
      : [],
  });
}

const MARCIO: CustomPlan = {
  mode: 'completa',
  minutes: 30,
  subjects: [{ subjectId: 'calc' }, { subjectId: 'hist' }],
  methods: { leitura: 15, exercicios: 15 },
};

describe('o exemplo do Márcio: 30 min de Cálculo e História, 15 de leitura e 15 de exercícios', () => {
  test.each([
    [
      false,
      'fase Aprender: 9 min de leitura escolhidos, antes da prova',
      'fase Aprender: 6 min de leitura escolhidos, antes da prova',
    ],
    [true, 'releitura: 9 min de leitura escolhidos', 'releitura: 6 min de leitura escolhidos'],
  ])('Ofícios já começados: %s', (tried, calcReading, histReading) => {
    const session = planSession(marcio(tried), MARCIO);
    expect(session.plan.source).toBe('personalizado');
    expect(session.mode).toBe('completa');
    const study = block(session, 'materia_nova');
    expect(study.minutes).toBe(30);
    expect(
      study.items.map((item) => [
        item.skillId,
        item.minutes,
        item.learnMinutes,
        item.exercises.length,
      ]),
    ).toEqual([
      ['C1', 18, 9, 4], // 9 min de exercícios: 4 conceituais de 2 min
      ['H1', 12, 6, 3],
    ]);
    expect(study.items[0]?.reason).toContain(calcReading);
    expect(study.items[1]?.reason).toContain(histReading);
    expect(study.items[0]?.reason).toContain('18 min pelo peso 60 da matéria');
    for (const kind of ['revisao_previa', 'reforco', 'cartoes']) {
      expect(block(session, kind).skipped).toBe(true);
      expect(block(session, kind).reason[0]).toMatch(/^fora do plano escolhido: 0 min de/);
    }
    expect(session.plan.minutes).toBe(30);
    expect(session.plan.methods.leitura).toEqual({ minutes: 15, reason: ['15 min escolhidos'] });
    expect(session.plan.subjects.map((s) => [s.subjectId, s.minutes])).toEqual([
      ['calc', 18],
      ['hist', 12],
    ]);
  });

  test('nada que o recomendado traria fica de fora: sem aviso', () => {
    expect(planSession(marcio(false), MARCIO).notices).toEqual([]);
    expect(planSession(marcio(true), MARCIO).notices).toEqual([]);
  });
});

test('plano sem revisões gera o aviso, com quantas ficaram e os minutos que bastam', () => {
  // Os minutos de exercícios e cartões do recomendado: só as revisões ficam de fora.
  const session = planSession(seed, { methods: { exercicios: 50, cartoes: 12 } });
  expect(block(session, 'revisao_previa').reason).toEqual([
    'fora do plano escolhido: 0 min de revisões',
  ]);
  expect(session.notices).toEqual([
    {
      subjectId: null,
      text: '3 exercícios de revisão ficaram de fora: com 6 min de revisões eles entram',
    },
  ]);
});

describe('plano vazio é o recomendado', () => {
  test.each([
    ['{}', {}],
    ['{ minutes: 0 }', { minutes: 0 }],
    ['métodos todos 0', { minutes: 0, methods: { leitura: 0, exercicios: 0 } }],
    ['lista de matérias vazia', { subjects: [] }],
    ['só valores inválidos', { minutes: -10, methods: { leitura: Number.POSITIVE_INFINITY } }],
  ] as [string, CustomPlan][])('%s', (_, plan) => {
    expect(planSession(seed, plan)).toEqual(planSession(seed, 'completa'));
  });

  test('{ mode: curta } é a Curta', () => {
    expect(planSession(seed, { mode: 'curta' })).toEqual(planSession(seed, 'curta'));
  });
});

test('valores inválidos são ajustados com motivo, sem erro', () => {
  const session = planSession(seed, {
    mode: 'longa' as SessionMode,
    minutes: 30.9,
    subjects: [{ subjectId: 'NADA' }, { subjectId: 'SEEDCAL0000000000000000000', minutes: -3 }],
    methods: { exercicios: 45, revisoes: Number.NaN },
  });
  expect(session.mode).toBe('completa');
  expect(session.plan.reason).toEqual([
    'plano personalizado a partir da sessão Completa: 30 min',
    'modo inválido: vale a sessão Completa',
    'tempo total: 30.9 min arredondados para 30',
    'métodos ajustados de 45 para 30 min, o tempo total escolhido',
    'nenhuma matéria válida escolhida: valem as do recomendado',
  ]);
  expect(session.notices.filter((n) => n.subjectId !== null)).toEqual([
    { subjectId: 'NADA', text: 'não existe, sai do plano' },
    { subjectId: 'SEEDCAL0000000000000000000', text: 'valor inválido, vira 0 min' },
    { subjectId: 'SEEDCAL0000000000000000000', text: '0 min escolhidos, sai do plano' },
  ]);
  expect(session.plan.methods.revisoes.reason).toEqual([
    '0 min escolhidos',
    'revisões: valor inválido, vira 0 min',
  ]);
  expect(block(session, 'materia_nova').minutes).toBe(30);
});

test('a cota de cartões novos conta a matéria fora do plano feita hoje', () => {
  const state = (cardsToday: boolean) =>
    makeState({
      subjects: [
        { id: 'a', weight: 50, archived: false },
        { id: 'b', weight: 50, archived: false },
      ],
      skills: [makeSkill({ id: 'A1', subjectId: 'a' }), makeSkill({ id: 'B1', subjectId: 'b' })],
      memory: [
        ...['a1', 'a2', 'a3'].map((id) => makeItem(id, { skillId: 'A1', kind: 'cartao' })),
        ...['b1', 'b2', 'b3', 'b4', 'b5'].map((id) =>
          makeItem(id, { skillId: 'B1', kind: 'cartao' }),
        ),
      ],
      attempts: [
        makeAttempt('a0', daysAgo(1), { skillId: 'A1' }),
        ...['b1', 'b2', 'b3', 'b4', 'b5'].map((id) =>
          makeAttempt(id, cardsToday ? daysAgo(0) : daysAgo(1), {
            skillId: 'B1',
            kind: 'cartao',
            grade: null,
          }),
        ),
      ],
    });
  const plan: CustomPlan = { subjects: [{ subjectId: 'a' }], methods: { cartoes: 10 } };
  // Os 5 cartões novos de B hoje gastaram o limite do dia: A não ganha nenhum.
  expect(block(planSession(state(true), plan), 'cartoes').items).toEqual([]);
  expect(block(planSession(state(false), plan), 'cartoes').items.map((i) => i.itemIds)).toEqual([
    ['a1', 'a2', 'a3'],
  ]);
});

test('leitura maior que o Ofício com texto: para nos minutos dele, com aviso', () => {
  const state = makeState({ skills: [makeSkill({ estimatedMinutes: 10, hasStudy: true })] });
  const session = planSession(state, { methods: { leitura: 20 } });
  const [only] = block(session, 'materia_nova').items;
  expect(only?.minutes).toBe(10);
  expect(only?.learnMinutes).toBe(10);
  expect(session.notices).toEqual([
    {
      subjectId: null,
      text: 'a leitura coube em 10 dos 20 min escolhidos: o resto fica nos exercícios',
    },
    { subjectId: null, text: 'a sessão tem 10 dos 20 min escolhidos: sobram 10 min' },
  ]);
});

describe('Curta com rodízio', () => {
  const state = makeState({
    subjects: [
      { id: 'a', weight: 50, archived: false },
      { id: 'b', weight: 30, archived: false },
      { id: 'c', weight: 20, archived: false },
    ],
    skills: ['A1', 'B1', 'C1'].map((id) =>
      makeSkill({ id, subjectId: id[0]?.toLowerCase() ?? '', estimatedMinutes: 30 }),
    ),
    attempts: [makeAttempt('x', daysAgo(1), { skillId: 'x' })],
  });
  const recommended = recommendPlan(state, 'curta');

  test('o recomendado devolvido como plano, com a matéria do rodízio em 0 min, é a Curta', () => {
    expect(recommended.subjects.map((s) => s.minutes)).toEqual([15, 0, 10]);
    expect(planSession(state, echo(recommended, 'curta'))).toEqual(planSession(state, 'curta'));
  });

  test('sem a matéria do rodízio, também', () => {
    const plan = echo(recommended, 'curta');
    expect(
      planSession(state, {
        ...plan,
        subjects: (plan.subjects ?? []).filter((s) => s.minutes !== 0),
      }),
    ).toEqual(planSession(state, 'curta'));
  });

  test('sem `mode`, o plano parte da Completa: é personalizado, não a Curta', () => {
    const session = planSession(state, echo(recommended));
    expect(session.mode).toBe('completa');
    expect(session.plan.source).toBe('personalizado');
    expect(session.plan.minutes).toBe(recommended.minutes);
    expect(block(session, 'materia_nova').minutes).toBe(25);
  });
});

describe('determinismo (D-099)', () => {
  const plans: CustomPlan[] = [
    MARCIO,
    { methods: { exercicios: 40, revisoes: 20, cartoes: 10 } },
    {
      subjects: [
        { subjectId: 'SEEDCAL0000000000000000000', minutes: 20 },
        { subjectId: 'SEEDRED0000000000000000000', minutes: 10 },
      ],
      methods: { exercicios: 30, revisoes: 12 },
    },
  ];
  test.each(plans.map((plan, i) => [i, plan] as const))('plano %i, sem e com rng', (_, plan) => {
    const state = plan === MARCIO ? marcio(true) : seed;
    expectDeterministic((input) => planSession(input, plan), state);
    expectDeterministic((input) => planSession(input, plan, seededRng(7)), state);
  });

  test('o rng só muda a ordem dentro do Ofício: os mesmos itens entram', () => {
    const plan = plans[1] ?? {};
    const itemsOf = (session: DaySession) =>
      session.blocks.map((b) => b.items.map((i) => [i.skillId, [...i.itemIds].sort()]));
    expect(itemsOf(planSession(seed, plan, seededRng(1)))).toEqual(
      itemsOf(planSession(seed, plan)),
    );
  });
});

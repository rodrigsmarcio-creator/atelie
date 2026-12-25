import { describe, expect, test } from 'vitest';
import { mastery } from '../mastery/mastery';
import fixture from '../../test/fixtures/seed.json';
import { streak } from '../streak/streak';
import { makeAttempt, makeItem, makeSkill, makeState, NOW, seededRng } from '../testing/builders';
import { expectDeterministic } from '../testing/expect-deterministic';
import type { Attempt, SessionMode, SkillState, StateSnapshot } from '../types';
import { level, totalXp } from '../xp/xp';
import { planSession } from './session';

// A fase Aprender no bloco 2 (docs/03-gregor.md, seção 5; D-052, D-094).

const NO_TEXT = 'sem fase Aprender: o Ofício não tem texto de estudo';
const YESTERDAY = '2026-12-14T15:00:00.000Z';
const other = makeAttempt('x', NOW, { skillId: 'outro' }); // já não é usuário novo

const newSkill = (overrides: Partial<Omit<SkillState, 'proofs'>> = {}) =>
  makeSkill({ hasStudy: true, estimatedMinutes: 25, ...overrides });
const studyBlock = (state: StateSnapshot, mode: SessionMode = 'completa') =>
  planSession(state, mode).blocks[1];
const first = (skill: SkillState, attempts: Attempt[] = [other]) =>
  studyBlock(makeState({ skills: [skill], attempts }))?.items[0];

describe('quando aparece', () => {
  test('Ofício sem tentativa e com texto: a leitura sai de dentro dos minutos dele', () => {
    const item = first(newSkill());
    expect(item).toMatchObject({ minutes: 25, learnMinutes: 10 });
    expect(item?.reason).toContain('Ofício novo, sem nenhuma tentativa');
    expect(item?.reason).toContain('fase Aprender: 10 min de leitura antes da prova');
  });

  test('sem texto de estudo: sem a fase, com o motivo', () => {
    const item = first(newSkill({ hasStudy: false }));
    expect(item).toMatchObject({ minutes: 25, learnMinutes: 0 });
    expect(item?.reason).toContain(NO_TEXT);
  });

  test.each<[string, Partial<Attempt>]>([
    ['certa', {}],
    ['errada', { correct: false }],
    ['com solução vista', { viewedSolution: true }],
    ['de cartão', { kind: 'cartao', grade: 3 }],
  ])('uma tentativa %s antes de hoje já tira a fase, sem frase sobre ela', (_name, overrides) => {
    const item = first(newSkill(), [makeAttempt('a', YESTERDAY, overrides)]);
    expect(item).toMatchObject({ minutes: 25, learnMinutes: 0 });
    expect(item?.reason.join()).not.toContain('Aprender');
  });

  test('Ofício em andamento, com prova e a tentativa dela: sem a fase', () => {
    const skill = makeSkill({ hasStudy: true, proofs: ['autonomia'] });
    const item = first(skill, [makeAttempt('item', YESTERDAY, { proofsEarned: ['autonomia'] })]);
    expect(item?.learnMinutes).toBe(0);
    expect(item?.reason).toContain('Ofício em andamento');
    expect(item?.reason.join()).not.toContain('Aprender');
  });
});

describe('no dia da primeira tentativa', () => {
  // Ofício de 20 min com texto: 10 de leitura e 10 de lista. O aluno lê, responde o primeiro
  // da lista, e o plano é refeito (D-099) a cada resposta, no mesmo dia.
  const skill = newSkill({ estimatedMinutes: 20 });
  const memory = [
    makeItem('c1', { dimension: 'conceitual' }),
    makeItem('c2', { dimension: 'conceitual' }),
    ...Array.from({ length: 6 }, (_, i) => makeItem(`f${i + 1}`, { dimension: 'fluencia' })),
    makeItem('g1'),
  ];
  const start = makeState({ skills: [skill], memory, attempts: [other] });
  const at = (minute: number) => new Date(Date.parse(NOW) + minute * 60_000).toISOString();

  test('a leitura continua contada e leitura, lista e o já feito nunca passam dos minutos', () => {
    let state = start;
    let spent = 0;
    for (let round = 1; round <= 20; round++) {
      const item = studyBlock(state)?.items[0];
      expect(item).toMatchObject({ minutes: 20, learnMinutes: 10 });
      const listed = item?.exercises.reduce((sum, exercise) => sum + exercise.minutes, 0) ?? 0;
      expect(10 + spent + listed).toBeLessThanOrEqual(20);
      const next = item?.exercises[0];
      if (next === undefined) break;
      spent += next.minutes;
      state = {
        ...state,
        now: at(round),
        attempts: [...state.attempts, makeAttempt(next.itemId, at(round))],
      };
    }
    expect(spent).toBe(10);
    expect(studyBlock(state)?.items[0]?.reason).toContain(
      'fase Aprender: 10 min de leitura, contados no dia da primeira resposta',
    );
  });

  test('no dia seguinte a leitura não volta (D-094)', () => {
    const tomorrow = '2026-12-16T15:00:00.000Z';
    const state = {
      ...start,
      now: tomorrow,
      attempts: [...start.attempts, makeAttempt('c1', at(1))],
    };
    expect(studyBlock(state)?.items[0]?.learnMinutes).toBe(0);
  });

  test('a tentativa das 23h de ontem em São Paulo (02:00 UTC de hoje) já tira a fase', () => {
    const lateYesterday = '2026-12-15T02:00:00.000Z';
    const state = { ...start, attempts: [...start.attempts, makeAttempt('c1', lateYesterday)] };
    expect(studyBlock(state)?.items[0]?.learnMinutes).toBe(0);
  });
});

describe('quanto dura', () => {
  test.each([
    [40, 'completa', 40, 10],
    [40, 'curta', 25, 10], // estudo parcial
    [15, 'completa', 15, 7],
    [10, 'completa', 10, 5],
  ] as const)('Ofício de %i min na %s: %i min, %i de leitura', (needed, mode, minutes, learn) => {
    const state = makeState({
      skills: [newSkill({ estimatedMinutes: needed })],
      attempts: [other],
    });
    expect(studyBlock(state, mode)?.items[0]).toMatchObject({ minutes, learnMinutes: learn });
  });

  test('com 1 min não há fase; sem texto, o motivo é a falta de texto', () => {
    const short = first(newSkill({ estimatedMinutes: 1 }));
    expect(short?.learnMinutes).toBe(0);
    expect(short?.reason).toContain('sem fase Aprender: o tempo é curto demais');
    const noText = first(newSkill({ estimatedMinutes: 1, hasStudy: false }));
    expect(noText?.reason.filter((r) => r.includes('Aprender'))).toEqual([NO_TEXT]);
  });

  test('vários novos no bloco: cada um com a sua fase, e o sem texto sem ela', () => {
    const skills = [
      newSkill({ id: 'A', estimatedMinutes: 20 }),
      newSkill({ id: 'B', estimatedMinutes: 15, hasStudy: false }),
      newSkill({ id: 'C', estimatedMinutes: 15 }),
    ];
    const block = studyBlock(makeState({ skills, attempts: [other] }));
    expect(block?.minutes).toBe(50);
    expect(block?.items.map((i) => [i.skillId, i.minutes, i.learnMinutes])).toEqual([
      ['A', 20, 10],
      ['B', 15, 0],
      ['C', 15, 7],
    ]);
  });
});

// O seed não tem texto de estudo: aqui, todos os Ofícios ganham.
const seed = fixture as StateSnapshot;
const withStudy = (state: StateSnapshot): StateSnapshot => ({
  ...state,
  skills: state.skills.map((skill) => ({ ...skill, hasStudy: true })),
});
const newcomer: StateSnapshot = {
  ...seed,
  skills: seed.skills.map((skill) => ({ ...skill, proofs: [], errors: [] })),
  memory: seed.memory.map((item) => ({ ...item, card: null })),
  attempts: [],
};

describe.each(['completa', 'curta'] as const)('com o seed, modo %s', (mode) => {
  const plan = (state: StateSnapshot) => planSession(state, mode);

  test('usuário novo: a fase nos dois Ofícios, repartidos pelo peso', () => {
    const items = studyBlock(withStudy(newcomer), mode)?.items;
    expect(items?.map((i) => [i.minutes, i.learnMinutes])).toEqual(
      mode === 'completa'
        ? [
            [30, 10],
            [20, 10],
          ]
        : [
            [15, 7],
            [10, 5],
          ],
    );
  });

  test('ter texto só muda o bloco 2: learnMinutes, a lista e o motivo', () => {
    for (const state of [seed, newcomer]) {
      const strip = (session: ReturnType<typeof plan>) => ({
        ...session,
        blocks: session.blocks.map((block) =>
          block.kind === 'materia_nova'
            ? { ...block, items: block.items.map(({ skillId, minutes }) => ({ skillId, minutes })) }
            : block,
        ),
        // No plano, a leitura sai dos exercícios: o total, as matérias e os outros métodos ficam.
        plan: {
          ...session.plan,
          methods: { ...session.plan.methods, leitura: null, exercicios: null },
        },
      });
      expect(strip(plan(withStudy(state)))).toEqual(strip(plan(state)));
    }
  });

  test('a lista cabe no que sobra da leitura', () => {
    for (const item of plan(withStudy(newcomer)).blocks[1]?.items ?? []) {
      const listed = item.exercises.reduce((sum, exercise) => sum + exercise.minutes, 0);
      expect(listed).toBeLessThanOrEqual(item.minutes - item.learnMinutes);
    }
  });

  test('nos blocos 1, 3 e 4 não há leitura', () => {
    const blocks = plan(withStudy(seed)).blocks.filter((block) => block.kind !== 'materia_nova');
    const practiced = blocks.flatMap((block) => block.items);
    expect(practiced.length).toBeGreaterThan(0);
    expect(practiced.every((item) => item.learnMinutes === 0)).toBe(true);
  });

  test('determinístico, também com sorteio e com a entrada em outra ordem', () => {
    const state = withStudy(newcomer);
    expectDeterministic(plan, state);
    expectDeterministic((s) => planSession(s, mode, seededRng(42)), state);
    expect(plan({ ...state, skills: [...state.skills].reverse() })).toEqual(plan(state));
  });
});

// XP e ofensiva saem só de `attempts`: aqui, planejar a leitura não muda nenhum dos dois.
describe('ler não conta', () => {
  const skill = newSkill();
  const state = makeState({ skills: [skill], memory: [makeItem('a')] });

  test('domínio: segue em 0 dimensões depois de planejar a fase', () => {
    expect(studyBlock(state)?.items[0]?.learnMinutes).toBe(10);
    expect(mastery(skill, NOW)).toMatchObject({ dimensions: 0, confidence: 0 });
  });

  test('ofensiva: planejar a leitura não ativa o dia; responder ativa', () => {
    const count = ({ attempts, now, timezone }: StateSnapshot) => streak(attempts, now, timezone);
    expect(studyBlock(state)?.items[0]?.learnMinutes).toBe(10);
    expect(count(state)).toEqual({ current: 0, best: 0, activeToday: false });

    const yesterday = makeAttempt('x', '2026-12-14T15:00:00.000Z', { skillId: 'outro' });
    const reading = { ...state, attempts: [yesterday] };
    expect(studyBlock(reading)?.items[0]?.learnMinutes).toBe(10);
    expect(count(reading)).toEqual({ current: 1, best: 1, activeToday: false });

    const answered = { ...state, attempts: [yesterday, makeAttempt('a', NOW)] };
    expect(count(answered)).toEqual({ current: 2, best: 2, activeToday: true });
  });

  test('XP: planejar a leitura não dá nada; acertar dá', () => {
    const xp = ({ attempts, now }: StateSnapshot) => totalXp(attempts, now, 'America/Sao_Paulo');
    expect(studyBlock(state)?.items[0]?.learnMinutes).toBe(10);
    expect(xp(state)).toBe(0);
    expect(level(xp(state))).toEqual({ level: 1, xpInLevel: 0, xpToNext: 100 });

    const yesterday = makeAttempt('x', '2026-12-14T15:00:00.000Z', { skillId: 'outro' });
    const reading = { ...state, attempts: [yesterday] };
    expect(studyBlock(reading)?.items[0]?.learnMinutes).toBe(10);
    expect(xp(reading)).toBe(10);
    expect(xp({ ...state, attempts: [yesterday, makeAttempt('a', NOW)] })).toBe(20);
  });

  test('a fase não cria tentativa; a lista vem nos minutos depois dela', () => {
    expect(studyBlock(state)?.items[0]).toMatchObject({ learnMinutes: 10, itemIds: ['a'] });
    expect(state.attempts).toEqual([]);
  });

  test('no dia seguinte, sem ter respondido nada, a fase volta; com uma resposta, não', () => {
    const tomorrow = { ...state, now: '2026-12-16T15:00:00.000Z' };
    expect(studyBlock(tomorrow)?.items[0]?.learnMinutes).toBe(10);
    const answered = { ...tomorrow, attempts: [makeAttempt('a', NOW)] };
    expect(studyBlock(answered)?.items[0]?.learnMinutes).toBe(0);
  });
});

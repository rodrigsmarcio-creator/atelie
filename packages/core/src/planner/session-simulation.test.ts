import { describe, expect, test } from 'vitest';
import { calendarDays, DAY_MS } from '../calendar';
import { skillStatus } from '../mastery/status';
import { schedule } from '../memory/fsrs-adapter';
import { gradeOf } from '../memory/review';
import { streak } from '../streak/streak';
import { SUBJECT_MIN_MINUTES } from '../params';
import {
  makeAttempt,
  makeItem,
  makeSkill,
  makeState,
  makeTrap,
  withAnswer,
} from '../testing/builders';
import type {
  Attempt,
  DaySession,
  ItemCategory,
  MemoryItem,
  SessionItem,
  SessionMode,
  StateSnapshot,
  ULID,
} from '../types';
import { fixationStates } from './fixation';
import { freePractice } from './free-practice';
import { problemRound } from './round';
import { planSession } from './session';

// Cenários da simulação de uso real (D-110, D-119): duas matérias com Ofícios em cadeia,
// Cálculo (C1 → C2 → C3, peso 60) e Redes (R1 → R2, peso 40). Datas fixas, às 19h de
// São Paulo. O aluno simulado responde certo e a prova sai na hora em que o critério fecha.

const START = Date.parse('2026-01-05T22:00:00.000Z');
const dayAt = (day: number) => new Date(START + day * DAY_MS).toISOString();
const TZ = 'America/Sao_Paulo';

type Chain = [subjectId: string, weight: number, ids: string[]];
const CHAINS: Chain[] = [
  ['calculo', 60, ['C1', 'C2', 'C3']],
  ['redes', 40, ['R1', 'R2']],
];

const PROBLEMS: ItemCategory[] = [
  'rotineira',
  'rotineira',
  'nao_rotineira',
  'nao_rotineira',
  'transferencia',
];

// Por Ofício: 2 conceituais, 6 de fluência (o mínimo de diferentes da prova, D-121), uma
// rodada de problemas, 1 geral e 1 Explicação.
function itemsOf(skillId: ULID): MemoryItem[] {
  const item = (suffix: string, overrides: Partial<MemoryItem> = {}) =>
    makeItem(`${skillId}-${suffix}`, { skillId, ...overrides });
  return [
    item('c1', { dimension: 'conceitual' }),
    item('c2', { dimension: 'conceitual' }),
    ...[1, 2, 3, 4, 5, 6].map((n) => item(`f${n}`, { dimension: 'fluencia' })),
    ...PROBLEMS.map((category, i) => item(`p${i + 1}`, { dimension: 'problemas', category })),
    item('g1'),
    item('x1', { dimension: 'explicacao' }),
  ];
}

/** O estado do dia 0; `minutes` é o tempo de cada Ofício (25 nos cenários da D-119 e D-120). */
function startState(minutes = 25, chains: readonly Chain[] = CHAINS): StateSnapshot {
  const skills = chains.flatMap(([subjectId, , ids]) =>
    ids.map((id, depth) =>
      makeSkill({
        id,
        subjectId,
        name: id,
        depth: depth + 1,
        prereqIds: depth === 0 ? [] : [ids[depth - 1] ?? ''],
        estimatedMinutes: minutes,
      }),
    ),
  );
  return makeState({
    now: dayAt(0),
    skills,
    memory: skills.flatMap((skill) => itemsOf(skill.id)),
    subjects: chains.map(([id, weight]) => ({ id, weight, archived: false })),
  });
}

/**
 * Uma resposta no Ofício: o primeiro exercício da lista do bloco 2 (D-122). A prova buscada
 * sai na hora; a de problemas, no 5º da rodada. A prática não dá prova, e a Jane nunca
 * avalia a Explicação.
 */
function answer(state: StateSnapshot, { skillId, exercises }: SessionItem, at: string) {
  const [exercise] = exercises;
  if (exercise === undefined) throw new Error(`${skillId} no bloco 2 sem exercício`);
  const { itemId, goal } = exercise;

  let attempt: Attempt;
  let earned = goal !== null && goal !== 'explicacao' && goal !== 'problemas';
  if (goal === 'problemas') {
    const round = problemRound(
      state.skills.find((skill) => skill.id === skillId) ?? makeSkill(),
      state,
    );
    // O app dá o ID da rodada nova; a lista traz o da rodada aberta.
    attempt = makeAttempt(itemId, at, { skillId, roundId: exercise.roundId ?? skillId });
    earned = round.answered + 1 === PROBLEMS.length;
  } else {
    attempt =
      goal === 'explicacao'
        ? makeAttempt(itemId, at, { skillId, correct: null, awaitingGrade: true })
        : makeAttempt(itemId, at, { skillId });
  }
  if (earned && goal !== null) attempt = { ...attempt, proofsEarned: [goal] };
  return {
    ...state,
    attempts: [...state.attempts, attempt],
    skills: state.skills.map((other) =>
      other.id === skillId && earned && goal !== null
        ? { ...other, proofs: [...other.proofs, { kind: goal, at, itemId }] }
        : other,
    ),
  };
}

const openSkills = (state: StateSnapshot) =>
  state.skills.filter((skill) => {
    const { status } = skillStatus(skill, state.skills);
    return status !== 'bloqueado' && status !== 'dominado';
  });

interface StudyDay {
  day: number;
  session: DaySession;
  studied: ULID[];
  open: number;
  waiting: number;
  // Matérias com Ofício para hoje: aberto e fora de `waiting`.
  ready: ULID[];
  streak: number;
}

/**
 * Seis semanas seguindo a sessão: cada Ofício do bloco 2 recebe uma resposta por dia.
 * `modeOf` dá o modo de cada dia (só a Completa nos cenários da D-119 e D-120).
 */
function sixWeeks(start = startState(), modeOf: (day: number) => SessionMode = () => 'completa') {
  let state = start;
  const days: StudyDay[] = [];
  for (let day = 0; day < 42; day++) {
    state = { ...state, now: dayAt(day) };
    const session = planSession(state, modeOf(day));
    const items = session.blocks[1]?.items ?? [];
    const studied = items.map((item) => item.skillId);
    const waitingIds = new Set(session.waiting.map((w) => w.skillId));
    const open = openSkills(state);
    const ready = [
      ...new Set(open.filter((skill) => !waitingIds.has(skill.id)).map((skill) => skill.subjectId)),
    ];
    for (const item of items) state = answer(state, item, dayAt(day));
    const current = streak(state.attempts, dayAt(day), TZ).current;
    days.push({
      day,
      session,
      studied,
      open: open.length,
      waiting: session.waiting.length,
      ready,
      streak: current,
    });
  }
  return { state: { ...state, now: dayAt(42) }, days };
}

const run = sixWeeks();

describe('problemas esgotados no C1, com o C2 aberto', () => {
  // C1 já provou o resto e gastou os 5 problemas numa rodada reprovada.
  const state = (() => {
    const base = startState();
    const attempts = PROBLEMS.map((_category, i) =>
      makeAttempt(`C1-p${i + 1}`, dayAt(2), { skillId: 'C1', correct: false, roundId: 'r1' }),
    );
    return {
      ...base,
      now: dayAt(3),
      attempts,
      skills: base.skills.map((skill) =>
        skill.id === 'C1'
          ? makeSkill({
              ...skill,
              proofs: ['conceitual', 'fluencia', 'autonomia', 'explicacao'],
            })
          : skill,
      ),
    };
  })();

  test('o C2 entra no bloco 2 e o C1 fica aguardando, sem problemas novos', () => {
    const session = planSession(state, 'completa');
    expect(session.blocks[1]?.items.map((item) => item.skillId)).toEqual(['C2', 'R1']);
    expect(session.waiting).toMatchObject([
      { skillId: 'C1', causes: ['sem_problemas'], since: null },
    ]);
    expect(session.waiting[0]?.reason[0]).toBe('Resolução de problemas: sem problemas novos');
  });

  test('a Jane gera problemas novos: o C1 volta em primeiro, como em andamento', () => {
    const fresh = PROBLEMS.map((category, i) =>
      makeItem(`C1-q${i + 1}`, { skillId: 'C1', dimension: 'problemas', category }),
    );
    const session = planSession({ ...state, memory: [...state.memory, ...fresh] }, 'completa');
    expect(session.waiting).toEqual([]);
    expect(session.blocks[1]?.items[0]).toMatchObject({ skillId: 'C1' });
    expect(session.blocks[1]?.items[0]?.reason).toContain('Ofício em andamento');
  });
});

describe('a Jane nunca avalia, por 6 semanas', () => {
  test('enquanto há Ofício aberto que não aguarda, o bloco 2 nunca fica vazio', () => {
    for (const { studied, open, waiting } of run.days) {
      if (open > waiting) expect(studied.length).toBeGreaterThan(0);
      else expect(studied).toEqual([]);
    }
  });

  test('o próximo Ofício entra no lugar: todos passam pelo bloco 2', () => {
    const everStudied = new Set(run.days.flatMap(({ studied }) => studied));
    expect([...everStudied].sort()).toEqual(['C1', 'C2', 'C3', 'R1', 'R2']);
  });

  test('quem segue o app não perde a ofensiva enquanto o bloco 2 tem Ofício', () => {
    const firstEmpty = run.days.findIndex(({ studied }) => studied.length === 0);
    expect(firstEmpty).toBeGreaterThan(14);
    for (const { day, streak: current } of run.days.slice(0, firstEmpty)) {
      expect(current).toBe(day + 1);
    }
    // Depois disso só sobram as Explicações sem nota. Sem cartões neste cenário, a ofensiva
    // para aqui; a corrida "seguindo a sessão inteira", abaixo, mede com os cartões novos.
  });
});

describe('todos aguardando', () => {
  const late = dayAt(42); // o dia seguinte às 6 semanas
  const state: StateSnapshot = {
    ...run.state,
    // Um exercício vencido, um erro recente e um cartão vencido, para os outros blocos.
    memory: [
      ...run.state.memory.map((item) =>
        item.itemId === 'C1-c1'
          ? makeItem('C1-c1', { skillId: 'C1', dimension: 'conceitual', dueAt: late })
          : item,
      ),
      makeItem('R1-cartao', { skillId: 'R1', kind: 'cartao', dueAt: late }),
    ],
    skills: run.state.skills.map((skill) =>
      skill.id === 'R2' ? { ...skill, errors: [dayAt(40)] } : skill,
    ),
    attempts: [
      ...run.state.attempts,
      makeAttempt('R2-c2', dayAt(40), { skillId: 'R2', correct: false }),
    ],
  };

  test('bloco 2 pulado com o motivo, a lista completa e os outros blocos normais', () => {
    const session = planSession(state, 'completa');
    expect(session.blocks.map((block) => block.skipped)).toEqual([false, true, false, false]);
    expect(session.blocks[1]?.reason).toEqual(['nenhum Ofício para estudar: 5 aguardando']);
    expect(session.waiting.map((w) => [w.skillId, w.causes])).toEqual([
      ['C1', ['nota_da_jane']],
      ['C2', ['nota_da_jane']],
      ['C3', ['nota_da_jane']],
      ['R1', ['nota_da_jane']],
      ['R2', ['nota_da_jane']],
    ]);
    expect(session.waiting.every((w) => w.since !== null)).toBe(true);
  });

  const graded = (approved: boolean) => ({
    ...run.state,
    attempts: run.state.attempts.map((a) =>
      a.itemId === 'C1-x1' ? { ...a, awaitingGrade: false } : a,
    ),
    skills: run.state.skills.map((skill) =>
      skill.id === 'C1' && approved
        ? {
            ...skill,
            proofs: [...skill.proofs, { kind: 'explicacao' as const, at: late, itemId: 'C1-x1' }],
          }
        : skill,
    ),
  });

  test('nota reprovada: o C1 volta ao bloco 2 como em andamento', () => {
    const session = planSession(graded(false), 'completa');
    expect(session.blocks[1]?.items.map((item) => item.skillId)).toEqual(['C1']);
    expect(session.blocks[1]?.items[0]?.reason).toContain('Ofício em andamento');
    expect(session.waiting.map((w) => w.skillId)).not.toContain('C1');
  });

  test('nota aprovada: o C1 sai Dominado, nem no bloco 2 nem aguardando', () => {
    const state = graded(true);
    const session = planSession(state, 'completa');
    expect(session.blocks[1]?.skipped).toBe(true);
    expect(session.waiting.map((w) => w.skillId)).toEqual(['C2', 'C3', 'R1', 'R2']);
    const c1 = state.skills.find((skill) => skill.id === 'C1');
    expect(c1 && skillStatus(c1, state.skills).status).toBe('dominado');
  });
});

// Segunda corrida (D-120): cada Ofício tem também 10 cartões, e o aluno segue a sessão
// inteira. Responde, certo e com nota Bom, tudo o que os blocos 1, 3 e 4 trouxeram e uma vez
// cada Ofício do bloco 2; `memory` acompanha pelo `gradeOf` e pelo `schedule`. As respostas
// dos blocos 1, 3 e 4 não somam prova: só o bloco 2 anda no domínio, como na primeira corrida.

const CARDS_PER_SKILL = 10;
const cardsOf = (skillId: ULID): MemoryItem[] =>
  Array.from({ length: CARDS_PER_SKILL }, (_, i) =>
    makeItem(`${skillId}-k${String(i + 1).padStart(2, '0')}`, { skillId, kind: 'cartao' }),
  );

/** A tentativa entra no histórico e, com nota, agenda a revisão pelo FSRS. */
function remember(state: StateSnapshot, attempt: Attempt): StateSnapshot {
  const grade = gradeOf(attempt);
  return {
    ...state,
    attempts: [...state.attempts, attempt],
    memory:
      grade === null
        ? state.memory
        : state.memory.map((item) =>
            item.itemId === attempt.itemId
              ? { ...item, card: schedule(item.card, grade, attempt.at, TZ) }
              : item,
          ),
  };
}

interface FollowedDay {
  day: number;
  session: DaySession;
  // Havia cartão vencido ou novo possível na hora do plano (calculado à parte do Gregor).
  cardPossible: boolean;
  streak: number;
}

const dayOf = calendarDays(TZ);

/**
 * O aluno segue a sessão inteira. Com `practice`, no dia em que a sessão não tem nada ele faz
 * um item da prática livre (D-151): a tentativa fica fora do estado do Gregor, como o banco a
 * deixa, e só entra na ofensiva.
 */
function followTheApp(practice = false) {
  const base = startState();
  let state: StateSnapshot = {
    ...base,
    memory: [...base.memory, ...base.skills.flatMap((skill) => cardsOf(skill.id))],
  };
  const days: FollowedDay[] = [];
  const free: Attempt[] = [];
  for (let day = 0; day < 42; day++) {
    const at = dayAt(day);
    state = { ...state, now: at };
    const tried = new Set(state.attempts.map((attempt) => attempt.skillId));
    const cardPossible = state.memory.some(
      (item) =>
        item.kind === 'cartao' &&
        (item.card === null ? tried.has(item.skillId) : dayOf(item.card.dueAt) <= dayOf(at)),
    );
    const session = planSession(state, 'completa');
    const [review, study, reinforcement, cards] = session.blocks;
    for (const block of [review, reinforcement]) {
      for (const { skillId, itemIds } of block?.items ?? []) {
        for (const itemId of itemIds) state = remember(state, makeAttempt(itemId, at, { skillId }));
      }
    }
    for (const item of study?.items ?? []) {
      const answered = answer(state, item, at);
      const attempt = answered.attempts.at(-1);
      if (attempt !== undefined)
        state = remember({ ...answered, attempts: state.attempts }, attempt);
    }
    for (const { skillId, itemIds } of cards?.items ?? []) {
      for (const itemId of itemIds) {
        state = remember(state, makeAttempt(itemId, at, { skillId, kind: 'cartao', grade: 3 }));
      }
    }
    const [first] = practice ? freePractice(state, session).items : [];
    if (first !== undefined) free.push(makeAttempt(first.itemId, at, { skillId: first.skillId }));
    days.push({
      day,
      session,
      cardPossible,
      streak: streak([...state.attempts, ...free], at, TZ).current,
    });
  }
  return { state, days, free };
}

const followed = followTheApp();

describe('seguindo a sessão inteira, com cartões, por 6 semanas', () => {
  const { state, days } = followed;

  test('todo cartão de Ofício tentado é respondido ao menos uma vez', () => {
    const tried = new Set(state.attempts.map((attempt) => attempt.skillId));
    const answered = new Set(
      state.attempts.filter((a) => a.kind === 'cartao').map((attempt) => attempt.itemId),
    );
    const cards = state.memory.filter((item) => item.kind === 'cartao');
    expect(tried.size).toBe(5);
    expect(cards.filter((item) => !answered.has(item.itemId))).toEqual([]);
  });

  test('o bloco 4 só é pulado em dia sem cartão vencido nem novo possível', () => {
    for (const { day, session, cardPossible } of days) {
      expect(session.blocks[3]?.skipped, `dia ${day}`).toBe(!cardPossible);
    }
  });

  test('o bloco 4 nunca passa do limite de cartões novos por dia', () => {
    for (const { session } of days) {
      const fresh = (session.blocks[3]?.items ?? []).reduce(
        (sum, item) => sum + (item.breakdown.cartoesNovos ?? 0),
        0,
      );
      expect(fresh).toBeLessThanOrEqual(5);
    }
  });

  // Registro da medição (D-120): os cartões esticam a ofensiva além do primeiro dia sem
  // bloco 2, mas ela ainda zera. Com a Jane sem avaliar e o aluno sempre certo, tudo fica
  // com intervalo longo do FSRS (~8 e ~32 dias) e não entra conteúdo novo. O cenário não é
  // ajustado para passar: o dia fica escrito aqui.
  const firstNoStudy = days.findIndex(({ session }) => session.blocks[1]?.skipped);
  const firstNothing = days.findIndex(({ session }) => session.blocks.every((b) => b.skipped));

  test('a ofensiva é inteira até o primeiro dia sem nada, que vem depois do bloco 2 vazio', () => {
    expect(firstNoStudy).toBe(27);
    expect(firstNothing).toBe(35);
    for (const { day, streak: current } of days.slice(0, firstNothing)) {
      expect(current, `dia ${day}`).toBe(day + 1);
    }
  });

  test('no dia 35 os 4 blocos são pulados, e no dia 36 a ofensiva está zerada', () => {
    expect(days[firstNothing]?.session.reason).toEqual(['nada a estudar agora']);
    expect(days[firstNothing]?.session.blocks.map((block) => block.reason)).toEqual([
      ['nenhum exercício com revisão vencida hoje'],
      ['nenhum Ofício para estudar: 5 aguardando'],
      ['nenhum ponto fraco para reforçar hoje'],
      ['nenhum cartão vencido nem novo hoje'],
    ]);
    expect(days[firstNothing]?.streak).toBe(35); // a de ontem: o dia ainda não acabou
    expect(days[firstNothing + 1]?.streak).toBe(0);
  });
});

describe('a mesma sessão, com a prática livre no dia sem nada (D-151)', () => {
  const practiced = followTheApp(true);

  test('a ofensiva não zera nas 6 semanas', () => {
    for (const { day, streak: current } of practiced.days) {
      expect(current, `dia ${day}`).toBe(day + 1);
    }
    expect(practiced.free.length).toBeGreaterThan(0);
  });

  test('a prática livre não muda as sessões nem o estado do Gregor', () => {
    expect(practiced.state).toEqual(followed.state);
    expect(practiced.days.map(({ session }) => session)).toEqual(
      followed.days.map(({ session }) => session),
    );
  });
});

// Cenário da divisão pelo peso (D-123): Ofícios de 30 min, que não cabem dois no bloco de
// 50, e semanas de 5 Completas e 2 Curtas. Mais um de 4 matérias na Curta, com rodízio.

const weekly = (day: number): SessionMode => (day % 7 < 5 ? 'completa' : 'curta');
const CEILING = { completa: 50, curta: 25 } as const;

// Minutos do bloco 2 por matéria, num dia.
function bySubject(start: StateSnapshot, { session }: StudyDay): Map<ULID, number> {
  const subjectOf = new Map(start.skills.map((skill) => [skill.id, skill.subjectId]));
  const minutes = new Map<ULID, number>();
  for (const item of session.blocks[1]?.items ?? []) {
    const subjectId = subjectOf.get(item.skillId) ?? '';
    minutes.set(subjectId, (minutes.get(subjectId) ?? 0) + item.minutes);
  }
  return minutes;
}

// Para cada dia, a matéria com Ofício para hoje que está fora do bloco 2 há mais dias seguidos.
function longestOut(start: StateSnapshot, days: readonly StudyDay[]): number {
  const out = new Map<ULID, number>();
  let longest = 0;
  for (const day of days) {
    const studied = bySubject(start, day);
    for (const subjectId of day.ready) {
      const count = studied.has(subjectId) ? 0 : (out.get(subjectId) ?? 0) + 1;
      out.set(subjectId, count);
      longest = Math.max(longest, count);
    }
    for (const subjectId of out.keys()) if (!day.ready.includes(subjectId)) out.delete(subjectId);
  }
  return longest;
}

const explained = (state: StateSnapshot) =>
  state.attempts.filter((a) => a.itemId.endsWith('-x1')).map((a) => a.skillId);

describe('Ofícios de 30 min, 5 Completas e 2 Curtas por semana, por 6 semanas', () => {
  const start = startState(30);
  const weeks = sixWeeks(start, weekly);

  test('todo dia: minutos inteiros, a soma no teto e cada fatia com ao menos o mínimo', () => {
    for (const { day, session } of weeks.days) {
      const block = session.blocks[1];
      const minutes = (block?.items ?? []).map((item) => item.minutes);
      expect(minutes.every(Number.isInteger), `dia ${day}`).toBe(true);
      expect(
        minutes.every((m) => m >= SUBJECT_MIN_MINUTES),
        `dia ${day}`,
      ).toBe(true);
      expect(block?.minutes, `dia ${day}`).toBeLessThanOrEqual(CEILING[session.mode]);
    }
  });

  test('matéria com Ofício para hoje nunca fica fora do bloco 2', () => {
    expect(longestOut(start, weeks.days)).toBe(0);
  });

  test('com as duas matérias, 30 e 20 na Completa e 15 e 10 na Curta', () => {
    const both = weeks.days.filter(({ ready }) => ready.length === 2);
    expect(both.length).toBe(18); // até o dia 17; depois a Redes fica toda aguardando a Jane
    for (const day of both) {
      const expected = day.session.mode === 'completa' ? [30, 20] : [15, 10];
      expect([...bySubject(start, day).values()], `dia ${day.day}`).toEqual(expected);
    }
  });

  test('as duas chegam à Explicação dos Ofícios que abriram', () => {
    expect(explained(weeks.state).sort()).toEqual(['C1', 'C2', 'C3', 'R1', 'R2']);
  });

  test('só na Curta, a Redes fica no piso de 10 min e ainda chega à Explicação', () => {
    const short = sixWeeks(startState(30), () => 'curta');
    for (const day of short.days.filter(({ ready }) => ready.length === 2)) {
      expect(bySubject(start, day).get('redes'), `dia ${day.day}`).toBe(SUBJECT_MIN_MINUTES);
    }
    expect(explained(short.state)).toContain('R1');
    expect(explained(short.state)).toContain('R2');
  });
});

describe('quatro matérias na Curta (40/30/20/10), por 6 semanas', () => {
  const chains: Chain[] = [
    ['a', 40, ['A1', 'A2']],
    ['b', 30, ['B1', 'B2']],
    ['c', 20, ['D1', 'D2']],
    ['d', 10, ['E1', 'E2']],
  ];
  const start = startState(30, chains);
  const weeks = sixWeeks(start, () => 'curta');

  test('duas por dia, inteiras e no teto; ninguém fica fora mais de 2 dias de estudo seguidos', () => {
    for (const day of weeks.days) {
      const studied = [...bySubject(start, day).values()];
      if (day.ready.length >= 2) expect(studied, `dia ${day.day}`).toHaveLength(2);
      expect(studied.every(Number.isInteger)).toBe(true);
      expect(studied.reduce((sum, m) => sum + m, 0)).toBeLessThanOrEqual(25);
    }
    // 3 no rodízio para 1 vaga livre: ceil(3 ÷ 1) − 1 = 2 (D-123).
    expect(longestOut(start, weeks.days)).toBe(2);
  });

  test('a matéria de peso 10, sempre no piso, chega à Explicação dos dois Ofícios', () => {
    expect(explained(weeks.state)).toEqual(expect.arrayContaining(['E1', 'E2']));
  });
});

// Terceira corrida (D-130): a da sessão inteira, só na Curta (bloco 4 de 10 min), com uma
// armadilha nova por exercício conceitual e de fluência. No dia em que cada Ofício entra no
// bloco 2, o aluno também erra o c2 dele (o R1-c2 da simulação de 25/12); depois responde
// certo, com Bom, tudo o que a sessão traz, os testes de fixação inclusive. Mede se os cartões
// vencidos e novos ainda cabem com a fixação na frente, contra a mesma corrida sem armadilha e
// sem erro (`plain`).

interface FixationDay {
  day: number;
  session: DaySession;
  tests: number;
  due: number;
  fresh: number;
  left: number; // itens do bloco 4 de fora pelo tempo
}

function followCurta({ withTraps = true, withErrors = true } = {}) {
  const base = startState();
  let state: StateSnapshot = {
    ...base,
    memory: [...base.memory, ...base.skills.flatMap((skill) => cardsOf(skill.id))],
    traps: base.memory
      .filter(
        (item) => withTraps && (item.dimension === 'conceitual' || item.dimension === 'fluencia'),
      )
      .map((item) => makeTrap(`${item.itemId}-t`, item.itemId, { skillId: item.skillId })),
  };
  const traps = new Set(state.traps.map((trap) => trap.itemId));
  const cards = new Set(state.memory.filter((i) => i.kind === 'cartao').map((i) => i.itemId));
  const erred = new Set<ULID>();
  const days: FixationDay[] = [];
  for (let day = 0; day < 42; day++) {
    const at = dayAt(day);
    state = { ...state, now: at };
    const session = planSession(state, 'curta');
    const [review, study, reinforcement, block4] = session.blocks;
    for (const block of [review, reinforcement]) {
      for (const { skillId, itemIds } of block?.items ?? []) {
        for (const itemId of itemIds)
          state = withAnswer(state, makeAttempt(itemId, at, { skillId }));
      }
    }
    for (const item of study?.items ?? []) {
      const answered = answer(state, item, at);
      const attempt = answered.attempts.at(-1);
      if (attempt !== undefined)
        state = withAnswer({ ...answered, attempts: state.attempts }, attempt);
      if (withErrors && !erred.has(item.skillId)) {
        erred.add(item.skillId);
        const c2 = `${item.skillId}-c2`;
        state = withAnswer(state, makeAttempt(c2, at, { skillId: item.skillId, correct: false }));
      }
    }
    for (const { skillId, itemIds } of block4?.items ?? []) {
      for (const itemId of itemIds) {
        const card = traps.has(itemId) || cards.has(itemId);
        const attempt = card
          ? makeAttempt(itemId, at, {
              skillId,
              kind: 'cartao',
              grade: 3,
              cardTry: traps.has(itemId) ? 1 : null,
            })
          : makeAttempt(itemId, at, { skillId });
        state = withAnswer(state, attempt);
      }
    }
    const sum = (key: string) =>
      (block4?.items ?? []).reduce(
        (total, item) => total + (key in item.breakdown ? item.itemIds.length : 0),
        0,
      );
    const tests = sum('fixacao');
    const fresh = sum('cartoesNovos');
    const all = (block4?.items ?? []).reduce((total, item) => total + item.itemIds.length, 0);
    const leftLine = block4?.reason.find((line) => line.includes('de fora'));
    days.push({
      day,
      session,
      tests,
      due: all - tests - fresh,
      fresh,
      left: leftLine === undefined ? 0 : Number.parseInt(leftLine, 10),
    });
  }
  return { state, days };
}

const curta = followCurta();
const plain = followCurta({ withTraps: false, withErrors: false });

describe('Curta com armadilhas e um erro por Ofício, por 6 semanas (D-130)', () => {
  const daysOf = (state: StateSnapshot, itemId: ULID) =>
    state.attempts
      .filter((attempt) => attempt.itemId === itemId)
      .map((attempt) => Math.round((Date.parse(attempt.at) - START) / DAY_MS));

  test('R1-c2: errado no dia 0 e acertado no dia 1, nunca mais no reforço', () => {
    expect(daysOf(curta.state, 'R1-c2').slice(0, 2)).toEqual([0, 1]);
    const idsIn = (session: DaySession, blocks: number[]) =>
      blocks.flatMap((n) => session.blocks[n]?.items ?? []).flatMap((item) => item.itemIds);
    for (const { day, session } of curta.days.slice(2)) {
      expect(idsIn(session, [2]), `dia ${day}`).not.toContain('R1-c2');
      // Em fixação (dias 2 a 10), fora também da revisão e da lista do bloco 2; fixado, volta
      // a ser um exercício como os outros.
      if (day <= 10) expect(idsIn(session, [0, 1]), `dia ${day}`).not.toContain('R1-c2');
    }
  });

  test('a armadilha nova com Bom: testes nos dias 2, 3 e 10, e fixa', () => {
    expect(daysOf(curta.state, 'R1-c2-t')).toEqual([2, 3, 10]);
    // Os 5 c2 erram uma vez e fixam com 3 testes cada.
    expect(curta.days.reduce((sum, { tests }) => sum + tests, 0)).toBe(15);
    expect(fixationStates({ ...curta.state, now: dayAt(42) })).toEqual([]);
  });

  // Registro da medição: o bloco 4 da Curta (10 min, 6 itens) já corta sem a fixação. Com os
  // testes na frente, o corte cresce um pouco, mas todo cartão novo entra e os vencidos quase
  // não mudam. O cenário não é ajustado para passar: os números ficam escritos aqui.
  test('medida: cartões novos e vencidos ainda cabem na Curta', () => {
    const total = (run: typeof curta, key: 'fresh' | 'due' | 'left') =>
      run.days.reduce((sum, day) => sum + day[key], 0);
    const cutDays = (run: typeof curta) => run.days.filter(({ left }) => left > 0).length;
    expect([total(plain, 'fresh'), total(curta, 'fresh')]).toEqual([50, 50]);
    expect([total(plain, 'due'), total(curta, 'due')]).toEqual([105, 104]);
    expect([total(plain, 'left'), total(curta, 'left')]).toEqual([55, 67]);
    expect([cutDays(plain), cutDays(curta)]).toEqual([13, 20]);
    expect(Math.max(...curta.days.map(({ left }) => left))).toBe(8);
  });
});

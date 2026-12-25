import { describe, expect, test } from 'vitest';
import { calendarDays, DAY_MS } from '../calendar';
import { applicableDimensions, provenDimensions } from '../mastery/mastery';
import { skillStatus } from '../mastery/status';
import { schedule } from '../memory/fsrs-adapter';
import { gradeOf } from '../memory/review';
import { streak } from '../streak/streak';
import { makeAttempt, makeItem, makeSkill, makeState } from '../testing/builders';
import type {
  Attempt,
  DaySession,
  ItemCategory,
  MemoryItem,
  ProofKind,
  SkillState,
  StateSnapshot,
  ULID,
} from '../types';
import { problemRound } from './round';
import { planSession } from './session';
import { stalledDimensions } from './waiting';

// Cenários da simulação de uso real (D-110, D-119): duas matérias com Ofícios em cadeia,
// Cálculo (C1 → C2 → C3, peso 60) e Redes (R1 → R2, peso 40). Datas fixas, às 19h de
// São Paulo. O aluno simulado responde certo e a prova sai na hora em que o critério fecha.

const START = Date.parse('2026-01-05T22:00:00.000Z');
const dayAt = (day: number) => new Date(START + day * DAY_MS).toISOString();
const TZ = 'America/Sao_Paulo';

const CHAINS: [subjectId: string, ids: string[]][] = [
  ['calculo', ['C1', 'C2', 'C3']],
  ['redes', ['R1', 'R2']],
];

const PROBLEMS: ItemCategory[] = [
  'rotineira',
  'rotineira',
  'nao_rotineira',
  'nao_rotineira',
  'transferencia',
];

// Por Ofício: 2 conceituais, 3 de fluência, uma rodada de problemas, 1 geral e 1 Explicação.
function itemsOf(skillId: ULID): MemoryItem[] {
  const item = (suffix: string, overrides: Partial<MemoryItem> = {}) =>
    makeItem(`${skillId}-${suffix}`, { skillId, ...overrides });
  return [
    item('c1', { dimension: 'conceitual' }),
    item('c2', { dimension: 'conceitual' }),
    item('f1', { dimension: 'fluencia' }),
    item('f2', { dimension: 'fluencia' }),
    item('f3', { dimension: 'fluencia' }),
    ...PROBLEMS.map((category, i) => item(`p${i + 1}`, { dimension: 'problemas', category })),
    item('g1'),
    item('x1', { dimension: 'explicacao' }),
  ];
}

function startState(): StateSnapshot {
  const skills = CHAINS.flatMap(([subjectId, ids]) =>
    ids.map((id, depth) =>
      makeSkill({
        id,
        subjectId,
        name: id,
        depth: depth + 1,
        prereqIds: depth === 0 ? [] : [ids[depth - 1] ?? ''],
        estimatedMinutes: 25,
      }),
    ),
  );
  return makeState({
    now: dayAt(0),
    skills,
    memory: skills.flatMap((skill) => itemsOf(skill.id)),
    subjects: [
      { id: 'calculo', weight: 60, archived: false },
      { id: 'redes', weight: 40, archived: false },
    ],
  });
}

const DIMENSION_OF: Partial<Record<ProofKind, MemoryItem['dimension']>> = {
  conceitual: 'conceitual',
  fluencia: 'fluencia',
  autonomia: null, // o exercício geral
  explicacao: 'explicacao',
};

/**
 * Uma resposta no Ofício: o primeiro item, por ID, de uma dimensão que falta e não está
 * parada; na Resolução de problemas, o da rodada. A Jane nunca avalia a Explicação.
 */
function answer(state: StateSnapshot, skill: SkillState, at: string): StateSnapshot {
  const stalled = stalledDimensions(skill, state);
  const proven = provenDimensions(skill);
  const kind = applicableDimensions(skill).find(
    (dimension) => !proven.includes(dimension) && stalled[dimension] === undefined,
  );
  if (kind === undefined) throw new Error(`${skill.id} no bloco 2 sem nada a fazer`);

  let attempt: Attempt;
  let earned = kind !== 'explicacao' && kind !== 'problemas';
  if (kind === 'problemas') {
    const round = problemRound(skill, state);
    const [itemId] = [...round.itemIds].sort();
    if (itemId === undefined) throw new Error(`${skill.id} sem problema para a rodada`);
    attempt = makeAttempt(itemId, at, { skillId: skill.id, roundId: round.roundId ?? skill.id });
    earned = round.answered + 1 === PROBLEMS.length;
  } else {
    const [item] = state.memory
      .filter((m) => m.skillId === skill.id && m.dimension === DIMENSION_OF[kind])
      .sort((a, b) => (a.itemId < b.itemId ? -1 : 1));
    if (item === undefined) throw new Error(`${skill.id} sem item de ${kind}`);
    attempt =
      kind === 'explicacao'
        ? makeAttempt(item.itemId, at, { skillId: skill.id, correct: null, awaitingGrade: true })
        : makeAttempt(item.itemId, at, { skillId: skill.id });
  }
  if (earned) attempt = { ...attempt, proofsEarned: [kind] };
  return {
    ...state,
    attempts: [...state.attempts, attempt],
    skills: state.skills.map((other) =>
      other.id === skill.id && earned
        ? { ...other, proofs: [...other.proofs, { kind, at, itemId: attempt.itemId }] }
        : other,
    ),
  };
}

const openSkills = (state: StateSnapshot) =>
  state.skills.filter((skill) => {
    const { status } = skillStatus(skill, state.skills);
    return status !== 'bloqueado' && status !== 'dominado';
  });

/** Seis semanas seguindo a sessão: cada Ofício do bloco 2 recebe uma resposta por dia. */
function sixWeeks() {
  let state = startState();
  const days: { day: number; studied: ULID[]; open: number; waiting: number; streak: number }[] =
    [];
  for (let day = 0; day < 42; day++) {
    state = { ...state, now: dayAt(day) };
    const session = planSession(state, 'completa');
    const studied = session.blocks[1]?.items.map((item) => item.skillId) ?? [];
    const open = openSkills(state).length;
    for (const skillId of studied) {
      const skill = state.skills.find((s) => s.id === skillId);
      if (skill !== undefined) state = answer(state, skill, dayAt(day));
    }
    const current = streak(state.attempts, dayAt(day), TZ).current;
    days.push({ day, studied, open, waiting: session.waiting.length, streak: current });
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

function followTheApp() {
  const base = startState();
  let state: StateSnapshot = {
    ...base,
    memory: [...base.memory, ...base.skills.flatMap((skill) => cardsOf(skill.id))],
  };
  const days: FollowedDay[] = [];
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
    for (const { skillId } of study?.items ?? []) {
      const skill = state.skills.find((s) => s.id === skillId);
      if (skill === undefined) continue;
      const answered = answer(state, skill, at);
      const attempt = answered.attempts.at(-1);
      if (attempt !== undefined)
        state = remember({ ...answered, attempts: state.attempts }, attempt);
    }
    for (const { skillId, itemIds } of cards?.items ?? []) {
      for (const itemId of itemIds) {
        state = remember(state, makeAttempt(itemId, at, { skillId, kind: 'cartao', grade: 3 }));
      }
    }
    days.push({ day, session, cardPossible, streak: streak(state.attempts, at, TZ).current });
  }
  return { state, days };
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
    expect(firstNothing).toBe(34);
    for (const { day, streak: current } of days.slice(0, firstNothing)) {
      expect(current, `dia ${day}`).toBe(day + 1);
    }
  });

  test('no dia 34 os 4 blocos são pulados, e no dia 35 a ofensiva está zerada', () => {
    expect(days[firstNothing]?.session.reason).toEqual(['nada a estudar agora']);
    expect(days[firstNothing]?.session.blocks.map((block) => block.reason)).toEqual([
      ['nenhum exercício com revisão vencida hoje'],
      ['nenhum Ofício para estudar: 5 aguardando'],
      ['nenhum ponto fraco para reforçar hoje'],
      ['nenhum cartão vencido nem novo hoje'],
    ]);
    expect(days[firstNothing]?.streak).toBe(34); // a de ontem: o dia ainda não acabou
    expect(days[firstNothing + 1]?.streak).toBe(0);
  });
});

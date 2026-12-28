import { countedAt } from '../calendar';
import { schedule } from '../memory/fsrs-adapter';
import { gradeOf } from '../memory/review';
import type {
  Attempt,
  ISODate,
  MemoryItem,
  ProofKind,
  ReviewHistory,
  ReviewHistoryEntry,
  Rng,
  SkillState,
  StateSnapshot,
  TrapItem,
} from '../types';

// Montagem de estados para os testes do core. Fora do `index.ts`.

export const NOW: ISODate = '2026-12-15T15:00:00.000Z';

export const ALL_PROOFS: ProofKind[] = [
  'conceitual',
  'fluencia',
  'problemas',
  'autonomia',
  'explicacao',
];

/** Um Ofício sem histórico; `proofs` recebe só os tipos de prova conquistados. */
export function makeSkill(
  overrides: Partial<Omit<SkillState, 'proofs'>> & { proofs?: readonly ProofKind[] } = {},
): SkillState {
  const { proofs = [], ...rest } = overrides;
  const id = rest.id ?? 'A';
  return {
    id,
    subjectId: 'materia',
    name: `Ofício ${id}`,
    depth: 1,
    prereqIds: [],
    notApplicable: [],
    errors: [],
    estimatedMinutes: 20,
    hasStudy: false,
    ...rest,
    proofs: proofs.map((kind) => ({ kind, at: '2026-12-01T15:00:00.000Z', itemId: 'item' })),
  };
}

/** Item de Ofício `A`; com `dueAt`, tem cartão do FSRS vencendo nessa data. */
export function makeItem(
  itemId: string,
  { dueAt, ...overrides }: Partial<Omit<MemoryItem, 'itemId' | 'card'>> & { dueAt?: ISODate } = {},
): MemoryItem {
  return {
    itemId,
    skillId: 'A',
    kind: 'aberta',
    dimension: null,
    category: null,
    card:
      dueAt === undefined
        ? null
        : {
            dueAt,
            stability: 5,
            difficulty: 5,
            scheduledDays: 5,
            learningSteps: 0,
            reps: 2,
            lapses: 0,
            state: 2,
            lastReviewAt: new Date(Date.parse(dueAt) - 5 * 86_400_000).toISOString(),
          },
    ...overrides,
  };
}

/** Armadilha ativa do exercício `trapOf`, no Ofício `A`, sem revisão agendada. */
export function makeTrap(
  itemId: string,
  trapOf: string,
  overrides: Partial<Omit<TrapItem, 'itemId' | 'trapOf'>> = {},
): TrapItem {
  return { itemId, skillId: 'A', trapOf, archived: false, card: null, ...overrides };
}

/** Exercício certo do item, em `at`. */
export function makeAttempt(
  itemId: string,
  at: ISODate,
  overrides: Partial<Attempt> = {},
): Attempt {
  return {
    skillId: 'A',
    itemId,
    at,
    correct: true,
    viewedSolution: false,
    kind: 'exercicio',
    grade: null,
    cardTry: null,
    writtenChars: 0,
    roundId: null,
    proofsEarned: [],
    awaitingGrade: false,
    ...overrides,
  };
}

/** Uma matéria ativa (`materia`), sem Ofício nem histórico. */
export function makeState(overrides: Partial<StateSnapshot> = {}): StateSnapshot {
  return {
    now: NOW,
    timezone: 'America/Sao_Paulo',
    skills: [],
    memory: [],
    traps: [],
    subjects: [{ id: 'materia', weight: 100, archived: false }],
    attempts: [],
    ...overrides,
  };
}

/** Gerador com semente (mulberry32), para os testes de sorteio. */
export function seededRng(seed: number): Rng {
  let state = seed;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * O estado depois da resposta: a tentativa entra em `attempts` e o cartão do item (de `memory`
 * ou de `traps`) é refeito pelo `schedule`, como o banco faz. Assim os dias dos testes saem do
 * FSRS. Tentativa sem nota (solução vista, Explicação) não mexe no cartão.
 */
export function withAnswer(state: StateSnapshot, attempt: Attempt): StateSnapshot {
  const grade = gradeOf(attempt);
  const next = <T extends { itemId: string; card: MemoryItem['card'] }>(item: T): T =>
    grade === null || item.itemId !== attempt.itemId
      ? item
      : {
          ...item,
          card: schedule(
            item.card,
            grade,
            countedAt(attempt, state.timezone),
            state.timezone,
            attempt.at,
          ),
        };
  return {
    ...state,
    memory: state.memory.map(next),
    traps: state.traps.map(next),
    attempts: [...state.attempts, attempt],
  };
}

/**
 * Histórico de um Ofício para os testes de prova: o ID da tentativa é a posição dela (t1, t2...),
 * e cada uma usa um item próprio. O padrão é um acerto rápido e sem raciocínio, sem prova nenhuma.
 */
export function makeHistory(...attempts: Partial<ReviewHistoryEntry>[]): ReviewHistory {
  return attempts.map((attempt, i) => ({
    reviewLogId: `t${i + 1}`,
    itemId: `item${i + 1}`,
    at: '2026-12-10T15:00:00.000Z',
    correct: true,
    viewedSolution: false,
    answerMs: 1000,
    reasoningChars: 0,
    roundId: null,
    kind: 'multipla_escolha',
    dimension: null,
    evidence: null,
    category: null,
    expectedSeconds: null,
    rubric: null,
    ...attempt,
  }));
}

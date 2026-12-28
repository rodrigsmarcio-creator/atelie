import { describe, expect, test } from 'vitest';
import { DAY_MS } from '../calendar';
import { evaluateProofs } from '../mastery/proof';
import { schedule } from '../memory/fsrs-adapter';
import { gradeOf } from '../memory/review';
import { makeAttempt, makeItem, makeSkill, makeState, seededRng } from '../testing/builders';
import type {
  Attempt,
  DaySession,
  ItemCategory,
  ItemEvidence,
  MemoryItem,
  ReviewHistoryEntry,
  SessionMode,
  StateSnapshot,
  ULID,
} from '../types';
import { dueItems } from './queue';
import { planSession } from './session';

// A fila de revisões de quem segue o app (ATL-239). Um aluno simulado faz, todo dia, tudo o
// que a sessão Completa lista, com 85% de acerto sorteado com semente; a Jane nunca avalia.
// Duas matérias (60/40), 6 Ofícios em cadeia cada, conteúdo no mínimo do docs/09.

const START = Date.parse('2026-01-05T22:00:00.000Z'); // 19h em São Paulo
const dayAt = (day: number) => new Date(START + day * DAY_MS).toISOString();
const TZ = 'America/Sao_Paulo';
const DAYS = 56; // 8 semanas
const HIT_RATE = 0.85;

const EVIDENCES: ItemEvidence[] = [
  'reconhecimento',
  'interpretacao',
  'representacao',
  'discriminacao',
];
const PROBLEMS: ItemCategory[] = [
  'rotineira',
  'rotineira',
  'nao_rotineira',
  'nao_rotineira',
  'transferencia',
];

interface Catalog {
  evidence: Map<ULID, ItemEvidence>;
}

function curriculum(): { state: StateSnapshot; catalog: Catalog } {
  const evidence = new Map<ULID, ItemEvidence>();
  const chains: [string, number][] = [
    ['calculo', 60],
    ['redes', 40],
  ];
  const LENGTH = 18;
  const skills = chains.flatMap(([subjectId], s) =>
    Array.from({ length: LENGTH }, (_, depth) =>
      makeSkill({
        id: `${'CR'[s]}${depth + 1}`,
        subjectId,
        name: `${'CR'[s]}${depth + 1}`,
        depth: depth + 1,
        prereqIds: depth === 0 ? [] : [`${'CR'[s]}${depth}`],
        estimatedMinutes: 25,
      }),
    ),
  );
  const memory = skills.flatMap(({ id: skillId }): MemoryItem[] => {
    const item = (suffix: string, overrides: Partial<MemoryItem> = {}) =>
      makeItem(`${skillId}-${suffix}`, { skillId, kind: 'multipla_escolha', ...overrides });
    const concept = EVIDENCES.map((e, i) => {
      evidence.set(`${skillId}-c${i + 1}`, e);
      return item(`c${i + 1}`, { dimension: 'conceitual' });
    });
    return [
      ...concept,
      ...Array.from({ length: 8 }, (_, i) => item(`f${i + 1}`, { dimension: 'fluencia' })),
      ...PROBLEMS.map((category, i) => item(`p${i + 1}`, { dimension: 'problemas', category })),
      item('g1'),
      item('g2'),
      item('x1', { dimension: 'explicacao', kind: 'aberta' }),
      ...Array.from({ length: 6 }, (_, i) => item(`k${i + 1}`, { kind: 'cartao' })),
    ];
  });
  return {
    state: makeState({
      now: dayAt(0),
      skills,
      memory,
      subjects: chains.map(([id, weight]) => ({ id, weight, archived: false })),
    }),
    catalog: { evidence },
  };
}

interface LoadDay {
  day: number;
  dueExercises: number; // exercícios vencidos na hora do plano
  inReview: number; // feitos no bloco 1
  inReinforcement: number; // vencidos feitos no bloco 3
  meanLate: number; // atraso médio, em dias, dos exercícios vencidos
  newMaterialMinutes: number; // minutos do bloco 2
  reviewMinutes: number; // minutos do bloco 1
  proofs: number; // provas acumuladas até o fim do dia
  reason: string[]; // motivo do bloco 1
}

/** 40 dias seguindo a sessão Completa inteira. */
function followAll(mode: SessionMode): { days: LoadDay[] } {
  const { state: start, catalog } = curriculum();
  const rng = seededRng(239);
  let state = start;
  const history = new Map<ULID, ReviewHistoryEntry[]>();
  const days: LoadDay[] = [];
  let logs = 0;

  const answer = (itemId: ULID, at: string, roundId: ULID | null) => {
    const item = state.memory.find((m) => m.itemId === itemId);
    if (item === undefined) throw new Error(`item ${itemId} sumiu`);
    const isCard = item.kind === 'cartao';
    const explanation = item.dimension === 'explicacao';
    const hit = rng() < HIT_RATE;
    const attempt: Attempt = isCard
      ? makeAttempt(itemId, at, {
          skillId: item.skillId,
          kind: 'cartao',
          grade: hit ? 3 : 1,
          correct: hit,
        })
      : makeAttempt(itemId, at, {
          skillId: item.skillId,
          correct: explanation ? null : hit,
          awaitingGrade: explanation,
          roundId,
        });
    const skill = state.skills.find((s) => s.id === item.skillId);
    if (skill === undefined) throw new Error('Ofício sumiu');
    let proofsEarned: Attempt['proofsEarned'] = [];
    let skills = state.skills;
    if (!isCard) {
      const own = history.get(skill.id) ?? [];
      logs++;
      own.push({
        reviewLogId: `L${String(logs).padStart(6, '0')}`,
        itemId,
        at,
        correct: attempt.correct,
        viewedSolution: false,
        answerMs: 5000,
        reasoningChars: 0,
        roundId,
        kind: item.kind,
        dimension: item.dimension,
        evidence: catalog.evidence.get(itemId) ?? null,
        category: item.category,
        expectedSeconds: null,
        rubric: null,
      });
      history.set(skill.id, own);
      const earned = evaluateProofs(skill, own, at, TZ);
      proofsEarned = earned.map(({ kind }) => kind);
      skills = state.skills.map((s) =>
        s.id === skill.id
          ? {
              ...s,
              proofs: [...s.proofs, ...earned.map(({ kind }) => ({ kind, at, itemId }))],
              errors: attempt.correct === false ? [...s.errors, at] : s.errors,
            }
          : s,
      );
    }
    const done = { ...attempt, proofsEarned };
    const grade = gradeOf(done);
    state = {
      ...state,
      skills,
      attempts: [...state.attempts, done],
      memory:
        grade === null
          ? state.memory
          : state.memory.map((m) =>
              m.itemId === itemId ? { ...m, card: schedule(m.card, grade, at, TZ) } : m,
            ),
    };
  };

  for (let day = 0; day < DAYS; day++) {
    const at = dayAt(day);
    // A Jane avalia de manhã as Explicações de ontem, aprovando: a matéria nova segue.
    const graded = new Date(Date.parse(at) - 8 * 3_600_000).toISOString();
    for (const [skillId, own] of history) {
      let changed = false;
      for (const entry of own) {
        if (entry.dimension === 'explicacao' && entry.rubric === null && entry.at < graded) {
          entry.rubric = {
            correcao: 2,
            justificativa: 2,
            coerencia: 2,
            aplicacao: 2,
            limitacoes: 1,
          };
          changed = true;
        }
      }
      if (!changed) continue;
      const skill = state.skills.find((s) => s.id === skillId);
      if (skill === undefined) continue;
      const earned = evaluateProofs(skill, own, graded, TZ);
      state = {
        ...state,
        skills: state.skills.map((s) =>
          s.id === skillId
            ? {
                ...s,
                proofs: [
                  ...s.proofs,
                  ...earned.map(({ kind }) => ({ kind, at: graded, itemId: '' })),
                ],
              }
            : s,
        ),
        attempts: state.attempts.map((a) =>
          a.skillId === skillId && a.awaitingGrade && a.at < graded
            ? { ...a, awaitingGrade: false }
            : a,
        ),
      };
    }
    state = { ...state, now: at };
    const due = dueItems(state).filter(({ itemId }) =>
      state.memory.some((m) => m.itemId === itemId && m.kind !== 'cartao'),
    );
    const session: DaySession = planSession(state, mode);
    const [review, study, reinforcement, cards] = session.blocks;
    const dueIds = new Set(due.map(({ itemId }) => itemId));
    const reviewIds = (review?.items ?? []).flatMap((i) => i.itemIds);
    const reinforcementIds = (reinforcement?.items ?? []).flatMap((i) => i.itemIds);
    // Uma resposta por vez, na ordem da sessão; um minuto entre elas.
    let minute = 0;
    const next = () => new Date(Date.parse(at) + minute++ * 60_000).toISOString();
    for (const id of reviewIds) answer(id, next(), null);
    for (const item of study?.items ?? []) {
      for (const exercise of item.exercises) {
        answer(
          exercise.itemId,
          next(),
          exercise.goal === 'problemas' ? (exercise.roundId ?? `${item.skillId}-${day}`) : null,
        );
      }
    }
    for (const id of reinforcementIds) answer(id, next(), null);
    for (const id of (cards?.items ?? []).flatMap((i) => i.itemIds)) answer(id, next(), null);
    days.push({
      day,
      dueExercises: due.length,
      inReview: reviewIds.filter((id) => dueIds.has(id)).length,
      inReinforcement: reinforcementIds.filter((id) => dueIds.has(id)).length,
      meanLate: due.length === 0 ? 0 : due.reduce((s, d) => s + d.daysLate, 0) / due.length,
      newMaterialMinutes: study?.minutes ?? 0,
      reviewMinutes: review?.minutes ?? 0,
      proofs: state.skills.reduce((s, skill) => s + skill.proofs.length, 0),
      reason: review?.reason ?? [],
    });
  }
  return { days };
}

/** Os vencidos que ficaram sem fazer, em média por dia, em cada semana. */
const leftPerWeek = (days: readonly LoadDay[]) =>
  Array.from({ length: Math.floor(days.length / 7) }, (_, week) => {
    const span = days.slice(week * 7, week * 7 + 7);
    return span.reduce((sum, d) => sum + d.dueExercises - d.inReview - d.inReinforcement, 0) / 7;
  });

describe.each(['completa', 'curta'] as const)('a fila de revisões na %s (D-150)', (mode) => {
  const { days } = followAll(mode);
  const weeks = leftPerWeek(days);

  test('a sobra de vencidos não cresce até o fim das 8 semanas', () => {
    // Média por dia nas 3 últimas semanas. Medido em 28/12 (planos/ATL-239-fila-de-revisoes.md):
    // sem a regra, 17,3 na Completa e 8 na Curta, subindo; com ela, 9,7 e 4,3.
    const last = weeks.slice(-3).reduce((sum, w) => sum + w, 0) / 3;
    expect(last).toBeLessThanOrEqual(mode === 'completa' ? 12 : 6);
  });

  test('a matéria nova segue: o bloco 2 nunca perde mais que o teto da regra', () => {
    const ceiling = mode === 'completa' ? 50 : 25;
    const taken = mode === 'completa' ? 6 : 3;
    for (const day of days) {
      if (day.newMaterialMinutes > 0) {
        expect(day.newMaterialMinutes).toBeGreaterThanOrEqual(ceiling - taken - 25);
      }
    }
    const studied = days.filter((d) => d.newMaterialMinutes > 0);
    const average = studied.reduce((sum, d) => sum + d.newMaterialMinutes, 0) / studied.length;
    expect(average).toBeGreaterThanOrEqual(ceiling - taken);
  });

  test('o motivo do bloco 1 diz quando a regra agiu', () => {
    const acted = days.filter((d) => d.reason.some((line) => line.startsWith('fila de revisões')));
    expect(acted.length).toBeGreaterThan(0);
    for (const day of acted) {
      expect(day.reason.some((line) => line.startsWith('+'))).toBe(true);
    }
  });
});

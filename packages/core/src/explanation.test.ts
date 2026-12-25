import { describe, expect, test } from 'vitest';
import { mastery } from './mastery/mastery';
import { evaluateProofs } from './mastery/proof';
import { gradeOf } from './memory/review';
import { buildQueues } from './planner/queue';
import { planSession } from './planner/session';
import { streak } from './streak/streak';
import { makeAttempt, makeItem, makeSkill, makeState, NOW } from './testing/builders';
import type { ReviewHistoryEntry, RubricScores } from './types';
import { totalXp, xpOf } from './xp/xp';

// A Explicação que o app não corrige (D-100): `correct` é `null`, nem acerto nem erro, antes
// e depois da nota da Jane. Só a prova dá resultado.

const AT = '2026-12-15T14:00:00.000Z';
const SP = 'America/Sao_Paulo';
const pending = makeAttempt('texto', AT, { correct: null, writtenChars: 400 });

describe('Explicação sem nota', () => {
  test('não agenda revisão', () => {
    expect(gradeOf(pending)).toBeNull();
    expect(gradeOf({ ...pending, correct: false })).toBe(1); // o erro de verdade agenda
  });

  test('não entra no reforço nem baixa a confiança', () => {
    const skill = makeSkill({ proofs: ['conceitual'] });
    const state = makeState({
      skills: [skill],
      memory: [makeItem('texto', { dimension: 'explicacao' })],
      attempts: [pending],
    });
    expect(buildQueues(state)[0]).toMatchObject({ wrongItems: [], recentErrors: 0 });
    expect(planSession(state, 'completa').blocks[2]?.skipped).toBe(true);
    expect(mastery(skill, NOW).confidence).toBeCloseTo(1 / 5);
  });

  test('não dá XP, mas conta para a ofensiva', () => {
    expect(xpOf(pending)).toBe(0);
    expect(streak([pending], NOW, SP)).toEqual({ current: 1, best: 1, activeToday: true });
  });
});

describe('provas', () => {
  const entry = (rubric: RubricScores | null): ReviewHistoryEntry => ({
    reviewLogId: 'log',
    itemId: 'texto',
    at: AT,
    correct: null,
    viewedSolution: false,
    answerMs: 60_000,
    reasoningChars: 100,
    roundId: null,
    kind: 'aberta',
    dimension: 'explicacao',
    evidence: null,
    category: null,
    expectedSeconds: null,
    rubric,
  });
  const good = {
    correcao: 2,
    justificativa: 2,
    coerencia: 2,
    aplicacao: 1,
    limitacoes: 1,
  } as const;
  const run = (rubric: RubricScores | null) =>
    evaluateProofs(makeSkill(), [entry(rubric)], NOW, SP).map(({ kind }) => kind);

  test('sem nota não prova nada, nem a Autonomia', () => {
    expect(run(null)).toEqual([]);
  });

  test('aprovada prova só a Explicação e dá os 40 do bônus; reprovada, nada', () => {
    expect(run(good)).toEqual(['explicacao']);
    expect(run({ ...good, correcao: 1 })).toEqual([]);
    expect(totalXp([{ ...pending, proofsEarned: ['explicacao'] }], NOW, 'America/Sao_Paulo')).toBe(
      40,
    );
  });
});

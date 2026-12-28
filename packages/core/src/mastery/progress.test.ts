import { describe, expect, test } from 'vitest';
import { makeSkill } from '../testing/builders';
import type {
  ItemCategory,
  ProofKind,
  ReviewHistory,
  ReviewHistoryEntry,
  RubricScores,
} from '../types';
import { evaluateProofs, isMet, proofProgress, type ProofPart } from './proof';

// O progresso por dimensão (ATL-241): a mesma conta dos critérios de prova.

const NOW = '2026-12-20T15:00:00.000Z';
const TIMEZONE = 'America/Sao_Paulo';
const DAY_1 = '2026-12-10T15:00:00.000Z';
const DAY_2 = '2026-12-11T15:00:00.000Z';

type Attempt = Partial<ReviewHistoryEntry>;

// Como em proof.test.ts: o ID é a posição; o padrão é um acerto rápido, sem prova nenhuma.
function history(...attempts: Attempt[]): ReviewHistory {
  return attempts.map((attempt, i) => ({
    reviewLogId: `t${i + 1}`,
    itemId: `item${i + 1}`,
    at: DAY_1,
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

const times = (n: number, attempt: Attempt): Attempt[] => Array.from({ length: n }, () => attempt);

function progressOf(entries: ReviewHistory, proofs: ProofKind[] = []) {
  return proofProgress(makeSkill({ proofs }), entries, NOW, TIMEZONE);
}
function partsOf(entries: ReviewHistory, dimension: ProofKind): Record<string, string> {
  const found = progressOf(entries).find((p) => p.dimension === dimension);
  return Object.fromEntries(
    (found?.parts ?? []).map(({ key, done, needed }: ProofPart) => [key, `${done}/${needed}`]),
  );
}

const fluencia: Attempt = { dimension: 'fluencia' };
const problem = (category: ItemCategory, correct = true, roundId = 'R1'): Attempt => ({
  dimension: 'problemas',
  category,
  roundId,
  correct,
});
const rubric = (r: Partial<RubricScores>): Attempt => ({
  dimension: 'explicacao',
  kind: 'aberta',
  correct: null,
  rubric: { correcao: 2, justificativa: 2, coerencia: 1, aplicacao: 1, limitacoes: 0, ...r },
});

describe('proofProgress', () => {
  test('sem histórico: as 5 dimensões, nada feito', () => {
    const progress = progressOf([]);
    expect(progress.map(({ dimension }) => dimension)).toEqual([
      'conceitual',
      'fluencia',
      'problemas',
      'autonomia',
      'explicacao',
    ]);
    expect(progress.every(({ proven, parts }) => !proven && !isMet(parts))).toBe(true);
    expect(partsOf([], 'fluencia')).toEqual({
      acertos: '0/9',
      dias: '0/2',
      itens_diferentes: '0/6',
    });
  });

  test('dimensão que não se aplica não aparece; provada volta sem conta', () => {
    const skill = makeSkill({ notApplicable: ['explicacao'], proofs: ['autonomia'] });
    const progress = proofProgress(skill, [], NOW, TIMEZONE);
    expect(progress.map(({ dimension }) => dimension)).not.toContain('explicacao');
    expect(progress.find(({ dimension }) => dimension === 'autonomia')).toEqual({
      dimension: 'autonomia',
      proven: true,
      parts: [],
      awaitingGrade: 0,
    });
  });

  test('Fluência: "7 de 9" acertos na janela, dias cheios e itens diferentes', () => {
    const entries = history(
      ...times(4, { ...fluencia, at: DAY_1 }),
      ...times(3, { ...fluencia, at: DAY_2 }),
      { ...fluencia, at: DAY_2, correct: false },
    );
    expect(partsOf(entries, 'fluencia')).toEqual({
      acertos: '7/9',
      dias: '2/2', // os 4 por dia contam exercícios, certos ou não
      itens_diferentes: '8/6',
    });
  });

  test('Compreensão conceitual: evidências, discriminação e dias', () => {
    const entries = history(
      { dimension: 'conceitual', evidence: 'reconhecimento', at: DAY_1 },
      { dimension: 'conceitual', evidence: 'interpretacao', at: DAY_2 },
      // A última da representação é erro: ela não conta.
      { dimension: 'conceitual', evidence: 'representacao', at: DAY_2 },
      { dimension: 'conceitual', evidence: 'representacao', at: DAY_2, correct: false },
    );
    expect(partsOf(entries, 'conceitual')).toEqual({
      evidencias: '2/3',
      discriminacao: '0/1',
      dias: '2/2',
    });
  });

  test('Resolução: um exercício de outra dimensão no meio não zera a rodada', () => {
    const entries = history(
      problem('rotineira'),
      problem('nao_rotineira', false),
      fluencia,
      problem('transferencia'),
    );
    expect(partsOf(entries, 'problemas')).toEqual({
      rotineira: '1/2',
      nao_rotineira: '1/2',
      transferencia: '1/1',
      acertos: '2/4',
      transferencia_certa: '1/1',
    });
  });

  test('Resolução: rodada reprovada ou com solução vista recomeça do zero', () => {
    const reprovada = history(
      problem('rotineira', false),
      problem('rotineira', false),
      problem('nao_rotineira'),
      problem('nao_rotineira'),
      problem('transferencia'),
    );
    expect(evaluateProofs(makeSkill(), reprovada, NOW, TIMEZONE)).toEqual([]);
    expect(Object.values(partsOf(reprovada, 'problemas'))).toEqual([
      '0/2',
      '0/2',
      '0/1',
      '0/4',
      '0/1',
    ]);
    const vista = history(problem('rotineira'), { ...problem('rotineira'), viewedSolution: true });
    expect(partsOf(vista, 'problemas').rotineira).toBe('0/2');
  });

  test('Resolução: categoria sobrando não cumpre (exata), como na prova', () => {
    const entries = history(
      problem('rotineira'),
      problem('rotineira'),
      problem('rotineira'),
      problem('nao_rotineira'),
      problem('nao_rotineira'),
      problem('transferencia'),
    );
    const parts = progressOf(entries).find((p) => p.dimension === 'problemas')?.parts ?? [];
    expect(isMet(parts)).toBe(false);
    expect(evaluateProofs(makeSkill(), entries, NOW, TIMEZONE)).toEqual([]);
    // 6 respondidos: a rodada fechou sem a prova, e a barra recomeça do zero.
    expect(Object.values(partsOf(entries, 'problemas'))).toEqual([
      '0/2',
      '0/2',
      '0/1',
      '0/4',
      '0/1',
    ]);
  });

  test('Resolução: 5 respondidos fora da composição também fecham a rodada', () => {
    const entries = history(
      problem('rotineira'),
      problem('rotineira'),
      problem('rotineira'),
      problem('nao_rotineira'),
      problem('transferencia'),
    );
    expect(partsOf(entries, 'problemas').rotineira).toBe('0/2');
    // Com 4, a rodada segue aberta: a barra mostra a sobra, que não cumpre.
    expect(partsOf(history(...times(3, problem('rotineira'))), 'problemas').rotineira).toBe('3/2');
  });

  test('Explicação: a nota mais perto da prova e as que aguardam a Jane', () => {
    const entries = history(
      rubric({ correcao: 1 }), // soma 5, um critério abaixo do mínimo
      rubric({}), // soma 6, todos no mínimo
      { dimension: 'explicacao', kind: 'aberta', correct: null },
      { dimension: 'explicacao', kind: 'aberta', correct: null, viewedSolution: true },
    );
    const explicacao = progressOf(entries).find((p) => p.dimension === 'explicacao');
    expect(explicacao?.awaitingGrade).toBe(1);
    expect(partsOf(entries, 'explicacao')).toEqual({ nota: '6/8', minimos: '5/5' });
  });

  test('Autonomia: acerto lento ou com raciocínio', () => {
    expect(partsOf(history({}), 'autonomia')).toEqual({ acerto_autonomo: '0/1' });
    expect(partsOf(history({ answerMs: 3000 }), 'autonomia')).toEqual({ acerto_autonomo: '1/1' });
  });

  // A barra cheia no histórico de agora é a prova que evaluateProofs dá do zero.
  test.each<[string, ReviewHistory, ProofKind]>([
    [
      'Fluência',
      history(...times(5, fluencia), ...times(4, { ...fluencia, at: DAY_2 })),
      'fluencia',
    ],
    [
      'Conceitual',
      history(
        { dimension: 'conceitual', evidence: 'reconhecimento', at: DAY_1 },
        { dimension: 'conceitual', evidence: 'interpretacao', at: DAY_2 },
        { dimension: 'conceitual', evidence: 'discriminacao', at: DAY_2 },
      ),
      'conceitual',
    ],
    [
      'Resolução',
      history(
        problem('rotineira'),
        problem('rotineira'),
        problem('nao_rotineira'),
        problem('nao_rotineira', false),
        problem('transferencia'),
      ),
      'problemas',
    ],
    ['Explicação', history(rubric({ coerencia: 2, aplicacao: 2 })), 'explicacao'],
  ])('%s: barra cheia ⇔ prova', (_name, entries, dimension) => {
    const parts = progressOf(entries).find((p) => p.dimension === dimension)?.parts ?? [];
    expect(isMet(parts)).toBe(true);
    const earned = evaluateProofs(makeSkill(), entries, NOW, TIMEZONE).map(({ kind }) => kind);
    expect(earned).toContain(dimension);
    // Um passo antes, a barra não está cheia e a prova não sai.
    const before = entries.slice(0, -1);
    const partsBefore = progressOf(before).find((p) => p.dimension === dimension)?.parts ?? [];
    expect(isMet(partsBefore)).toBe(false);
    expect(
      evaluateProofs(makeSkill(), before, NOW, TIMEZONE).map(({ kind }) => kind),
    ).not.toContain(dimension);
  });

  test('tentativa depois de `now` e cartão não contam', () => {
    const entries = history(
      { answerMs: 9000, at: '2026-12-21T15:00:00.000Z' },
      {
        answerMs: 9000,
        kind: 'cartao',
      },
    );
    expect(partsOf(entries, 'autonomia')).toEqual({ acerto_autonomo: '0/1' });
  });
});

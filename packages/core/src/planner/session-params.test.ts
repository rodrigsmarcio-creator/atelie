import { expect, test, vi } from 'vitest';
import fixture from '../../test/fixtures/seed.json';
import { expectDeterministic } from '../testing/expect-deterministic';
import { makeAttempt, makeItem, makeSkill, makeState } from '../testing/builders';
import type { StateSnapshot } from '../types';
import { planSession } from './session';

// Outros números no lugar dos de `params.ts`: arquivo à parte, porque a troca vale para
// todo ele. Janela de erro maior, e uma Curta que não comporta nenhum item de prática.
vi.mock('../params', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  ERROR_WINDOW_DAYS: 30,
  LEARN_MINUTES: 4,
  BLOCK_MINUTES_SHORT: { revisao_previa: 1, materia_nova: 25, reforco: 1, cartoes: 1 },
}));

const seed = fixture as StateSnapshot;

// O seed sem os acertos que vieram depois dos dois erros: acertados, eles iriam para a fixação
// (D-130) e sairiam do reforço com qualquer janela.
const wrong = seed.attempts.filter(
  (a) => a.kind === 'exercicio' && a.correct === false && !a.viewedSolution,
);
const uncorrected: StateSnapshot = {
  ...seed,
  attempts: seed.attempts.filter((a) => !wrong.some((e) => e.itemId === a.itemId && a.at > e.at)),
};

test('mudar um número muda o breakdown e os params, e segue determinístico', () => {
  const session = planSession(uncorrected, 'completa');
  // Com 30 dias, o erro de 25/11 também conta; com 14, só o do Máximos e mínimos.
  expect(session.blocks[2]?.items.map((item) => item.breakdown.errosRecentes)).toEqual([1, 1]);
  expect(session.params.ERROR_WINDOW_DAYS).toBe(30);
  expectDeterministic((state) => planSession(state, 'completa'), uncorrected);
});

test('bloco que não comporta nenhum item é pulado com motivo; o bloco 2, nunca', () => {
  const { blocks } = planSession(seed, 'curta');
  expect(blocks.map((block) => block.skipped)).toEqual([false, false, true, true]);
  expect(blocks.map((block) => block.reason[0])).toEqual([
    '3 exercícios em 1 Ofício',
    '2 Ofícios para estudar', // Cálculo e Redes, pelo peso (D-123)
    // O bloco 1 levou os vencidos que o reforço traria: sem nada, o reforço diz isso, e não
    // para onde foi o minuto, como o bloco 4, que tinha cartão e cedeu o tempo.
    'nenhum ponto fraco para reforçar hoje',
    'o 1 min do bloco foi para a fila de revisões do bloco 1',
  ]);
  // O bloco 1 de 1 min ganha o minuto que cada um dos blocos 3 e 4 não usa e os 3 da matéria
  // nova (D-150): com a fila de vencidos, deixa de ser pulado.
  expect(blocks[0]?.reason).toEqual(
    expect.arrayContaining(['+2 min que sobravam nos blocos 3 e 4', '+3 min da matéria nova']),
  );
});

test('sem exercício vencido, o bloco de 1 min é pulado com motivo', () => {
  const state = makeState({
    skills: [makeSkill()],
    memory: [makeItem('k1', { kind: 'cartao', dueAt: '2026-12-14T15:00:00.000Z' })],
    attempts: [makeAttempt('k1', '2026-12-10T15:00:00.000Z', { kind: 'cartao', grade: 3 })],
  });
  const { blocks } = planSession(state, 'curta');
  expect(blocks[3]).toMatchObject({
    skipped: true,
    reason: ['o bloco de 1 min não comporta nenhum cartão'],
  });
});

test('sem vencido, o reforço de 1 min com um erro é pulado com motivo', () => {
  const state = makeState({
    skills: [makeSkill({ proofs: ['autonomia'] })],
    memory: [makeItem('e1', { dueAt: '2026-12-30T15:00:00.000Z' })],
    attempts: [makeAttempt('e1', '2026-12-13T15:00:00.000Z', { correct: false })],
  });
  const { blocks } = planSession(state, 'curta');
  expect(blocks[2]).toMatchObject({
    skipped: true,
    reason: ['o bloco de 1 min não comporta nenhum exercício'],
  });
});

test('a duração da fase Aprender vem de params', () => {
  const session = planSession(makeState({ skills: [makeSkill({ hasStudy: true })] }), 'completa');
  expect(session.blocks[1]?.items[0]?.learnMinutes).toBe(4);
  expect(session.params).toMatchObject({ LEARN_MINUTES: 4, LEARN_MAX_SHARE: 0.5 });
});

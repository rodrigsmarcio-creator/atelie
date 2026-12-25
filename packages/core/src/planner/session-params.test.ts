import { expect, test, vi } from 'vitest';
import fixture from '../../test/fixtures/seed.json';
import { expectDeterministic } from '../testing/expect-deterministic';
import { makeSkill, makeState } from '../testing/builders';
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
  expect(blocks.map((block) => block.skipped)).toEqual([true, false, true, true]);
  expect(blocks.map((block) => block.reason[0])).toEqual([
    'o bloco de 1 min não comporta nenhum exercício',
    '2 Ofícios para estudar', // Cálculo e Redes, pelo peso (D-123)
    'o bloco de 1 min não comporta nenhum exercício',
    'o bloco de 1 min não comporta nenhum cartão',
  ]);
});

test('a duração da fase Aprender vem de params', () => {
  const session = planSession(makeState({ skills: [makeSkill({ hasStudy: true })] }), 'completa');
  expect(session.blocks[1]?.items[0]?.learnMinutes).toBe(4);
  expect(session.params).toMatchObject({ LEARN_MINUTES: 4, LEARN_MAX_SHARE: 0.5 });
});

import { expect, test, vi } from 'vitest';
import fixture from '../../test/fixtures/seed.json';
import type { StateSnapshot } from '../types';
import * as fixation from './fixation';
import { planSession } from './session';

// O repasse do histórico da fixação é a conta mais cara da sessão: roda uma vez por
// `planSession`, também no plano personalizado, que refaz os blocos para os avisos (D-129, D-130).
vi.mock('./fixation', async (importOriginal) => {
  const original = await importOriginal<typeof fixation>();
  return { ...original, fixationOf: vi.fn(original.fixationOf) };
});

const seed = fixture as StateSnapshot;

test('fixationOf roda uma vez por planSession, no recomendado e no personalizado', () => {
  const counted = vi.mocked(fixation.fixationOf);
  planSession(seed, 'completa');
  expect(counted).toHaveBeenCalledTimes(1);
  counted.mockClear();
  // Sem revisões: o aviso refaz os blocos com mais minutos até as revisões entrarem.
  const session = planSession(seed, { methods: { exercicios: 50, cartoes: 12 } });
  expect(session.notices).toEqual([
    {
      subjectId: null,
      text: '3 exercícios de revisão ficaram de fora: com 6 min de revisões eles entram',
    },
  ]);
  expect(counted).toHaveBeenCalledTimes(1);
});

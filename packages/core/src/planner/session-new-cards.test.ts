import { describe, expect, test } from 'vitest';
import { schedule } from '../memory/fsrs-adapter';
import { gradeOf } from '../memory/review';
import {
  ALL_PROOFS,
  makeAttempt,
  makeItem,
  makeSkill,
  makeState,
  NOW,
  seededRng,
} from '../testing/builders';
import type { Attempt, DaySession, MemoryItem, SessionBlock, StateSnapshot } from '../types';
import { planSession } from './session';

// Cartões novos na sessão do dia (docs/03-gregor.md, seção 5; D-120). NOW é 12h de São Paulo.

const LAST_WEEK = '2026-12-08T15:00:00.000Z';
const YESTERDAY = '2026-12-14T15:00:00.000Z';
const TOMORROW = '2026-12-16T15:00:00.000Z';
const TZ = 'America/Sao_Paulo';

const freshCards = (skillId: string, n: number): MemoryItem[] =>
  Array.from({ length: n }, (_, i) =>
    makeItem(`${skillId}-k${String(i + 1).padStart(2, '0')}`, { skillId, kind: 'cartao' }),
  );

const cardsBlock = (session: DaySession): SessionBlock => {
  const block = session.blocks[3];
  if (block === undefined) throw new Error('sem o bloco 4');
  return block;
};
/** Os cartões novos do bloco 4, na ordem em que entram. */
const newIds = (state: StateSnapshot, mode: 'completa' | 'curta' = 'completa') =>
  cardsBlock(planSession(state, mode))
    .items.filter((item) => item.breakdown.cartoesNovos !== undefined)
    .flatMap((item) => item.itemIds);
const dueIds = (state: StateSnapshot) =>
  cardsBlock(planSession(state, 'completa'))
    .items.filter((item) => item.breakdown.vencidos !== undefined)
    .flatMap((item) => item.itemIds);

/** O cartão respondido em `at`: entra no histórico e, com nota, ganha o cartão do FSRS. */
function answerCard(
  state: StateSnapshot,
  itemId: string,
  at: string,
  extra: Partial<Attempt> = {},
) {
  const attempt = makeAttempt(itemId, at, {
    skillId: 'A',
    kind: 'cartao',
    grade: 3,
    ...extra,
  });
  const grade = gradeOf(attempt);
  return {
    ...state,
    attempts: [...state.attempts, attempt],
    memory: state.memory.map((item) =>
      item.itemId === itemId && grade !== null
        ? { ...item, card: schedule(item.card, grade, at, TZ) }
        : item,
    ),
  };
}

// Um Ofício lido (já tentado) com 10 cartões que nunca foram respondidos.
const tenNew = makeState({
  skills: [makeSkill({ id: 'A', proofs: ['conceitual'] })],
  memory: freshCards('A', 10),
  attempts: [makeAttempt('A-x', LAST_WEEK)],
});

describe('limite por dia', () => {
  const morning = '2026-12-15T12:00:00.000Z'; // 9h

  test('respondidos 2, o plano refeito mostra os 3 que faltam; respondidos 5, nenhum', () => {
    let state = answerCard(answerCard(tenNew, 'A-k01', morning), 'A-k02', morning);
    expect(newIds(state)).toEqual(['A-k03', 'A-k04', 'A-k05']);
    for (const itemId of ['A-k03', 'A-k04', 'A-k05']) state = answerCard(state, itemId, morning);
    expect(newIds(state)).toEqual([]);
    // Os acertos de hoje saem da fila (D-092): sem vencido nem novo, o bloco é pulado.
    expect(cardsBlock(planSession(state, 'completa'))).toMatchObject({
      skipped: true,
      reason: ['nenhum cartão vencido nem novo hoje'],
    });
  });

  test('no dia seguinte, mais 5 novos, depois dos que venceram', () => {
    let state = tenNew;
    for (const itemId of ['A-k01', 'A-k02', 'A-k03', 'A-k04', 'A-k05']) {
      state = answerCard(state, itemId, morning);
    }
    const tomorrow = { ...state, now: TOMORROW };
    expect(newIds(tomorrow)).toEqual(['A-k06', 'A-k07', 'A-k08', 'A-k09', 'A-k10']);
    expect([...dueIds(tomorrow)].sort()).toEqual(['A-k01', 'A-k02', 'A-k03', 'A-k04', 'A-k05']);
    expect(cardsBlock(planSession(tomorrow, 'completa')).items.map((i) => i.breakdown)).toEqual([
      { diasDeAtraso: 1, vencidos: 5 },
      { cartoesNovos: 5, origem: 1 },
    ]);
  });

  test('mais de 5 respondidos hoje (duas abas): o limite fica em zero, não negativo', () => {
    let state: StateSnapshot = { ...tenNew, memory: freshCards('A', 12) };
    for (let i = 1; i <= 7; i++) state = answerCard(state, `A-k0${i}`, morning);
    // A-k01 a A-k07: 7 cartões novos respondidos hoje.
    expect(newIds(state)).toEqual([]);
  });

  test('cartão visto só com a solução gasta o limite de hoje e volta como novo amanhã', () => {
    const seen = answerCard(tenNew, 'A-k01', morning, { viewedSolution: true, grade: null });
    expect(seen.memory.find((item) => item.itemId === 'A-k01')?.card).toBeNull();
    expect(newIds(seen)).toEqual(['A-k02', 'A-k03', 'A-k04', 'A-k05']);
    // Amanhã ele é um novo já visto: vai depois dos nunca tentados.
    const tomorrow = { ...seen, now: TOMORROW, memory: freshCards('A', 5) };
    expect(newIds(tomorrow)).toEqual(['A-k02', 'A-k03', 'A-k04', 'A-k05', 'A-k01']);
  });

  test('a virada do dia é a do fuso, não a de UTC', () => {
    let state = tenNew;
    // 20h de São Paulo (23h UTC do mesmo dia) e 22h (01h UTC do dia seguinte), no dia 15.
    for (const itemId of ['A-k01', 'A-k02', 'A-k03']) {
      state = answerCard(state, itemId, '2026-12-15T23:00:00.000Z', { grade: null });
    }
    for (const itemId of ['A-k04', 'A-k05']) {
      state = answerCard(state, itemId, '2026-12-16T01:00:00.000Z', { grade: null });
    }
    // 23h do dia 15 em São Paulo (02h UTC do dia 16): as 5 gastaram o limite do dia local.
    expect(newIds({ ...state, now: '2026-12-16T02:00:00.000Z' })).toEqual([]);
    // 00h30 do dia 16 em São Paulo: limite renovado, os nunca tentados primeiro.
    expect(newIds({ ...state, now: '2026-12-16T03:30:00.000Z' })).toEqual([
      'A-k06',
      'A-k07',
      'A-k08',
      'A-k09',
      'A-k10',
    ]);
  });
});

test('5 cartões sempre vistos com a solução não seguram os outros do Ofício', () => {
  const days = ['2026-12-15', '2026-12-16', '2026-12-17'].map((d) => `${d}T15:00:00.000Z`);
  let state = tenNew;
  const shown: string[][] = [];
  for (const at of days) {
    state = { ...state, now: at };
    const today = newIds(state);
    shown.push(today);
    for (const itemId of today) {
      state = answerCard(state, itemId, at, { viewedSolution: true, grade: null });
    }
  }
  expect(shown).toEqual([
    ['A-k01', 'A-k02', 'A-k03', 'A-k04', 'A-k05'],
    ['A-k06', 'A-k07', 'A-k08', 'A-k09', 'A-k10'], // os nunca tentados vêm antes
    ['A-k01', 'A-k02', 'A-k03', 'A-k04', 'A-k05'], // depois, o visto há mais tempo
  ]);
});

test('cartão respondido com Bom ganha cartão do FSRS e no outro dia volta como vencido', () => {
  const state = answerCard(tenNew, 'A-k01', NOW);
  const card = state.memory.find((item) => item.itemId === 'A-k01')?.card;
  expect(card).not.toBeNull();
  expect(newIds(state)).not.toContain('A-k01'); // nem novo nem vencido hoje
  expect(dueIds(state)).toEqual([]);
  const tomorrow = { ...state, now: TOMORROW };
  expect(dueIds(tomorrow)).toEqual(['A-k01']);
  expect(newIds(tomorrow)).not.toContain('A-k01');
  // Bom de novo: o FSRS marca a volta para uma semana depois; antes disso, não volta.
  const again = answerCard(tomorrow, 'A-k01', TOMORROW);
  expect(dueIds({ ...again, now: '2026-12-22T15:00:00.000Z' })).toEqual([]);
  expect(dueIds({ ...again, now: '2026-12-23T15:00:00.000Z' })).toEqual(['A-k01']);
});

describe('tempo do bloco', () => {
  // 12 vencidos no Ofício V e 5 novos no A.
  const state = makeState({
    skills: [makeSkill({ id: 'A' }), makeSkill({ id: 'V' })],
    memory: [
      ...Array.from({ length: 12 }, (_, i) =>
        makeItem(`V-d${String(i + 1).padStart(2, '0')}`, {
          skillId: 'V',
          kind: 'cartao',
          dueAt: YESTERDAY,
        }),
      ),
      ...freshCards('A', 5),
    ],
    attempts: [makeAttempt('A-x', LAST_WEEK), makeAttempt('V-x', LAST_WEEK, { skillId: 'V' })],
  });

  test('os vencidos vêm antes, e o corte pelo teto tira os novos primeiro', () => {
    // Completa: 20 min cabem 13 cartões; Curta: 10 min, 6.
    expect(newIds(state, 'completa')).toEqual(['A-k01']);
    const full = cardsBlock(planSession(state, 'completa'));
    expect(full.items.map((item) => [item.skillId, item.itemIds.length])).toEqual([
      ['V', 12],
      ['A', 1],
    ]);
    expect(full.reason).toEqual([
      '13 cartões em 2 Ofícios',
      '4 cartões de fora, pelo tempo do bloco',
    ]);
    expect(newIds(state, 'curta')).toEqual([]);
    expect(cardsBlock(planSession(state, 'curta')).items.map((i) => i.itemIds.length)).toEqual([6]);
  });

  test('`rng` não muda quais entram', () => {
    const sets = [1, 2, 3].map((seed) =>
      cardsBlock(planSession(state, 'completa', seededRng(seed)))
        .items.flatMap((item) => item.itemIds)
        .sort(),
    );
    expect(sets[1]).toEqual(sets[0]);
    expect(sets[2]).toEqual(sets[0]);
  });
});

test('usuário novo: bloco 4 pulado, com o aviso de quando os cartões aparecem', () => {
  const state = { ...tenNew, attempts: [] };
  expect(cardsBlock(planSession(state, 'completa'))).toMatchObject({
    skipped: true,
    reason: ['nenhum cartão vencido; cartões novos aparecem depois da primeira resposta'],
  });
});

test('Ofício Dominado com cartão nunca respondido ainda traz o bloco 4', () => {
  const state = makeState({
    skills: [makeSkill({ id: 'A', proofs: ALL_PROOFS })],
    memory: freshCards('A', 1),
    attempts: [makeAttempt('A-x', LAST_WEEK)],
  });
  const session = planSession(state, 'completa');
  expect(session.blocks.map((block) => block.skipped)).toEqual([true, true, true, false]);
  expect(cardsBlock(session).items).toMatchObject([
    { itemIds: ['A-k01'], reason: ['1 cartão novo de Ofício já estudado'] },
  ]);
  expect(session.reason).toEqual(['2 min em 1 bloco']);
});

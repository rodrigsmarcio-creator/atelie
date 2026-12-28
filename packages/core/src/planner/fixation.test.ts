import { describe, expect, test } from 'vitest';
import { DAY_MS } from '../calendar';
import {
  ALL_PROOFS,
  makeAttempt,
  makeItem,
  makeSkill,
  makeState,
  makeTrap,
  withAnswer,
} from '../testing/builders';
import { expectDeterministic } from '../testing/expect-deterministic';
import type { Attempt, Grade, StateSnapshot } from '../types';
import { xpOf } from '../xp/xp';
import { fixationOf, fixationStates } from './fixation';
import { newCardsTriedToday } from './new-cards';
import { planSession } from './session';

// Dia N de dezembro ao meio-dia de São Paulo (32 é 1º de janeiro).
const day = (n: number) =>
  new Date(Date.parse('2026-11-30T15:00:00.000Z') + n * DAY_MS).toISOString();

const wrong = (itemId: string, at: string) => makeAttempt(itemId, at, { correct: false });
const trapAnswer = (itemId: string, at: string, grade: Grade = 3, cardTry: 1 | 2 | 3 = 1) =>
  makeAttempt(itemId, at, { kind: 'cartao', correct: grade > 1, grade, cardTry });

/**
 * X errado no dia 10 e acertado no dia 11, com uma armadilha nova. O Ofício está Dominado, para
 * o bloco 2 não trazer X.
 */
function entered(overrides: Partial<StateSnapshot> = {}): StateSnapshot {
  const base = makeState({
    now: day(11),
    skills: [makeSkill({ proofs: ALL_PROOFS })],
    memory: [makeItem('X', { dimension: 'conceitual' })],
    traps: [makeTrap('T', 'X')],
  });
  const answered = [wrong('X', day(10)), makeAttempt('X', day(11))].reduce(
    (state: StateSnapshot, attempt: Attempt) => withAnswer(state, attempt),
    base,
  );
  return { ...answered, ...overrides };
}

const cardsOf = (state: StateSnapshot) =>
  planSession(state, 'completa').blocks[3]?.items.flatMap((item) => item.itemIds) ?? [];

describe('fixação (D-130)', () => {
  test('o acerto no reforço leva à fixação; o 1º teste vence no dia seguinte, no bloco 4', () => {
    const sameDay = entered();
    expect(fixationStates(sameDay)).toMatchObject([
      { itemId: 'X', phase: 'fixacao', hits: 0, testItemId: 'T', test: 'armadilha', daysLate: -1 },
    ]);
    expect(cardsOf(sameDay)).toEqual([]);

    const next = { ...sameDay, now: day(12) };
    expect(fixationStates(next)[0]?.daysLate).toBe(0);
    const session = planSession(next, 'completa');
    expect(session.blocks[3]?.items[0]).toMatchObject({
      itemIds: ['T'],
      reason: ['1 teste de fixação para hoje', '1 com armadilha'],
      breakdown: { fixacao: 1, diasDeAtraso: 0 },
    });
    // Fora do reforço e da revisão.
    expect(session.blocks[0]?.items).toEqual([]);
    expect(session.blocks[2]?.items).toEqual([]);
  });

  test('3 acertos seguidos, um por dia, fixam', () => {
    let state = entered();
    const days: number[] = [];
    for (let n = 12; n <= 31 && fixationStates(state).length > 0; n++) {
      state = { ...state, now: day(n) };
      const [entry] = fixationStates(state);
      if (entry?.testItemId && (entry.daysLate ?? -1) >= 0) {
        state = withAnswer(state, trapAnswer(entry.testItemId, day(n)));
        days.push(n);
      }
    }
    expect(days).toHaveLength(3);
    expect(fixationOf(state)).toEqual({ states: [], fixedToday: ['X'] });
    expect(planSession(state, 'completa').blocks[3]?.reason).toContain('1 exercício fixado hoje');
  });

  test('erro no teste volta ao reforço, com motivo', () => {
    const state = withAnswer(
      { ...entered(), now: day(12) },
      trapAnswer('T', day(12), 2, 2), // acerto na 2ª tentativa é erro do teste
    );
    expect(fixationStates(state)).toMatchObject([
      { itemId: 'X', phase: 'reforco', testError: true, lastErrorAt: day(12) },
    ]);
    // Com o cartão de X para depois, ele não entra na revisão do bloco 1: vem pelo reforço.
    const later = makeItem('X', { dimension: 'conceitual', dueAt: day(30) });
    const reinforcement = planSession({ ...state, now: day(13), memory: [later] }, 'completa')
      .blocks[2];
    expect(reinforcement?.items[0]).toMatchObject({
      itemIds: ['X'],
      reason: ['1 erro recente', '1 exercício errou o teste de fixação'],
    });
  });

  test('sem histórico, nada; e determinístico', () => {
    expect(fixationOf(makeState())).toEqual({ states: [], fixedToday: [] });
    expectDeterministic(fixationOf, { ...entered(), now: day(12) });
  });
});

// Os casos da ATL-209. Salvo dito, X é conceitual, errado no dia 10 e acertado no dia 11.

const stateOf = (overrides: Partial<StateSnapshot>, answers: Attempt[]): StateSnapshot =>
  answers.reduce(
    (state: StateSnapshot, attempt: Attempt) => withAnswer(state, attempt),
    makeState({
      now: answers.at(-1)?.at ?? day(11),
      skills: [makeSkill({ proofs: ALL_PROOFS })],
      ...overrides,
    }),
  );
const conceptual = (itemId: string, overrides: Parameters<typeof makeItem>[1] = {}) =>
  makeItem(itemId, { dimension: 'conceitual', ...overrides });
const enter = [wrong('X', day(10)), makeAttempt('X', day(11))];
const blocksOf = (state: StateSnapshot) => planSession(state, 'completa').blocks;
const idsOf = (state: StateSnapshot, block: number) =>
  blocksOf(state)[block]?.items.flatMap((item) => item.itemIds) ?? [];

/**
 * Segue os dias `from` a `to`: o aluno faz a sessão e responde cada teste de fixação do bloco 4
 * com `answerOf` (padrão: acerto de primeira com Bom). Devolve os dias com teste e o estado.
 */
function follow(
  start: StateSnapshot,
  from: number,
  to: number,
  answerOf: (itemId: string, at: string) => Attempt = (itemId, at) => trapAnswer(itemId, at),
) {
  let state = start;
  const tested: number[] = [];
  for (let n = from; n <= to; n++) {
    state = { ...state, now: day(n) };
    const tests = planSession(state, 'completa').blocks[3]?.items.filter(
      (item) => item.breakdown.fixacao !== undefined,
    );
    for (const itemId of tests?.flatMap((item) => item.itemIds) ?? []) {
      state = withAnswer(state, answerOf(itemId, day(n)));
      tested.push(n);
    }
  }
  return { state, tested };
}

describe('R1-c2 da simulação: errado no dia 0, acertado no dia 1, com armadilha nova', () => {
  // Dia 0 = 10/12. R1 ainda concorre ao bloco 2, mas já tem as provas a que o R1-c2 serve: com
  // uma delas por fazer, ele volta à lista do bloco 2 (D-144, em study-list.test.ts).
  const start = stateOf(
    {
      skills: [makeSkill({ id: 'R1', proofs: ['conceitual', 'autonomia'] })],
      memory: [conceptual('R1-c2', { skillId: 'R1' })],
      traps: [makeTrap('R1-t2', 'R1-c2', { skillId: 'R1' })],
    },
    [wrong('R1-c2', day(10)), makeAttempt('R1-c2', day(11))].map((a) => ({ ...a, skillId: 'R1' })),
  );

  test('fora dos blocos 1 a 3 do dia 2 em diante; testes nos dias 2, 3 e 10; fixa no dia 10', () => {
    let state = start;
    for (let n = 12; n <= 30; n++) {
      state = { ...state, now: day(n) };
      for (const block of [0, 1, 2])
        expect(idsOf(state, block), `dia ${n - 10}`).not.toContain('R1-c2');
      expect(blocksOf(state)[2]?.items.map((item) => item.skillId)).not.toContain('R1');
    }
    const { state: end, tested } = follow(start, 12, 30);
    expect(tested.map((n) => n - 10)).toEqual([2, 3, 10]);
    expect(fixationStates(end)).toEqual([]);
    expect(fixationOf({ ...end, now: day(20) }).fixedToday).toEqual(['R1-c2']);
    expect(planSession({ ...end, now: day(20) }, 'completa').blocks[3]?.reason).toContain(
      '1 exercício fixado hoje',
    );
  });
});

describe('datas dos testes pelo FSRS da armadilha (tabela 3.6 do plano)', () => {
  test.each([
    [2 as Grade, [2, 3, 4]],
    [3 as Grade, [2, 3, 10]],
    [4 as Grade, [2, 10, 76]],
  ])('armadilha nova com a nota %i: dias %j', (grade, days) => {
    const start = stateOf({ memory: [conceptual('X')], traps: [makeTrap('T', 'X')] }, enter);
    const { tested } = follow(start, 12, 90, (itemId, at) => trapAnswer(itemId, at, grade));
    expect(tested.map((n) => n - 10)).toEqual(days);
  });

  test('o próprio X (sem armadilha nem outro exercício): dias 2, 6 e 18', () => {
    const start = stateOf({ memory: [conceptual('X')] }, enter);
    const { tested } = follow(start, 12, 40, (itemId, at) => makeAttempt(itemId, at));
    expect(tested.map((n) => n - 10)).toEqual([2, 6, 18]);
  });
});

describe('teste contado', () => {
  const start = stateOf(
    { memory: [conceptual('X')], traps: [makeTrap('T', 'X'), makeTrap('U', 'X')] },
    enter,
  );
  const at = (n: number, hour: number) =>
    new Date(Date.parse(day(n)) + (hour - 12) * 3_600_000).toISOString();

  test('dois testes no mesmo dia contam um', () => {
    const state = [
      trapAnswer('T', at(12, 10)),
      trapAnswer('U', at(12, 11)),
      trapAnswer('T', at(12, 12)),
    ].reduce(withAnswer, start);
    expect(fixationStates({ ...state, now: at(12, 13) })[0]).toMatchObject({
      hits: 1,
      phase: 'fixacao',
    });
  });

  test('o erro depois do teste contado, no mesmo dia, não conta', () => {
    const state = [trapAnswer('T', at(12, 10)), trapAnswer('U', at(12, 11), 1, 3)].reduce(
      withAnswer,
      start,
    );
    expect(fixationStates({ ...state, now: at(12, 13) })[0]).toMatchObject({
      hits: 1,
      phase: 'fixacao',
    });
  });

  test('o teste no dia da entrada não conta', () => {
    const state = withAnswer(start, trapAnswer('T', at(11, 14)));
    expect(fixationStates(state)[0]).toMatchObject({ hits: 0, daysLate: -1 });
  });

  test('solução vista não conta nem gasta o dia: o outro item entra no mesmo dia', () => {
    const seen = withAnswer(
      { ...start, now: at(12, 10) },
      makeAttempt('T', at(12, 10), {
        kind: 'cartao',
        viewedSolution: true,
        grade: null,
        cardTry: null,
      }),
    );
    expect(fixationStates(seen)[0]).toMatchObject({ hits: 0, testItemId: 'U', daysLate: 0 });
    const hit = withAnswer(seen, trapAnswer('U', at(12, 11)));
    expect(fixationStates({ ...hit, now: at(12, 12) })[0]).toMatchObject({ hits: 1 });
  });

  test('item tentado hoje não é escolhido: sem outro, o teste fica para amanhã', () => {
    const single = stateOf({ memory: [conceptual('X')], traps: [makeTrap('T', 'X')] }, enter);
    const seen = withAnswer(
      { ...single, now: at(12, 10) },
      makeAttempt('T', at(12, 10), {
        kind: 'cartao',
        viewedSolution: true,
        grade: null,
        cardTry: null,
      }),
    );
    expect(fixationStates(seen)[0]).toMatchObject({ testItemId: null, test: null });
    expect(idsOf(seen, 3)).toEqual([]);
    expect(fixationStates({ ...seen, now: day(13) })[0]).toMatchObject({
      testItemId: 'T',
      daysLate: 1,
    });
  });

  test('meia-noite (D-126): aberto às 23h50 da entrada e enviado às 00h05 conta no dia da entrada', () => {
    const late = trapAnswer('T', '2026-12-12T03:05:00.000Z'); // 00h05 do dia 12
    const answered = withAnswer(start, { ...late, openedAt: '2026-12-12T02:50:00.000Z' });
    const [entry] = fixationStates({ ...answered, now: day(12) });
    // Não conta (é do dia da entrada) e o item foi tentado hoje: fica o outro.
    expect(entry).toMatchObject({ hits: 0, testItemId: 'U', daysLate: 0 });
  });

  test('meia-noite na entrada: acerto aberto às 23h50 e enviado às 00h05 vence só depois do envio', () => {
    // O acerto em X conta no dia 11, mas foi enviado no dia 12: o 1º teste vence no dia 13.
    const hit = makeAttempt('X', '2026-12-12T03:05:00.000Z'); // 00h05 do dia 12
    const entry = stateOf({ memory: [conceptual('X')], traps: [makeTrap('T', 'X')] }, [
      wrong('X', day(10)),
      { ...hit, openedAt: '2026-12-12T02:50:00.000Z' },
    ]);
    const early = { ...entry, now: '2026-12-12T03:20:00.000Z' }; // 00h20
    expect(fixationStates(early)[0]).toMatchObject({ testItemId: 'T', daysLate: -1 });
    expect(idsOf(early, 3)).toEqual([]);
    const answered = withAnswer(early, trapAnswer('T', '2026-12-12T03:21:00.000Z'));
    expect(fixationStates({ ...answered, now: day(12) })[0]).toMatchObject({ hits: 0 });
    expect(fixationStates({ ...entry, now: day(12) })[0]).toMatchObject({ daysLate: -1 });
    expect(fixationStates({ ...entry, now: day(13) })[0]).toMatchObject({ daysLate: 0 });
  });

  test('meia-noite entre testes: o teste aberto às 23h50 e enviado às 00h05 segura o dia do envio', () => {
    const late = trapAnswer('T', '2026-12-13T03:05:00.000Z'); // 00h05 do dia 13
    const tested = withAnswer(start, { ...late, openedAt: '2026-12-13T02:50:00.000Z' });
    expect(fixationStates({ ...tested, now: '2026-12-13T03:10:00.000Z' })[0]).toMatchObject({
      hits: 1,
    });
    // Às 00h21 do dia 13 o outro item não conta: é o dia do envio do último teste.
    const again = withAnswer(tested, trapAnswer('U', '2026-12-13T03:21:00.000Z'));
    const [entry] = fixationStates({ ...again, now: day(13) });
    expect(entry?.hits).toBe(1);
    expect(entry?.daysLate).toBeLessThan(0);
  });
});

describe('erro volta ao reforço; sem os 3 acertos continua', () => {
  const start = stateOf({ memory: [conceptual('X')], traps: [makeTrap('T', 'X')] }, enter);

  test('erro em X no meio da fixação volta ao reforço', () => {
    const state = withAnswer({ ...start, now: day(12) }, wrong('X', day(12)));
    expect(fixationStates(state)).toMatchObject([
      { phase: 'reforco', testError: false, lastErrorAt: day(12) },
    ]);
  });

  test('sem os 3 acertos, continua nos cartões depois de 14 dias, atrasado', () => {
    const state = { ...start, now: day(31) };
    expect(fixationStates(state)).toMatchObject([{ phase: 'fixacao', hits: 0, daysLate: 19 }]);
    expect(blocksOf(state)[3]?.items[0]).toMatchObject({
      itemIds: ['T'],
      reason: ['1 teste de fixação há até 19 dias', '1 com armadilha'],
    });
  });

  test('o reforço sai por tempo: erro nunca corrigido, 14 dias depois', () => {
    const never = stateOf({ memory: [conceptual('X')] }, [wrong('X', day(10))]);
    expect(fixationStates({ ...never, now: '2026-12-24T14:59:00.000Z' })).toMatchObject([
      { phase: 'reforco' },
    ]);
    expect(fixationStates({ ...never, now: day(24) })).toEqual([]);
  });

  test('XP da armadilha: 7, 5 e 3 pela tentativa, sem prova', () => {
    expect([1, 2, 3].map((n) => xpOf(trapAnswer('T', day(12), 2, n as 1 | 2 | 3)))).toEqual([
      7, 5, 3,
    ]);
    expect(xpOf(trapAnswer('T', day(12), 1, 3))).toBe(0);
  });
});

describe('qual item testa', () => {
  test('com o cartão antigo da armadilha, o 1º teste é antecipado para o dia seguinte', () => {
    const old = makeItem('T', { dueAt: day(40) }).card;
    const state = stateOf(
      { memory: [conceptual('X')], traps: [makeTrap('T', 'X', { card: old })] },
      enter,
    );
    expect(fixationStates({ ...state, now: day(12) })[0]).toMatchObject({
      testItemId: 'T',
      daysLate: 0,
    });
  });

  test('um item por ciclo; no ciclo seguinte, a armadilha nunca tentada', () => {
    const start = stateOf(
      { memory: [conceptual('X')], traps: [makeTrap('T', 'X'), makeTrap('U', 'X')] },
      enter,
    );
    const { state } = follow(start, 12, 13);
    expect(state.attempts.filter((a) => a.kind === 'cartao').map((a) => a.itemId)).toEqual([
      'T',
      'T',
    ]);
    const again = [trapAnswer('T', day(20), 1, 3), makeAttempt('X', day(21))].reduce(
      withAnswer,
      state,
    );
    expect(fixationStates({ ...again, now: day(22) })[0]).toMatchObject({
      hits: 0,
      testItemId: 'U',
    });
  });

  test('sem armadilha: o substituto que o FSRS pede antes; o nunca tentado não serve', () => {
    const memory = [
      conceptual('X'),
      conceptual('S1', { dueAt: day(30) }),
      conceptual('S2', { dueAt: day(20) }),
      conceptual('S3'), // nunca tentado
      makeItem('F', { dimension: 'fluencia' }), // outra dimensão
    ];
    const tried = ['S1', 'S2', 'F'].map((id) => makeAttempt(id, day(5)));
    const state = { ...stateOf({}, [...tried, ...enter]), memory, now: day(12) };
    expect(fixationStates(state)[0]).toMatchObject({ testItemId: 'S2', test: 'substituto' });
    expect(blocksOf(state)[3]?.items[0]?.reason).toContain(
      '1 com outro exercício do mesmo Ofício e dimensão, sem armadilha',
    );
    // O substituto sai do bloco 1 enquanto é teste; o outro vence normalmente.
    expect(idsOf({ ...state, now: day(31) }, 0)).toEqual(['S1']);
  });

  test('erro no substituto: o substituto e o X vão para o reforço', () => {
    const memory = [conceptual('X'), conceptual('S')];
    const state = stateOf({ memory }, [makeAttempt('S', day(5)), ...enter, wrong('S', day(12))]);
    const states = fixationStates(state);
    expect(states.find((entry) => entry.itemId === 'X')).toMatchObject({
      phase: 'reforco',
      testError: true,
      lastErrorAt: day(12),
    });
    expect(states.find((entry) => entry.itemId === 'S')).toMatchObject({
      phase: 'reforco',
      testError: false,
      lastErrorAt: day(12),
    });
    expect(states).toHaveLength(2);
  });

  test('sem armadilha nem substituto: o próprio exercício', () => {
    const state = stateOf({ memory: [conceptual('X')] }, enter);
    expect(fixationStates({ ...state, now: day(12) })[0]).toMatchObject({
      testItemId: 'X',
      test: 'proprio',
    });
  });

  test('item comum a dois X conta para o que entrou primeiro', () => {
    const memory = [conceptual('X1'), conceptual('X2'), conceptual('S')];
    const answers = [
      makeAttempt('S', day(5)),
      wrong('X1', day(9)),
      wrong('X2', day(9)),
      makeAttempt('X1', day(10)),
      makeAttempt('X2', day(11)),
      makeAttempt('S', day(13)),
    ];
    const state = stateOf({ memory }, answers);
    expect(fixationStates(state)).toMatchObject([
      { itemId: 'X1', hits: 1 },
      { itemId: 'X2', hits: 0, testItemId: 'X2', test: 'proprio' },
    ]);
  });

  test('empate na entrada: o menor itemId', () => {
    const memory = [conceptual('X1'), conceptual('X2'), conceptual('S')];
    const answers = [
      makeAttempt('S', day(5)),
      wrong('X2', day(9)),
      wrong('X1', day(9)),
      makeAttempt('X2', day(10)),
      makeAttempt('X1', day(10)),
      makeAttempt('S', day(12)),
    ];
    expect(fixationStates(stateOf({ memory }, answers))).toMatchObject([
      { itemId: 'X1', hits: 1 },
      { itemId: 'X2', hits: 0 },
    ]);
  });

  test('armadilha arquivada no meio do ciclo: os acertos ficam, a próxima vence pelo cartão dela', () => {
    const start = stateOf(
      { memory: [conceptual('X')], traps: [makeTrap('T', 'X'), makeTrap('U', 'X')] },
      enter,
    );
    const tested = withAnswer({ ...start, now: day(12) }, trapAnswer('T', day(12)));
    const archived = {
      ...tested,
      now: day(13),
      traps: tested.traps.map((trap) => (trap.itemId === 'T' ? { ...trap, archived: true } : trap)),
    };
    // U sem cartão: o dia seguinte ao último teste.
    expect(fixationStates(archived)[0]).toMatchObject({ hits: 1, testItemId: 'U', daysLate: 0 });
    const withCard = {
      ...archived,
      traps: archived.traps.map((trap) =>
        trap.itemId === 'U' ? { ...trap, card: makeItem('U', { dueAt: day(16) }).card } : trap,
      ),
    };
    expect(fixationStates(withCard)[0]).toMatchObject({ testItemId: 'U', daysLate: -3 });
  });

  test('X arquivado em fixação sai, e a armadilha dele não aparece', () => {
    const state = stateOf({ memory: [conceptual('X')], traps: [makeTrap('T', 'X')] }, enter);
    const archived = { ...state, now: day(12), memory: [] };
    expect(fixationStates(archived)).toEqual([]);
    expect(idsOf(archived, 3)).toEqual([]);
  });
});

describe('na sessão', () => {
  test('X que voltou pela armadilha, sem erro em skill.errors, vem antes dos vencidos (D-107)', () => {
    const skills = [makeSkill({ proofs: ALL_PROOFS }), makeSkill({ id: 'B', proofs: ALL_PROOFS })];
    const base = stateOf({ skills, memory: [conceptual('X')], traps: [makeTrap('T', 'X')] }, [
      ...enter,
      trapAnswer('T', day(12), 1, 3),
    ]);
    // X não vence; B tem 40 vencidos há 9 dias ("Precisa revisar"): o bloco 1 fica com 20
    // (7 do teto, 10 pelos 20 min que o bloco 4 não usa e 3 pelos 6 min que o bloco 2 não usa,
    // D-150) e o reforço com o resto.
    const overdue = Array.from({ length: 40 }, (_, n) =>
      makeItem(`b${n}`, { skillId: 'B', dueAt: day(4) }),
    );
    const state = {
      ...base,
      now: day(13),
      memory: [conceptual('X', { dueAt: day(30) }), ...overdue],
    };
    expect(state.skills[0]?.errors).toEqual([]);
    const [review, , reinforcement] = blocksOf(state);
    expect(review?.items.map((item) => [item.skillId, item.itemIds.length])).toEqual([['B', 20]]);
    expect(reinforcement?.items.map((item) => [item.skillId, item.itemIds.length])).toEqual([
      ['A', 1],
      ['B', 14],
    ]);
    expect(reinforcement?.items[0]).toMatchObject({
      itemIds: ['X'],
      breakdown: { errosRecentes: 1 },
      reason: ['1 erro recente', '1 exercício errou o teste de fixação'],
    });
  });

  test('X de Fluência que voltou pela armadilha respeita o teto do dia no reforço', () => {
    const fluency = [1, 2, 3, 4, 5, 6].map((n) => makeItem(`f${n}`, { dimension: 'fluencia' }));
    const done = fluency.map((item, i) => makeAttempt(item.itemId, `2026-12-13T1${i}:00:00.000Z`));
    const base = stateOf(
      {
        skills: [makeSkill({ proofs: ['conceitual', 'autonomia'] })],
        memory: [makeItem('X', { dimension: 'fluencia' }), ...fluency],
        traps: [makeTrap('T', 'X')],
      },
      [wrong('X', day(10)), makeAttempt('X', day(11)), trapAnswer('T', day(12), 1, 3), ...done],
    );
    // X não vence hoje: sem o reforço, ele não viria pelo bloco 1.
    const state = {
      ...base,
      now: '2026-12-13T17:00:00.000Z',
      memory: base.memory.map((item) =>
        item.itemId === 'X' ? makeItem('X', { dimension: 'fluencia', dueAt: day(30) }) : item,
      ),
    };
    expect(fixationStates(state)[0]).toMatchObject({ phase: 'reforco', testError: true });
    const reinforcement = blocksOf(state)[2];
    expect(reinforcement?.items.flatMap((item) => item.itemIds)).not.toContain('X');
    expect(reinforcement?.reason).toContain(
      'Ofício A: 1 exercício de Fluência para amanhã, pelo teto de 6 por dia',
    );
  });

  test('teto de Fluência (D-122): o teste com o próprio exercício de Fluência espera amanhã', () => {
    const fluency = [1, 2, 3, 4, 5, 6].map((n) => makeItem(`f${n}`, { dimension: 'fluencia' }));
    const memory = [makeItem('X', { dimension: 'fluencia' }), ...fluency];
    const done = fluency.map((item, i) => makeAttempt(item.itemId, `2026-12-12T1${i}:00:00.000Z`));
    const state = stateOf(
      { skills: [makeSkill({ proofs: ['conceitual', 'autonomia'] })], memory },
      [wrong('X', day(10)), makeAttempt('X', day(11)), ...done],
    );
    const now = { ...state, now: '2026-12-12T17:00:00.000Z' };
    expect(fixationStates(now)[0]).toMatchObject({ test: 'proprio', daysLate: 0 });
    const cards = planSession(now, 'completa').blocks[3];
    expect(cards?.items).toEqual([]);
    expect(cards?.reason).toContain(
      'Ofício A: 1 exercício de Fluência para amanhã, pelo teto de 6 por dia',
    );
  });

  test('teto de Fluência (D-122): o teste com um substituto de Fluência espera amanhã', () => {
    const fluency = [1, 2, 3, 4, 5, 6].map((n) => makeItem(`f${n}`, { dimension: 'fluencia' }));
    const memory = [
      makeItem('X', { dimension: 'fluencia' }),
      makeItem('S', { dimension: 'fluencia' }),
      ...fluency,
    ];
    const done = fluency.map((item, i) => makeAttempt(item.itemId, `2026-12-12T1${i}:00:00.000Z`));
    const state = stateOf(
      { skills: [makeSkill({ proofs: ['conceitual', 'autonomia'] })], memory },
      [makeAttempt('S', day(5)), wrong('X', day(10)), makeAttempt('X', day(11)), ...done],
    );
    const now = { ...state, now: '2026-12-12T17:00:00.000Z' };
    expect(fixationStates(now)[0]).toMatchObject({
      testItemId: 'S',
      test: 'substituto',
      daysLate: 0,
    });
    const cards = planSession(now, 'completa').blocks[3];
    expect(cards?.items).toEqual([]);
    expect(cards?.reason).toContain(
      'Ofício A: 1 exercício de Fluência para amanhã, pelo teto de 6 por dia',
    );
  });

  test('a armadilha não gasta o limite de cartões novos', () => {
    const cards = [1, 2, 3, 4, 5].map((n) => makeItem(`k${n}`, { kind: 'cartao' }));
    const state = stateOf({ memory: [conceptual('X'), ...cards], traps: [makeTrap('T', 'X')] }, [
      ...enter,
      trapAnswer('T', day(12)),
    ]);
    expect(newCardsTriedToday(state).size).toBe(0);
    const fresh = blocksOf(state)[3]?.items.reduce(
      (sum, item) => sum + (item.breakdown.cartoesNovos ?? 0),
      0,
    );
    expect(fresh).toBe(5);
  });

  test('o corte do bloco 4 tira os vencidos e deixa a fixação', () => {
    const due = Array.from({ length: 10 }, (_, n) =>
      makeItem(`k${n}`, { kind: 'cartao', dueAt: day(5) }),
    );
    const state = {
      ...stateOf({ memory: [conceptual('X'), ...due], traps: [makeTrap('T', 'X')] }, enter),
      now: day(12),
    };
    const cards = planSession(state, 'curta').blocks[3];
    expect(cards?.items[0]).toMatchObject({ itemIds: ['T'] });
    expect(cards?.reason).toEqual([
      '6 cartões em 1 Ofício',
      '5 cartões de fora, pelo tempo do bloco',
    ]);
  });

  test('plano personalizado: só as matérias escolhidas trazem o teste', () => {
    const state = {
      ...stateOf(
        {
          subjects: [
            { id: 'materia', weight: 50, archived: false },
            { id: 'outra', weight: 50, archived: false },
          ],
          skills: [
            makeSkill({ proofs: ALL_PROOFS }),
            makeSkill({ id: 'B', subjectId: 'outra', proofs: ALL_PROOFS }),
          ],
          memory: [conceptual('X'), makeItem('k', { skillId: 'B', kind: 'cartao', dueAt: day(5) })],
          traps: [makeTrap('T', 'X')],
        },
        enter,
      ),
      now: day(12),
    };
    const only = (subjectId: string) =>
      planSession(state, {
        minutes: 20,
        subjects: [{ subjectId }],
        methods: { cartoes: 20 },
      }).blocks[3]?.items.flatMap((item) => item.itemIds);
    expect(only('materia')).toEqual(['T']);
    expect(only('outra')).toEqual(['k']);
  });

  test('aviso de cartões (D-129) conta o teste de fixação cortado como teste', () => {
    const state = {
      ...stateOf({ memory: [conceptual('X')], traps: [makeTrap('T', 'X')] }, enter),
      now: day(12),
    };
    const session = planSession(state, { minutes: 1, methods: { cartoes: 1 } });
    expect(session.notices).toContainEqual({
      subjectId: null,
      text: '1 teste de fixação ficou de fora: com 2 min de cartões ele entra',
    });
  });

  test('aviso de cartões com cartões e testes de fixação de fora: conta cada um', () => {
    const due = [1, 2].map((n) => makeItem(`k${n}`, { kind: 'cartao', dueAt: day(5) }));
    const state = {
      ...stateOf({ memory: [conceptual('X'), ...due], traps: [makeTrap('T', 'X')] }, enter),
      now: day(12),
    };
    const session = planSession(state, { minutes: 1, methods: { cartoes: 1 } });
    expect(session.notices).toContainEqual({
      subjectId: null,
      text: '2 cartões e 1 teste de fixação ficaram de fora: com 5 min de cartões eles entram',
    });
  });

  test('determinístico, com armadilhas, substitutos e erro no teste', () => {
    const memory = [conceptual('X'), conceptual('Y'), conceptual('S')];
    const answers = [
      makeAttempt('S', day(5)),
      wrong('Y', day(9)),
      ...enter,
      makeAttempt('Y', day(11)),
      trapAnswer('T', day(12), 1, 2),
    ];
    const state = { ...stateOf({ memory, traps: [makeTrap('T', 'X')] }, answers), now: day(13) };
    expectDeterministic((s) => planSession(s, 'completa'), state);
    expectDeterministic(fixationOf, state);
  });
});

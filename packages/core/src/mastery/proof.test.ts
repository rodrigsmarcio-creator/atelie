import { describe, expect, test } from 'vitest';
import { makeSkill } from '../testing/builders';
import { expectDeterministic } from '../testing/expect-deterministic';
import type {
  ItemCategory,
  ItemEvidence,
  ReviewHistory,
  ReviewHistoryEntry,
  RubricScores,
  SkillState,
} from '../types';
import { evaluateProofs } from './proof';

const NOW = '2026-12-20T15:00:00.000Z';
const TIMEZONE = 'America/Sao_Paulo';
const DAY_1 = '2026-12-10T15:00:00.000Z';
const DAY_2 = '2026-12-11T15:00:00.000Z';
const DAY_3 = '2026-12-12T15:00:00.000Z';

type Attempt = Partial<ReviewHistoryEntry>;

// O ID da tentativa é a posição dela (t1, t2...), e cada uma usa um item próprio.
// O padrão é um acerto rápido e sem raciocínio, que não dá nenhuma prova.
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

/** As provas no formato "autonomia:t1". */
function earned(entries: ReviewHistory, skill: SkillState = makeSkill(), now = NOW): string[] {
  return evaluateProofs(skill, entries, now, TIMEZONE).map((p) => `${p.kind}:${p.reviewLogId}`);
}

const times = (n: number, attempt: Attempt): Attempt[] => Array.from({ length: n }, () => attempt);

describe('Autonomia', () => {
  test.each<[string, Attempt, string[]]>([
    ['2.999 ms sem raciocínio', { answerMs: 2999 }, []],
    ['3.000 ms', { answerMs: 3000 }, ['autonomia:t1']],
    ['rápida, com 14 caracteres', { reasoningChars: 14 }, []],
    ['rápida, com 15 caracteres', { reasoningChars: 15 }, ['autonomia:t1']],
    ['erro', { answerMs: 9000, correct: false }, []],
    ['solução vista', { answerMs: 9000, viewedSolution: true }, []],
    ['cartão', { answerMs: 9000, kind: 'cartao' }, []],
  ])('%s', (_name, attempt, expected) => {
    expect(earned(history(attempt))).toEqual(expected);
  });

  test('se mais de uma serve, vale a primeira', () => {
    const slow = { answerMs: 9000 };
    expect(earned(history({ correct: false }, slow, slow))).toEqual(['autonomia:t2']);
  });
});

describe('Compreensão conceitual', () => {
  const concept = (evidence: ItemEvidence, at = DAY_1, extra: Attempt = {}): Attempt => ({
    dimension: 'conceitual',
    evidence,
    at,
    ...extra,
  });
  const complete = [
    concept('reconhecimento'),
    concept('interpretacao'),
    concept('discriminacao', DAY_2),
  ];

  test('3 evidências, com a discriminação, em 2 dias', () => {
    expect(earned(history(...complete))).toEqual(['conceitual:t3']);
  });

  test('o dia de um erro não conta como dia de acerto', () => {
    const attempts = history(
      concept('reconhecimento', DAY_1, { correct: false }),
      concept('reconhecimento', DAY_2),
      concept('interpretacao', DAY_2),
      concept('discriminacao', DAY_2),
    );
    expect(earned(attempts)).toEqual([]);
  });

  test('acerto em exercício geral não dá o segundo dia', () => {
    const attempts = history(
      concept('reconhecimento'),
      concept('interpretacao'),
      concept('discriminacao'),
      { at: DAY_2 },
    );
    expect(earned(attempts)).toEqual([]);
  });

  test('o dia é o do fuso recebido', () => {
    // 23h do dia 10 em São Paulo; já é dia 11 em UTC.
    const attempts = history(
      concept('reconhecimento'),
      concept('interpretacao'),
      concept('discriminacao', '2026-12-11T02:00:00.000Z'),
    );
    expect(earned(attempts)).toEqual([]);
    expect(evaluateProofs(makeSkill(), attempts, NOW, 'UTC').map((p) => p.reviewLogId)).toEqual([
      't3',
    ]);
  });

  test.each<[string, Attempt[]]>([
    ['2 evidências', [concept('reconhecimento'), concept('discriminacao', DAY_2)]],
    [
      'sem a discriminação',
      [
        concept('reconhecimento'),
        concept('interpretacao'),
        concept('representacao', DAY_2),
        concept('reconhecimento', DAY_2),
      ],
    ],
    [
      'tudo no mesmo dia',
      [concept('reconhecimento'), concept('interpretacao'), concept('discriminacao')],
    ],
    [
      'uma delas com solução vista',
      [...complete.slice(0, 2), concept('discriminacao', DAY_2, { viewedSolution: true })],
    ],
    [
      'o último registro de uma evidência é erro',
      [
        concept('reconhecimento'),
        concept('interpretacao'),
        concept('interpretacao', DAY_1, { correct: false }),
        concept('discriminacao', DAY_2),
      ],
    ],
    [
      'o segundo dia só tem acerto de evidência que depois errou',
      [
        concept('reconhecimento'),
        concept('interpretacao'),
        concept('representacao', DAY_2),
        concept('representacao', DAY_2, { correct: false }),
        concept('discriminacao'),
      ],
    ],
  ])('não vale: %s', (_name, attempts) => {
    expect(earned(history(...attempts))).toEqual([]);
  });

  test('acertar de novo a evidência errada completa a prova', () => {
    const attempts = [
      concept('reconhecimento'),
      concept('interpretacao', DAY_1, { correct: false }),
      concept('discriminacao', DAY_2),
      concept('interpretacao', DAY_2),
    ];
    expect(earned(history(...attempts))).toEqual(['conceitual:t4']);
  });

  test('os dias são os de São Paulo, não os do UTC', () => {
    const at = (last: string) => history(...complete.slice(0, 2), { ...complete[2], at: last });
    // 23h59 do dia 10 em São Paulo já é dia 11 em UTC.
    expect(earned(at('2026-12-11T02:59:00.000Z'))).toEqual([]);
    expect(earned(at('2026-12-11T03:00:00.000Z'))).toEqual(['conceitual:t3']);
  });
});

describe('Fluência procedimental', () => {
  const hit: Attempt = { dimension: 'fluencia' };
  const on = (at: string, n: number, extra: Attempt = {}) => times(n, { ...hit, at, ...extra });
  const wrong = { correct: false };

  test('exercício geral não entra na Fluência', () => {
    const attempts = history(...on(DAY_1, 5), ...on(DAY_2, 4, { dimension: null }));
    expect(earned(attempts)).toEqual([]);
  });

  test('o mínimo por dia é contado só dentro dos 10 últimos', () => {
    const attempts = history(...on(DAY_1, 2, wrong), ...on(DAY_1, 2), ...on(DAY_2, 8));
    expect(earned(attempts)).toEqual([]);
  });

  test.each<[string, Attempt[], string[]]>([
    ['9 de 9, com 5 e 4 por dia', [...on(DAY_1, 5), ...on(DAY_2, 4)], ['fluencia:t9']],
    [
      '9 de 10, com um erro no começo',
      [...on(DAY_1, 1, wrong), ...on(DAY_1, 5), ...on(DAY_2, 4)],
      ['fluencia:t10'],
    ],
    ['8 acertos', [...on(DAY_1, 5), ...on(DAY_2, 3), ...on(DAY_2, 1, wrong)], []],
    ['um dia com 3 exercícios', [...on(DAY_1, 7), ...on(DAY_2, 3)], []],
    ['um dia só', on(DAY_1, 10), []],
    // O 10º, mesmo errado, fecha 9 de 10 e 4 exercícios no segundo dia.
    [
      'completada por um erro',
      [...on(DAY_1, 6), ...on(DAY_2, 3), ...on(DAY_2, 1, wrong)],
      ['fluencia:t10'],
    ],
    [
      'um terceiro dia com menos de 4 não atrapalha',
      [...on(DAY_1, 4), ...on(DAY_2, 1), ...on(DAY_3, 4)],
      ['fluencia:t9'],
    ],
    // Os 5 acertos do primeiro dia já saíram quase todos da janela de 10.
    [
      'acerto antigo fora da janela',
      [...on(DAY_1, 5), ...on(DAY_2, 2, wrong), ...on(DAY_2, 8)],
      [],
    ],
    [
      'solução vista não conta como acerto',
      [...on(DAY_1, 5), ...on(DAY_2, 4, { viewedSolution: true })],
      [],
    ],
    [
      'solução vista não ocupa lugar na janela',
      [...on(DAY_1, 5), ...on(DAY_1, 5, { viewedSolution: true, ...wrong }), ...on(DAY_2, 4)],
      ['fluencia:t14'],
    ],
  ])('%s', (_name, attempts, expected) => {
    expect(earned(history(...attempts))).toEqual(expected);
  });

  // Os 9 acertos em 5 e 4 por dia, num conjunto de itens que se repete (D-121).
  const cycling = (distinct: number) =>
    [...on(DAY_1, 5), ...on(DAY_2, 4)].map((attempt, i) => ({
      ...attempt,
      itemId: `f${(i % distinct) + 1}`,
    }));

  test.each([
    [5, []],
    [6, ['fluencia:t9']],
  ])('itens diferentes na janela: %i', (distinct, expected) => {
    expect(earned(history(...cycling(distinct)))).toEqual(expected);
  });

  // Tentativas nos itens escolhidos, em vez de um item próprio para cada uma (D-121).
  const answers = (at: string, items: number[], extra: Attempt = {}) =>
    items.map((n) => ({ ...hit, at, itemId: `f${n}`, ...extra }));
  // f6 só no começo; os dois erros seguram a prova até ele sair da janela.
  const early = [
    ...answers(DAY_1, [6]),
    ...answers(DAY_1, [1, 1], wrong),
    ...answers(DAY_1, [2, 3, 4, 5]),
  ];

  test.each<[string, Attempt[], string[]]>([
    [
      '10 respostas ao mesmo item, 5 e 5 por dia',
      [...answers(DAY_1, [1, 1, 1, 1, 1]), ...answers(DAY_2, [1, 1, 1, 1, 1])],
      [],
    ],
    [
      '5 itens diferentes em 10 respostas',
      [...answers(DAY_1, [1, 2, 3, 4, 5]), ...answers(DAY_2, [1, 2, 3, 4, 5])],
      [],
    ],
    [
      '6 itens diferentes, com repetidos',
      [...answers(DAY_1, [1, 2, 3, 4, 5]), ...answers(DAY_2, [6, 1, 2, 3])],
      ['fluencia:t9'],
    ],
    // Com 9 acertos e 5 diferentes, o 10º, errado num item novo, fecha os 6.
    [
      'o 6º diferente, errado, completa',
      [
        ...answers(DAY_1, [1, 2, 3, 4, 5]),
        ...answers(DAY_2, [1, 2, 3, 4]),
        ...answers(DAY_2, [6], wrong),
      ],
      ['fluencia:t10'],
    ],
    [
      'repetir empurra para fora da janela o diferente antigo',
      [...early, ...answers(DAY_2, [1, 1, 1, 1, 1, 1])],
      [],
    ],
    [
      'o mesmo começo, com um diferente no lugar da repetição',
      [...early, ...answers(DAY_2, [1, 1, 1, 1, 6])],
      ['fluencia:t12'],
    ],
  ])('variedade: %s', (_name, attempts, expected) => {
    expect(earned(history(...attempts))).toEqual(expected);
  });

  test.each<[string, number | null, number, boolean]>([
    ['exatamente 2 vezes o tempo esperado', 1, 2000, true],
    ['1 ms acima', 1, 2001, false],
    ['sem tempo esperado não há relógio', null, 2999, true],
  ])('tempo: %s', (_name, expectedSeconds, answerMs, expected) => {
    const pace = { expectedSeconds, answerMs };
    const attempts = [...on(DAY_1, 5, pace), ...on(DAY_2, 4, pace)];
    expect(earned(history(...attempts))).toEqual(expected ? ['fluencia:t9'] : []);
  });
});

describe('Resolução de problemas', () => {
  const problem = (category: ItemCategory, extra: Attempt = {}): Attempt => ({
    dimension: 'problemas',
    category,
    roundId: 'r1',
    ...extra,
  });
  // Rodada 2/2/1, com a transferência na 5ª posição; `changes` altera posições (a partir de 0).
  const round = (changes: Record<number, Attempt> = {}, roundId = 'r1'): Attempt[] =>
    (['rotineira', 'rotineira', 'nao_rotineira', 'nao_rotineira', 'transferencia'] as const).map(
      (category, i) => problem(category, { roundId, ...changes[i] }),
    );
  const wrong = { correct: false };

  test('categoria sobrando na rodada não dá a prova', () => {
    const attempts = history(...round(), problem('rotineira'));
    const extraFirst = history(problem('rotineira'), ...round());
    expect(earned(attempts)).toEqual(['problemas:t5']);
    expect(earned(extraFirst)).toEqual([]);
  });

  test.each<[string, Attempt[], string[]]>([
    ['5 de 5', round(), ['problemas:t5']],
    ['4 de 5', round({ 0: wrong }), ['problemas:t5']],
    ['3 de 5', round({ 0: wrong, 1: wrong }), []],
    ['transferência errada', round({ 4: wrong }), []],
    ['só 4 respostas, todas certas', round().slice(1), []],
    ['sem rodada', round().map((a) => ({ ...a, roundId: null })), []],
    ['composição errada', round({ 0: { category: 'nao_rotineira' } }), []],
    [
      'fechada por um erro',
      [...round().slice(0, 3), problem('transferencia'), problem('nao_rotineira', wrong)],
      ['problemas:t5'],
    ],
    ['solução vista no 1º, com 4 certos', round({ 0: { viewedSolution: true } }), []],
    [
      'solução vista no 5º, com 4 certos',
      [...round().slice(1), problem('rotineira', { viewedSolution: true })],
      [],
    ],
    [
      'duas rodadas intercaladas: vale só a que passou',
      round({ 4: wrong }).flatMap((a, i) => [a, { ...round({}, 'r2')[i] }]),
      ['problemas:t10'],
    ],
    [
      'solução vista e item reposto na mesma rodada',
      [problem('rotineira', { viewedSolution: true }), ...round()],
      [],
    ],
    [
      'repetir o item errado não conserta a rodada',
      [...round({ 0: { ...wrong, itemId: 'x' }, 1: wrong }), problem('rotineira', { itemId: 'x' })],
      [],
    ],
    [
      'item já tentado fora da rodada',
      [{ itemId: 'x', correct: false }, ...round({ 0: { itemId: 'x' } })],
      [],
    ],
    [
      'item já visto só com a solução',
      [{ itemId: 'x', viewedSolution: true }, ...round({ 0: { itemId: 'x' } })],
      [],
    ],
    [
      'duas rodadas incompletas não se somam',
      [...round().slice(0, 3), ...round({}, 'r2').slice(3)],
      [],
    ],
    [
      'reprovou na primeira e passou na segunda',
      [...round({ 4: wrong }), ...round({}, 'r2')],
      ['problemas:t10'],
    ],
  ])('%s', (_name, attempts, expected) => {
    expect(earned(history(...attempts))).toEqual(expected);
  });
});

describe('Explicação', () => {
  const approved: RubricScores = {
    correcao: 2,
    justificativa: 2,
    coerencia: 2,
    aplicacao: 2,
    limitacoes: 0,
  };
  const explain = (rubric: RubricScores | null, extra: Attempt = {}): Attempt => ({
    kind: 'aberta',
    dimension: 'explicacao',
    correct: false, // quem decide é a nota da Jane
    rubric,
    ...extra,
  });

  test.each<[string, Attempt[], string[]]>([
    ['soma 8 com os mínimos', [explain(approved)], ['explicacao:t1']],
    ['aguardando avaliação', [explain(null)], []],
    ['soma 7', [explain({ ...approved, aplicacao: 1 })], []],
    ['Correção 1', [explain({ ...approved, correcao: 1, limitacoes: 2 })], []],
    ['Justificativa 1', [explain({ ...approved, justificativa: 1, limitacoes: 2 })], []],
    ['Coerência 0', [explain({ ...approved, coerencia: 0, limitacoes: 2 })], []],
    ['Aplicação 0', [explain({ ...approved, aplicacao: 0, limitacoes: 2 })], []],
    ['solução vista', [explain(approved, { viewedSolution: true })], []],
    ['duas aprovadas: vale a primeira', [explain(approved), explain(approved)], ['explicacao:t1']],
    ['a primeira aprovada é a segunda', [explain(null), explain(approved)], ['explicacao:t2']],
  ])('%s', (_name, attempts, expected) => {
    expect(earned(history(...attempts))).toEqual(expected);
  });
});

describe('regras gerais', () => {
  const slow: Attempt = { answerMs: 9000 };

  test('Ofício sem histórico não tem prova', () => {
    expect(earned([])).toEqual([]);
  });

  test('uma tentativa pode completar duas provas', () => {
    const attempts: Attempt[] = [
      { dimension: 'conceitual', evidence: 'reconhecimento' },
      { dimension: 'conceitual', evidence: 'interpretacao' },
      { dimension: 'conceitual', evidence: 'discriminacao', at: DAY_2, ...slow },
    ];
    expect(earned(history(...attempts))).toEqual(['conceitual:t3', 'autonomia:t3']);
  });

  test('prova já conquistada e dimensão que não se aplica são puladas', () => {
    const attempts = history(
      ...times(5, { dimension: 'fluencia', ...slow }),
      ...times(4, { dimension: 'fluencia', at: DAY_2, ...slow }),
    );
    expect(earned(attempts)).toEqual(['fluencia:t9', 'autonomia:t1']);
    expect(earned(attempts, makeSkill({ proofs: ['autonomia'] }))).toEqual(['fluencia:t9']);
    expect(earned(attempts, makeSkill({ notApplicable: ['fluencia'] }))).toEqual(['autonomia:t1']);
  });

  test('erro depois da prova não a desfaz', () => {
    const attempts = history(
      ...times(5, { dimension: 'fluencia' }),
      ...times(4, { dimension: 'fluencia', at: DAY_2 }),
      ...times(5, { dimension: 'fluencia', at: DAY_3, correct: false }),
    );
    expect(earned(attempts)).toEqual(['fluencia:t9']);
  });

  test('tentativa posterior a `now` ainda não conta; a do mesmo instante conta', () => {
    const attempts = history({ ...slow, at: DAY_2 });
    expect(earned(attempts, makeSkill(), DAY_1)).toEqual([]);
    expect(earned(attempts, makeSkill(), DAY_2)).toEqual(['autonomia:t1']);
  });

  test('com a mesma data, vale a ordem recebida', () => {
    const attempts = history({ ...slow, reviewLogId: 'b' }, { ...slow, reviewLogId: 'a' });
    expect(earned(attempts)).toEqual(['autonomia:b']);
  });

  test('mesma entrada, mesma saída', () => {
    const attempts = history(slow, { dimension: 'conceitual', evidence: 'reconhecimento' });
    expectDeterministic((h) => evaluateProofs(makeSkill(), h, NOW, TIMEZONE), attempts);
  });
});

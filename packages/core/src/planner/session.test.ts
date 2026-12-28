import { describe, expect, test } from 'vitest';
import fixture from '../../test/fixtures/seed.json';
import * as params from '../params';
import {
  ALL_PROOFS,
  makeAttempt,
  makeItem,
  makeSkill,
  makeState,
  NOW,
  seededRng,
} from '../testing/builders';
import type { BlockKind, DaySession, SessionBlock, StateSnapshot } from '../types';
import { planSession } from './session';

const seed = fixture as StateSnapshot;
const YESTERDAY = '2026-12-14T15:00:00.000Z';
const tried = [makeAttempt('x', '2026-12-01T15:00:00.000Z')]; // já não é usuário novo

function blockOf(session: DaySession, kind: BlockKind): SessionBlock {
  const block = session.blocks.find((candidate) => candidate.kind === kind);
  if (block === undefined) throw new Error(`sem o bloco ${kind}`);
  return block;
}
const itemIdsOf = (block: SessionBlock) => block.items.flatMap((item) => item.itemIds);

// "Regra da cadeia 25: ..." para ler a sessão do seed como uma tabela.
const nameOf = new Map(seed.skills.map((skill) => [skill.id, skill.name]));
const table = (session: DaySession) =>
  session.blocks.map((block) => [
    block.kind,
    block.minutes,
    block.items.map((item) => [
      nameOf.get(item.skillId),
      item.minutes,
      item.itemIds.map((id) => id.slice(-3)),
    ]),
  ]);

describe('com o seed', () => {
  const practice = {
    review: ['revisao_previa', 6, [['Endereço IPv4 e máscara', 6, ['I01', 'I02', 'I03']]]],
    // O I02 de Máximos e mínimos, errado em 11/12 e acertado em 14/12, saiu do reforço para a
    // fixação (D-130): o reforço fica vazio e o teste vem no bloco 4.
    reinforcement: ['reforco', 0, []],
  };
  // Só falta a Explicação, sem item: a lista é a prática, o conceitual primeiro (D-122).
  const list = ['I01', 'I02', 'I03', 'I04', 'I06', 'I07', 'I05'];
  // Redes entra pela fatia dela (D-123); os vencidos I01-I03 ficam no bloco 1.
  const ipv4 = ['I04', 'I05', 'I06', 'I07'];
  // Primeiro o 1º teste de fixação do I02 (dia seguinte ao acerto), no I01, o outro exercício
  // tentado da mesma dimensão (sem armadilha no seed); depois os 2 vencidos e os 5 cartões
  // novos: bloco 2, depois pela primeira tentativa.
  const cards = (minutes: number, last: (string | number | string[])[][]) => [
    'cartoes',
    minutes,
    [
      ['Máximos e mínimos', 2, ['I01']],
      ['Endereço IPv4 e máscara', 3, ['I08', 'I09']],
      ['Regra do produto e do quociente', 1, ['I10']],
      ['Endereço IPv4 e máscara', 2, ['I10']],
      ['Regra da cadeia', 1, ['I10']],
      ...last,
    ],
  ];

  test('Completa', () => {
    const session = planSession(seed, 'completa');
    expect(table(session)).toEqual([
      practice.review,
      [
        'materia_nova',
        50,
        // Cálculo usa 25 dos 30 da fatia e os 5 que sobram vão para Redes, de 20 a 25.
        [
          ['Regra do produto e do quociente', 25, list],
          ['Endereço IPv4 e máscara', 25, ipv4],
        ],
      ],
      practice.reinforcement,
      cards(12, [['Máximos e mínimos', 3, ['I09', 'I10']]]),
    ]);
    expect(session).toMatchObject({
      generatedAt: seed.now,
      mode: 'completa',
      reason: ['68 min em 3 blocos'],
    });
    expect(blockOf(session, 'revisao_previa')).toMatchObject({
      reason: ['3 exercícios em 1 Ofício'],
      items: [
        {
          reason: ['3 exercícios vencidos há até 17 dias'],
          breakdown: { preRequisito: 0, diasDeAtraso: 17, vencidos: 3 },
        },
      ],
    });
  });

  test('Curta', () => {
    expect(table(planSession(seed, 'curta'))).toEqual([
      practice.review,
      [
        'materia_nova',
        25,
        [
          ['Regra do produto e do quociente', 15, list],
          ['Endereço IPv4 e máscara', 10, ipv4],
        ],
      ],
      practice.reinforcement,
      cards(9, []), // 6 cabem nos 10 min: o corte tira os 2 novos de Máximos e mínimos
    ]);
  });
});

describe('bloco 2', () => {
  const minutesOf = (state: StateSnapshot, mode: 'completa' | 'curta') =>
    blockOf(planSession(state, mode), 'materia_nova').items.map((i) => [i.skillId, i.minutes]);

  test('estudo parcial só para o primeiro que não cabe', () => {
    const skills = [
      makeSkill({ id: 'A', estimatedMinutes: 40 }),
      makeSkill({ id: 'B', estimatedMinutes: 10 }),
    ];
    const state = makeState({ skills, attempts: tried });
    expect(minutesOf(state, 'curta')).toEqual([['A', 25]]);
    expect(blockOf(planSession(state, 'curta'), 'materia_nova').items[0]?.reason).toContain(
      'estudo parcial: 25 de 40 min',
    );
    expect(minutesOf(state, 'completa')).toEqual([
      ['A', 40],
      ['B', 10],
    ]);
  });

  test('sobrando tempo, entra o próximo que caiba, e não o próximo da ordem', () => {
    const skills = [30, 25, 20].map((estimatedMinutes, i) =>
      makeSkill({ id: `S${i}`, estimatedMinutes }),
    );
    expect(minutesOf(makeState({ skills, attempts: tried }), 'completa')).toEqual([
      ['S0', 30],
      ['S2', 20],
    ]);
  });

  describe('usuário novo: um Ofício de cada matéria, sem passar do teto', () => {
    const subjects = [
      { id: 'materia', weight: 60, archived: false },
      { id: 'leve', weight: 40, archived: false },
    ];
    const newcomer = (first: number, second: number, extra = 40) =>
      makeState({
        subjects,
        skills: [
          makeSkill({ id: 'A1', estimatedMinutes: first }),
          makeSkill({ id: 'A2', estimatedMinutes: extra }),
          makeSkill({ id: 'B1', subjectId: 'leve', estimatedMinutes: second }),
        ],
      });

    test('cabem: entram inteiros, e depois os demais', () => {
      expect(minutesOf(newcomer(20, 15, 15), 'completa')).toEqual([
        ['A1', 20],
        ['B1', 15],
        ['A2', 15],
      ]);
    });

    test('não cabem: tempo repartido, e quem precisa de menos cede a sobra', () => {
      expect(minutesOf(newcomer(40, 15), 'completa')).toEqual([
        ['A1', 35],
        ['B1', 15],
      ]);
      // Pelo peso 60/40 (D-123), e não por igual.
      expect(minutesOf(newcomer(30, 30), 'curta')).toEqual([
        ['A1', 15],
        ['B1', 10],
      ]);
      expect(minutesOf(newcomer(30, 30), 'completa')).toEqual([
        ['A1', 30],
        ['B1', 20],
      ]);
    });

    test('mais matérias que vagas: as da vez no rodízio, com a fatia mínima ou mais', () => {
      const many = Array.from({ length: 30 }, (_, i) => `m${String(i).padStart(2, '0')}`);
      const state = makeState({
        subjects: many.map((id) => ({ id, weight: 1, archived: false })),
        skills: many.map((id) => makeSkill({ id, subjectId: id })),
      });
      expect(minutesOf(state, 'curta')).toEqual([
        ['m00', 13],
        ['m01', 12],
      ]);
      const reason = blockOf(planSession(state, 'curta'), 'materia_nova').reason;
      expect(reason).toHaveLength(1 + 28);
      expect(reason[1]).toBe(
        'matéria de "Ofício m02": fica de fora hoje, no rodízio: pelo peso seriam 1 min, abaixo de 10; volta no próximo dia de estudo',
      );
    });
  });
});

describe('revisão, reforço e cartões', () => {
  const due = (n: number, overrides: Parameters<typeof makeItem>[1] = {}) =>
    Array.from({ length: n }, (_, i) =>
      makeItem(`i${String(i).padStart(2, '0')}`, { dueAt: YESTERDAY, ...overrides }),
    );

  test('o pré-requisito do bloco 2 é revisado antes do mais atrasado', () => {
    const state = makeState({
      skills: [
        makeSkill({ id: 'V', proofs: ALL_PROOFS }),
        makeSkill({ id: 'P', proofs: ALL_PROOFS }),
        makeSkill({ id: 'N', prereqIds: ['P'], estimatedMinutes: 40 }),
        makeSkill({ id: 'O', prereqIds: ['V'], estimatedMinutes: 40 }),
      ],
      memory: [
        makeItem('v', { skillId: 'V', dueAt: '2026-12-06T15:00:00.000Z' }),
        makeItem('p', { skillId: 'P', dueAt: YESTERDAY }),
      ],
      attempts: tried,
    });
    const review = blockOf(planSession(state, 'completa'), 'revisao_previa');
    expect(review.items.map((item) => item.skillId)).toEqual(['P', 'V']);
  });

  test.each<['completa' | 'curta', number, number]>([
    ['completa', 15, 30],
    ['curta', 7, 14],
  ])('reforço na %s: para no teto dele', (mode, items, minutes) => {
    const wrong = Array.from({ length: 20 }, (_, i) => `e${String(i).padStart(2, '0')}`);
    const state = makeState({
      skills: [makeSkill({ proofs: ALL_PROOFS, errors: [YESTERDAY] })],
      memory: wrong.map((id) => makeItem(id)),
      attempts: wrong.map((id) => makeAttempt(id, YESTERDAY, { correct: false })),
    });
    const block = blockOf(planSession(state, mode), 'reforco');
    expect([itemIdsOf(block).length, block.minutes]).toEqual([items, minutes]);
  });

  test('Ofício com errado e vencido aparece duas vezes, e conta como um', () => {
    const state = makeState({
      skills: [makeSkill({ proofs: ALL_PROOFS, errors: [YESTERDAY] })],
      memory: [
        makeItem('errado'),
        // Mais vencidos do que o bloco 1 comporta mesmo com a sobra do bloco 4 (D-150).
        ...Array.from({ length: 40 }, (_, i) =>
          makeItem(`v${String(i).padStart(2, '0')}`, { dueAt: YESTERDAY }),
        ),
      ],
      attempts: [makeAttempt('errado', YESTERDAY, { correct: false })],
    });
    const block = blockOf(planSession(state, 'completa'), 'reforco');
    expect(block.items.map((item) => item.itemIds.length)).toHaveLength(2);
    expect(block.reason[0]).toContain('em 1 Ofício');
  });

  test('o que não coube no bloco 1 vai para o reforço, se "Precisa revisar", sem repetir', () => {
    const state = (proofs: 'autonomia'[]) =>
      makeState({
        skills: [makeSkill({ proofs })],
        // Vencidos há 20 dias: a recuperabilidade fica abaixo da meta. São 40: o bloco 1 traz 7
        // e o reforço 15; dos 18 que sobram, o bloco 1 ganha os 20 min que o bloco 4 não usa e
        // 6 dos que o bloco 2 não usa, o teto da fila (D-150).
        memory: due(40, { dueAt: '2026-11-25T15:00:00.000Z' }),
        attempts: tried,
      });
    const session = planSession(state(['autonomia']), 'completa');
    const review = blockOf(session, 'revisao_previa');
    expect(review).toMatchObject({
      minutes: 40,
      reason: [
        '20 exercícios em 1 Ofício',
        '20 exercícios de fora, pelo tempo do bloco',
        'fila de revisões: 18 exercícios vencidos não cabiam nos blocos 1 e 3',
        '+20 min que sobravam nos blocos 3 e 4',
        '+6 min que o bloco 2 não usou',
      ],
    });
    expect(review.items[0]?.reason).toContain('entram 20 de 40, pelo tempo do bloco');
    const reforco = itemIdsOf(blockOf(session, 'reforco'));
    expect(reforco).toHaveLength(15);
    expect(reforco[0]).toBe('i20');
    expect(reforco.some((id) => itemIdsOf(review).includes(id))).toBe(false);
    // Sem prova não há marcador: espera a próxima sessão.
    expect(blockOf(planSession(state([]), 'completa'), 'reforco').skipped).toBe(true);
  });

  test('a fila de revisões não tira da matéria nova a vaga de nenhuma matéria (D-150)', () => {
    // 5 matérias de peso igual enchem as 5 vagas da Completa com 10 min cada: tirar 6 min do
    // bloco 2 deixaria uma de fora. O bloco 1 fica só com a sobra do bloco 4.
    const five = ['m1', 'm2', 'm3', 'm4', 'm5'];
    const state = makeState({
      subjects: five.map((id) => ({ id, weight: 1, archived: false })),
      skills: [
        ...five.map((id) => makeSkill({ id, subjectId: id })),
        makeSkill({ id: 'V', subjectId: 'm1', proofs: ['autonomia'] }),
      ],
      memory: due(40, { skillId: 'V', dueAt: '2026-11-25T15:00:00.000Z' }),
      attempts: tried,
    });
    const session = planSession(state, 'completa');
    const study = blockOf(session, 'materia_nova');
    expect(study.minutes).toBe(50);
    expect(study.items.map((item) => item.minutes)).toEqual([10, 10, 10, 10, 10]);
    const review = blockOf(session, 'revisao_previa');
    expect(review.reason).toContain('+20 min que sobravam nos blocos 3 e 4');
    expect(review.reason.some((line) => line.includes('matéria nova'))).toBe(false);
  });

  test('a fila não leva o tempo que o bloco 2 não usou quando isso corta uma vaga (D-150)', () => {
    // Ofícios de 9 min: o bloco 2 usa 45 dos 50 min. Tirar os 5 que sobram deixaria 4 vagas.
    const five = ['m1', 'm2', 'm3', 'm4', 'm5'];
    const state = (withDue: boolean) =>
      makeState({
        subjects: five.map((id) => ({ id, weight: 1, archived: false })),
        skills: [
          makeSkill({ id: 'a0', subjectId: 'm1', estimatedMinutes: 9 }),
          makeSkill({ id: 'a1', subjectId: 'm1', estimatedMinutes: 9 }),
          ...five.slice(1).map((id) => makeSkill({ id, subjectId: id, estimatedMinutes: 9 })),
          makeSkill({ id: 'V', subjectId: 'm1', proofs: ALL_PROOFS }),
        ],
        memory: withDue ? due(60, { skillId: 'V' }) : [],
        attempts: tried,
      });
    const skillsOf = (withDue: boolean) =>
      blockOf(planSession(state(withDue), 'completa'), 'materia_nova').items.map(
        (item) => item.skillId,
      );
    expect(skillsOf(true)).toEqual(skillsOf(false));
    expect(skillsOf(true)).toHaveLength(5);
  });

  test('no rodízio, a fila não troca quem entra no bloco 2 (D-150)', () => {
    // Curta, 3 matérias 40/30/30 e 2 vagas: com 25 min a de peso 40 é fixa; com 22, não seria.
    const three = [
      ['a', 40],
      ['b', 30],
      ['c', 30],
    ] as const;
    const state = (withDue: boolean, studyDays: number) =>
      makeState({
        subjects: three.map(([id, weight]) => ({ id, weight, archived: false })),
        skills: [
          ...three.map(([id]) => makeSkill({ id, subjectId: id })),
          makeSkill({ id: 'V', subjectId: 'a', proofs: ['autonomia'] }),
        ],
        memory: withDue ? due(40, { skillId: 'V', dueAt: '2026-11-25T15:00:00.000Z' }) : [],
        attempts: [
          ...tried,
          ...Array.from({ length: studyDays }, (_, d) =>
            makeAttempt('x', `2026-12-0${2 + d}T15:00:00.000Z`),
          ),
        ],
      });
    for (const days of [0, 1, 2]) {
      const study = (withDue: boolean) =>
        blockOf(planSession(state(withDue, days), 'curta'), 'materia_nova').items.map((item) => [
          item.skillId,
          item.minutes,
        ]);
      expect(study(true)).toEqual(study(false));
    }
    // A fila ainda ganha a sobra dos blocos 3 e 4.
    const review = blockOf(planSession(state(true, 1), 'curta'), 'revisao_previa');
    expect(review.reason.some((line) => line.startsWith('fila de revisões'))).toBe(true);
  });

  test('com mais vencidos que o teto, o sorteio não muda quem entra', () => {
    const state = makeState({
      skills: [makeSkill()],
      memory: [
        // 40 exercícios: mais do que o bloco 1 comporta mesmo com a sobra do bloco 3 e os 6 min
        // da matéria nova (D-150): 15 + 30 + 6 = 51 min, 25 exercícios.
        ...due(40),
        ...due(20, { kind: 'cartao' }).map((c) => ({ ...c, itemId: `c${c.itemId}` })),
      ],
      attempts: tried,
    });
    for (const kind of ['revisao_previa', 'cartoes'] as const) {
      const plain = itemIdsOf(blockOf(planSession(state, 'completa'), kind));
      expect(plain).toHaveLength(kind === 'cartoes' ? 13 : 25);
      const orders = [1, 2, 3, 4, 5].map((n) =>
        itemIdsOf(blockOf(planSession(state, 'completa', seededRng(n)), kind)),
      );
      for (const order of orders) expect([...order].sort()).toEqual(plain);
      expect(new Set(orders.map((order) => order.join())).size).toBeGreaterThan(1);
    }
  });

  test('acertado hoje fica fora dos blocos 1, 3 e 4, e o item do bloco 2 fora do 1', () => {
    const wrongYesterday = makeAttempt('e', YESTERDAY, { correct: false });
    const state = makeState({
      skills: [makeSkill({ errors: [YESTERDAY] })],
      memory: [
        makeItem('a', { dueAt: NOW }),
        makeItem('e'),
        makeItem('c', { dueAt: NOW, kind: 'cartao' }),
      ],
      attempts: [wrongYesterday],
    });
    const practiced = (session: DaySession) =>
      (['revisao_previa', 'reforco', 'cartoes'] as const).map((k) =>
        itemIdsOf(blockOf(session, k)),
      );
    // `a` vence hoje e é o item da Autonomia na lista do bloco 2, que o tira do bloco 1.
    const session = planSession(state, 'completa');
    expect(practiced(session)).toEqual([[], ['e'], ['c']]);
    expect(itemIdsOf(blockOf(session, 'materia_nova'))).toEqual(['a']);

    const at = '2026-12-15T14:00:00.000Z';
    const after = {
      ...state,
      attempts: [
        wrongYesterday,
        makeAttempt('a', at),
        makeAttempt('e', at),
        makeAttempt('c', at, { kind: 'cartao', grade: 3, cardTry: 1 }),
      ],
    };
    expect(practiced(planSession(after, 'completa'))).toEqual([[], [], []]);
    expect(itemIdsOf(blockOf(planSession(after, 'completa'), 'materia_nova'))).toEqual([]);
  });

  test('minutos inteiros, que somam o bloco e não passam do teto', () => {
    const skills = ['A', 'B', 'C', 'D', 'E'].map((id) => makeSkill({ id }));
    const memory = skills.flatMap(({ id }) =>
      ['1', '2', '3'].map((n) =>
        makeItem(`${id}${n}`, { skillId: id, kind: 'cartao', dueAt: YESTERDAY }),
      ),
    );
    const cards = blockOf(planSession(makeState({ skills, memory }), 'completa'), 'cartoes');
    // 13 cartões × 1,5 = 19,5.
    expect(cards.items.map((item) => item.minutes)).toEqual([5, 4, 5, 4, 2]);
    expect(cards.minutes).toBe(20);
  });

  test('matéria arquivada: nada agendado, mas vale como pré-requisito', () => {
    const state = makeState({
      subjects: [
        { id: 'materia', weight: 50, archived: false },
        { id: 'velha', weight: 50, archived: true },
      ],
      skills: [
        makeSkill({
          id: 'V',
          subjectId: 'velha',
          proofs: ['conceitual', 'autonomia'],
          errors: [YESTERDAY],
        }),
        makeSkill({ id: 'N', prereqIds: ['V'] }),
      ],
      memory: [
        makeItem('v1', { skillId: 'V', dueAt: YESTERDAY }),
        makeItem('v2', { skillId: 'V', dueAt: YESTERDAY, kind: 'cartao' }),
        makeItem('v3', { skillId: 'V' }),
      ],
      attempts: [makeAttempt('v3', YESTERDAY, { skillId: 'V', correct: false })],
    });
    const { blocks } = planSession(state, 'completa');
    expect(blocks.map((block) => block.skipped)).toEqual([true, false, true, true]);
    expect(blocks[1]?.items.map((item) => item.skillId)).toEqual(['N']);
  });
});

test('params leva todos os números, numa cópia independente', () => {
  const session = planSession(makeState(), 'completa');
  expect(session.params).toEqual({ ...params });
  (session.params.BLOCK_MINUTES_FULL as Record<string, number>).cartoes = 999;
  expect(params.BLOCK_MINUTES_FULL.cartoes).toBe(20);
});

test('com prova em tudo que se aplica, o Ofício não volta ao bloco 2', () => {
  const skills = [makeSkill({ proofs: ALL_PROOFS.slice(1), notApplicable: ['fluencia'] })];
  const almost = blockOf(
    planSession(makeState({ skills, attempts: tried }), 'curta'),
    'materia_nova',
  );
  expect(almost.items).toHaveLength(1); // falta a Compreensão conceitual
  const done = [
    makeSkill({ proofs: ['conceitual', ...ALL_PROOFS.slice(2)], notApplicable: ['fluencia'] }),
  ];
  const block = blockOf(
    planSession(makeState({ skills: done, attempts: tried }), 'curta'),
    'materia_nova',
  );
  expect(block).toMatchObject({
    skipped: true,
    minutes: 0,
    reason: ['nenhum Ofício disponível nem em andamento'],
  });
});

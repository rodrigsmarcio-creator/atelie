import { describe, expect, test } from 'vitest';
import { makeSkill } from '../testing/builders';
import { expectDeterministic } from '../testing/expect-deterministic';
import type { RankedSkill } from './order';
import { byWeight, fillSlices, splitByWeight, type SplitSubject, type SubjectSlice } from './split';

const subject = (subjectId: string, weight: number, extra: Partial<SplitSubject> = {}) => ({
  subjectId,
  weight,
  ...extra,
});
const minutesOf = (slices: readonly SubjectSlice[]) =>
  slices.map((slice) => [slice.subjectId, slice.minutes]);
const total = (slices: readonly { minutes: number }[]) =>
  slices.reduce((sum, slice) => sum + slice.minutes, 0);

describe('byWeight', () => {
  test('minutos inteiros pelo acumulado arredondado para cima, somando o total', () => {
    expect(byWeight([60, 40], 25)).toEqual([15, 10]);
    expect(byWeight([1, 1, 1], 10)).toEqual([4, 3, 3]);
    expect(byWeight([0, 0], 25)).toEqual([13, 12]); // pesos todos 0: partes iguais
  });
});

describe('splitByWeight', () => {
  test('60/40 dá 30 e 20 na Completa e 15 e 10 na Curta, com o motivo', () => {
    const subjects = [subject('redes', 40), subject('calculo', 60)];
    expect(minutesOf(splitByWeight(subjects, 50, 0))).toEqual([
      ['calculo', 30],
      ['redes', 20],
    ]);
    const short = splitByWeight(subjects, 25, 0);
    expect(minutesOf(short)).toEqual([
      ['calculo', 15],
      ['redes', 10],
    ]);
    expect(short.map((slice) => slice.reason)).toEqual([
      ['15 min pelo peso 60 da matéria'],
      ['10 min pelo peso 40 da matéria'],
    ]);
  });

  test('três matérias 50/30/20: o arredondamento soma o teto', () => {
    const slices = splitByWeight([subject('a', 50), subject('b', 30), subject('c', 20)], 50, 0);
    expect(minutesOf(slices)).toEqual([
      ['a', 25],
      ['b', 15],
      ['c', 10],
    ]);
    expect(total(slices)).toBe(50);
  });

  test('o piso é repetido até ninguém ficar abaixo do mínimo', () => {
    const five = ['a', 'b', 'c', 'd', 'e'];
    const slices = splitByWeight(
      [30, 30, 20, 10, 10].map((weight, i) => subject(five[i] ?? '', weight)),
      50,
      0,
    );
    expect(slices.map((slice) => slice.minutes)).toEqual([10, 10, 10, 10, 10]);
    // 70/20/10: o 20 dá 10 na primeira conta e 8 depois que o 10 sobe ao piso.
    const three = splitByWeight([subject('a', 70), subject('b', 20), subject('c', 10)], 50, 0);
    expect(minutesOf(three)).toEqual([
      ['a', 30],
      ['b', 10],
      ['c', 10],
    ]);
    expect(three.map((slice) => slice.reason)).toEqual([
      ['30 min pelo peso 70 da matéria'],
      ['10 min, a fatia mínima (pelo peso seriam 8)'],
      ['10 min, a fatia mínima (pelo peso seriam 5)'],
    ]);
  });

  test('todas com peso 0: partes iguais', () => {
    const slices = splitByWeight([subject('a', 0), subject('b', 0)], 25, 0);
    expect(minutesOf(slices)).toEqual([
      ['a', 13],
      ['b', 12],
    ]);
    expect(slices[0]?.reason).toEqual(['13 min em partes iguais: nenhuma matéria tem peso']);
  });

  test('com alguma de peso, a de peso 0 só entra numa vaga que sobrou, no piso', () => {
    const slices = splitByWeight([subject('zero', 0), subject('a', 60), subject('b', 40)], 50, 0);
    expect(minutesOf(slices)).toEqual([
      ['a', 24],
      ['b', 16],
      ['zero', 10],
    ]);
    expect(slices[2]?.reason).toEqual([
      'matéria de peso 0, numa vaga que sobrou no bloco',
      '10 min, a fatia mínima (pelo peso seriam 0)',
    ]);
    // Na Curta as 2 vagas são das de peso: a de peso 0 fica para a sobra.
    const short = splitByWeight([subject('zero', 0), subject('a', 60), subject('b', 40)], 25, 0);
    expect(minutesOf(short)).toEqual([
      ['a', 15],
      ['b', 10],
      ['zero', 0],
    ]);
    expect(short[2]?.reason).toEqual(['peso 0: entra só no tempo que sobrar no bloco']);
  });

  test('a de peso 0 não tira a vez de uma de peso no rodízio', () => {
    const subjects = [subject('a', 50), subject('b', 30), subject('c', 20), subject('zero', 0)];
    for (const day of [0, 1, 2, 3]) {
      const slices = splitByWeight(subjects, 25, day);
      expect(slices.find((slice) => slice.subjectId === 'zero')?.minutes).toBe(0);
    }
  });

  test('matéria sem Ofício para hoje cede a fatia às outras', () => {
    const slices = splitByWeight([subject('a', 60), subject('b', 40, { ready: false })], 50, 0);
    expect(minutesOf(slices)).toEqual([
      ['a', 50],
      ['b', 0],
    ]);
    expect(slices.map((slice) => slice.reason)).toEqual([
      ['50 min: a única matéria de hoje'],
      ['nenhum Ofício para hoje; o tempo foi para as outras matérias'],
    ]);
  });

  describe('rodízio: mais matérias que vagas', () => {
    const subjects = [subject('a', 50), subject('b', 30), subject('c', 20)];

    test('Curta 50/30/20: a fixa e a da vez, 15 e 10, revezando por dia de estudo', () => {
      const days = [0, 1, 2].map((studyDays) => splitByWeight(subjects, 25, studyDays));
      expect(days.map(minutesOf)).toEqual([
        [
          ['a', 15],
          ['b', 10],
          ['c', 0],
        ],
        [
          ['a', 15],
          ['b', 0],
          ['c', 10],
        ],
        [
          ['a', 15],
          ['b', 10],
          ['c', 0],
        ],
      ]);
      expect(days[0]?.map((slice) => [slice.rotation, slice.reason])).toEqual([
        [false, ['15 min pelo peso 50 da matéria']],
        [true, ['vez da matéria no rodízio', '10 min, a fatia mínima (pelo peso seriam 9)']],
        [
          false,
          [
            'fica de fora hoje, no rodízio: pelo peso seriam 5 min, abaixo de 10; volta no próximo dia de estudo',
          ],
        ],
      ]);
    });

    test('a vez é contada por dia de estudo: o dia sem estudo não gasta a vez', () => {
      // Quem chama passa os dias com tentativa; dois dias de estudo dão a mesma vez, com ou
      // sem um dia parado no meio.
      expect(minutesOf(splitByWeight(subjects, 25, 2))).toEqual(
        minutesOf(splitByWeight(subjects, 25, 0)),
      );
    });

    test('quem não tem Ofício para hoje passa a vez para a próxima', () => {
      const slices = splitByWeight(
        [subject('a', 50), subject('b', 30, { ready: false }), subject('c', 20)],
        25,
        0,
      );
      expect(minutesOf(slices)).toEqual([
        ['a', 15],
        ['b', 0],
        ['c', 10],
      ]);
    });

    test('quem já começou hoje continua, mesmo que a vez seja de outra', () => {
      const slices = splitByWeight(
        [subject('a', 50), subject('b', 30, { startedToday: true }), subject('c', 20)],
        25,
        1,
      );
      expect(minutesOf(slices)).toEqual([
        ['a', 15],
        ['b', 10],
        ['c', 0],
      ]);
    });

    test('plano refeito: quem começou hoje entra antes da fixa que voltou a ter Ofício', () => {
      // Curta 60/15/15/10, 3 dias de estudo. De manhã a A aguarda e B e C entram pelo rodízio.
      const weights: [string, number][] = [
        ['a', 60],
        ['b', 15],
        ['c', 15],
        ['d', 10],
      ];
      const morning = splitByWeight(
        weights.map(([id, weight]) => subject(id, weight, { ready: id !== 'a' })),
        25,
        3,
      );
      expect(minutesOf(morning)).toEqual([
        ['a', 0],
        ['b', 13],
        ['c', 12],
        ['d', 0],
      ]);
      // À tarde a A volta a ter Ofício para hoje; o aluno já começou B e C.
      const afternoon = splitByWeight(
        weights.map(([id, weight]) =>
          subject(id, weight, { startedToday: id === 'b' || id === 'c' }),
        ),
        25,
        3,
      );
      expect(minutesOf(afternoon)).toEqual(minutesOf(morning));
      expect(afternoon[0]?.reason).toEqual([
        'fica de fora hoje: as vagas do bloco são das matérias já começadas hoje; volta no próximo dia de estudo',
      ]);
      expect(afternoon[1]?.rotation).toBe(true);
    });

    test('plano refeito: a de peso 0 que começou hoje numa vaga que sobrou continua', () => {
      // Curta 60/40/0. De manhã a B aguarda: A e a de peso 0 entram, e o aluno começa as duas.
      const morning = splitByWeight(
        [subject('a', 60), subject('b', 40, { ready: false }), subject('z', 0)],
        25,
        0,
      );
      expect(minutesOf(morning)).toEqual([
        ['a', 15],
        ['b', 0],
        ['z', 10],
      ]);
      const afternoon = splitByWeight(
        [
          subject('a', 60, { startedToday: true }),
          subject('b', 40),
          subject('z', 0, { startedToday: true }),
        ],
        25,
        0,
      );
      expect(minutesOf(afternoon)).toEqual(minutesOf(morning));
      expect(afternoon[1]?.reason).toEqual([
        'fica de fora hoje: as vagas do bloco são das matérias já começadas hoje; volta no próximo dia de estudo',
      ]);
      expect(afternoon[2]?.reason[0]).toBe('matéria de peso 0, numa vaga que sobrou no bloco');
    });

    test('ninguém fica fora mais de ceil(rodízio ÷ vagas livres) − 1 dias de estudo seguidos', () => {
      // Curta com 4 matérias: a de 40 é fixa e as outras 3 dividem 1 vaga: no máximo 2 dias fora.
      const four = [subject('a', 40), subject('b', 30), subject('c', 20), subject('d', 10)];
      const out = new Map<string, number>();
      for (let day = 0; day < 12; day++) {
        const slices = splitByWeight(four, 25, day);
        expect(total(slices)).toBe(25);
        for (const slice of slices) {
          const days = slice.minutes === 0 ? (out.get(slice.subjectId) ?? 0) + 1 : 0;
          out.set(slice.subjectId, days);
          expect(days, `${slice.subjectId} no dia ${day}`).toBeLessThanOrEqual(2);
          if (slice.minutes > 0) expect(slice.minutes).toBeGreaterThanOrEqual(10);
        }
      }
    });

    test('sem rodízio (plano personalizado), todas as matérias passadas entram', () => {
      const six = ['a', 'b', 'c', 'd', 'e', 'f'].map((id) => subject(id, 10));
      const slices = splitByWeight(six, 50, 0, { rotation: false });
      expect(slices.map((slice) => slice.minutes)).toEqual([9, 8, 8, 9, 8, 8]);
      // 50/30/20 na Curta: as três entram, com o piso em 8 (25 ÷ 3).
      expect(
        splitByWeight(subjects, 25, 0, { rotation: false }).map((slice) => slice.minutes),
      ).toEqual([9, 8, 8]);
    });
  });

  test('fatia de 0 min fica de fora hoje, com o motivo de fora', () => {
    const out = ['fica de fora hoje: não sobrou tempo no bloco para ela'];
    const none = splitByWeight([subject('a', 50)], 0, 0);
    expect(none.map((slice) => [slice.minutes, slice.rotation, slice.reason])).toEqual([
      [0, false, out],
    ]);
    // Sem rodízio, mais matérias que minutos: quem fica com 0 sai com o mesmo motivo.
    const many = splitByWeight([subject('a', 10), subject('b', 10), subject('c', 10)], 2, 0, {
      rotation: false,
    });
    expect(minutesOf(many)).toEqual([
      ['a', 1],
      ['b', 1],
      ['c', 0],
    ]);
    expect(many[2]?.reason).toEqual(out);
  });

  test('determinismo: a mesma entrada dá a mesma saída', () => {
    expectDeterministic(
      (input: { subjects: SplitSubject[]; day: number }) =>
        splitByWeight(input.subjects, 25, input.day),
      { subjects: [subject('a', 50), subject('b', 30), subject('c', 20)], day: 3 },
    );
  });
});

describe('fillSlices', () => {
  const ranked = (id: string, subjectId: string, estimatedMinutes: number): RankedSkill => ({
    skill: makeSkill({ id, subjectId, estimatedMinutes }),
    breakdown: {},
    reason: [],
  });
  const slices = (a: number, b: number, c: number) =>
    splitByWeight([subject('a', 50), subject('b', 30), subject('c', 20)], a + b + c, 0).map(
      (slice) => ({ ...slice, minutes: { a, b, c }[slice.subjectId] ?? 0 }),
    );
  const placedOf = (placed: readonly { skill: { id: string }; minutes: number }[]) =>
    placed.map((entry) => [entry.skill.id, entry.minutes]);

  test('o primeiro de cada matéria na fatia, parcial se preciso', () => {
    const placed = fillSlices(slices(25, 15, 10), [
      ranked('A1', 'a', 30),
      ranked('B1', 'b', 30),
      ranked('C1', 'c', 30),
    ]);
    expect(placedOf(placed)).toEqual([
      ['A1', 25],
      ['B1', 15],
      ['C1', 10],
    ]);
    expect(placed[0]?.breakdown).toEqual({ fatia: 25, rodizio: 0 });
  });

  test('quem precisa de menos cede a sobra às outras pelo peso, até o que precisam', () => {
    const ordered = [ranked('A1', 'a', 10), ranked('B1', 'b', 17), ranked('C1', 'c', 30)];
    const placed = fillSlices(slices(25, 15, 10), ordered);
    // Sobram 15 do A1: 9 e 6 pelo peso; o B1 só precisa de 2, e os outros 7 vão ao C1.
    expect(placedOf(placed)).toEqual([
      ['A1', 10],
      ['B1', 17],
      ['C1', 23],
    ]);
    expect(total(placed)).toBe(50);
    expect(placed[0]?.reason).toContain(
      'o Ofício precisa de 10 min; os outros 15 foram para o resto do bloco',
    );
    expect(placed[2]?.reason).toContain('+13 min que sobraram de outra matéria');
  });

  test('o que ainda sobra vai a Ofícios inteiros que caibam, na ordem', () => {
    const ordered = [
      ranked('A1', 'a', 10),
      ranked('A2', 'a', 10),
      ranked('B1', 'b', 10),
      ranked('B2', 'b', 15),
      ranked('C1', 'c', 10),
      ranked('C2', 'c', 10),
    ];
    const placed = fillSlices(slices(25, 15, 10), ordered);
    expect(placedOf(placed)).toEqual([
      ['A1', 10],
      ['B1', 10],
      ['C1', 10],
      ['A2', 10],
      ['C2', 10],
    ]);
    expect(placed[3]?.reason).toEqual(['entra no tempo que sobrou no bloco']);
    expect(placed[3]?.breakdown).toEqual({ fatia: 0, rodizio: 0 });
    expect(total(placed)).toBeLessThanOrEqual(50);
  });

  test('matéria de fora hoje (0 min) ainda pode entrar pela sobra, com Ofício inteiro', () => {
    const placed = fillSlices(slices(15, 10, 0), [
      ranked('A1', 'a', 10),
      ranked('B1', 'b', 10),
      ranked('C1', 'c', 5),
    ]);
    expect(placedOf(placed)).toEqual([
      ['A1', 10],
      ['B1', 10],
      ['C1', 5],
    ]);
  });
});

import * as params from '../params';
import type { ULID } from '../types';
import { plural, type RankedSkill } from './order';
import { compareText } from './queue';

// A divisão do bloco 2 pelo peso das matérias (docs/03-gregor.md, seção 5; D-112, D-123).

export interface SplitSubject {
  subjectId: ULID;
  weight: number; // 0–100
  // Tem Ofício para hoje: um candidato que não está aguardando. Padrão: true.
  ready?: boolean;
  // Já respondeu hoje um exercício de Ofício dela: continua no plano refeito no mesmo dia
  // (D-099), antes das fixas e mesmo que o rodízio mude. Padrão: false.
  startedToday?: boolean;
}

export interface SubjectSlice {
  subjectId: ULID;
  weight: number;
  minutes: number; // 0 = fica de fora hoje, com o motivo
  rotation: boolean; // entrou pela vez no rodízio
  reason: string[];
}

export interface SplitOptions {
  // false: todas as matérias passadas que têm Ofício para hoje entram, sem rodízio. É o plano
  // personalizado, que nunca deixa de fora uma matéria escolhida.
  rotation?: boolean;
  // true: `weight` são os minutos que o aluno escolheu para a matéria (D-128). Sem piso: a
  // escolha é dele, e a fatia é a parte pelos minutos escolhidos. Só com `rotation: false`.
  chosen?: boolean;
}

/**
 * Reparte `minutes` pelos pesos, em minutos inteiros: o acumulado arredondado para cima,
 * menos o já dado (D-093). A soma é exatamente `minutes`. Pesos todos 0: partes iguais.
 */
export function byWeight(weights: readonly number[], minutes: number): number[] {
  const total = weights.reduce((sum, weight) => sum + weight, 0);
  const shares = total === 0 ? weights.map(() => 1) : weights;
  const sum = total === 0 ? weights.length : total;
  let cumulative = 0;
  let given = 0;
  return shares.map((weight) => {
    cumulative += weight;
    const upTo = Math.ceil((minutes * cumulative) / sum);
    const share = upTo - given;
    given = upTo;
    return share;
  });
}

/**
 * Pelo peso, com piso: quem fica abaixo de `floor` é preso nele e o resto é redividido pelo
 * peso, de novo, até ninguém ficar abaixo. Termina porque `floor × n ≤ minutes`: a cada
 * volta, a maior parte fica no piso ou acima. `held` guarda, de quem foi preso, a parte pelo
 * peso na volta em que ficou abaixo.
 */
function withFloor(
  weights: readonly number[],
  minutes: number,
  floor: number,
): { shares: number[]; held: ReadonlyMap<number, number> } {
  const held = new Map<number, number>();
  const shares = weights.map(() => floor);
  for (;;) {
    const free = weights.map((_, i) => i).filter((i) => !held.has(i));
    const parts = byWeight(
      free.map((i) => weights[i] ?? 0),
      minutes - floor * held.size,
    );
    const low = free.filter((_, k) => (parts[k] ?? 0) < floor);
    if (low.length === 0 || low.length === free.length) {
      free.forEach((i, k) => (shares[i] = parts[k] ?? 0));
      return { shares, held };
    }
    free.forEach((i, k) => {
      if (low.includes(i)) held.set(i, parts[k] ?? 0);
    });
  }
}

// Os membros do rodízio a partir de `start`, dando a volta.
const fromStart = <T>(list: readonly T[], start: number): T[] => [
  ...list.slice(start),
  ...list.slice(0, start),
];

/**
 * Quantos dias de estudo até a posição `index` cair de novo na janela do rodízio (as `free`
 * vagas a partir do começo do dia). Sem mudança de matérias, ela entra nesse dia.
 */
function daysUntilTurn(index: number, size: number, free: number, studyDays: number): number {
  for (let k = 1; k < size; k++) {
    const start = ((studyDays + k) * free) % size;
    if ((index - start + size) % size < free) return k;
  }
  return size;
}

/**
 * As matérias que entram hoje no bloco 2 e os minutos de cada uma (D-123). Uma matéria entra
 * se tem Ofício para hoje e cabe nas vagas: `floor(minutes ÷ SUBJECT_MIN_MINUTES)`. Com mais
 * matérias que vagas, fixas são as de parte pelo peso de ao menos o mínimo (no máximo vagas
 * − 1), e as outras se revezam: a vez começa em (dias de estudo antes de hoje × vagas
 * livres) mod tamanho do rodízio, e quem não tem Ofício para hoje passa a vez adiante. Com
 * alguma matéria de peso, a de peso 0 não é fixa nem disputa o rodízio: só entra numa vaga
 * que sobrou. Quem já começou hoje (pronta) entra antes de todas, e as fixas ficam com as
 * vagas restantes. Quem entra recebe a parte pelo peso, com piso no mínimo. A ordem é peso
 * maior, depois `subjectId`; quem fica de fora volta com 0 min e o motivo.
 */
export function splitByWeight(
  subjects: readonly SplitSubject[],
  minutes: number,
  studyDays: number,
  { rotation = true, chosen = false }: SplitOptions = {},
): SubjectSlice[] {
  const min = params.SUBJECT_MIN_MINUTES;
  const all = [...subjects].sort(
    (a, b) => b.weight - a.weight || compareText(a.subjectId, b.subjectId),
  );
  const weighted = all.some((subject) => subject.weight > 0);
  const ready = (subject: SplitSubject) => subject.ready ?? true;
  const slots = Math.max(1, Math.floor(minutes / min));
  const entering = new Map<ULID, 'peso' | 'rodizio' | 'vaga'>();
  const resting = new Map<ULID, string>();

  // Enche `free` vagas com os prontos de `members` que ainda não entraram, a partir de
  // `start`, na ordem da volta.
  const take = (
    members: readonly SplitSubject[],
    start: number,
    free: number,
    kind: 'rodizio' | 'vaga',
  ) => {
    fromStart(members, start)
      .filter((subject) => ready(subject) && !entering.has(subject.subjectId))
      .slice(0, Math.max(0, free))
      .forEach((subject) => entering.set(subject.subjectId, kind));
  };

  if (!rotation) {
    all.filter(ready).forEach((subject) => entering.set(subject.subjectId, 'peso'));
  } else {
    const primary = all.filter((subject) => !weighted || subject.weight > 0);
    const zero = weighted ? all.filter((subject) => subject.weight === 0) : [];
    const readyPrimary = primary.filter(ready);
    const rotating = readyPrimary.length > slots;
    // A parte de cada uma no universo do rodízio (prontas ou não): não muda quando um Ofício
    // passa a aguardar no meio do dia.
    const universe = byWeight(
      primary.map((subject) => subject.weight),
      minutes,
    );
    const fixed = rotating
      ? primary.filter((_, i) => (universe[i] ?? 0) >= min).slice(0, slots - 1)
      : readyPrimary;
    const members = rotating ? primary.filter((subject) => !fixed.includes(subject)) : [];
    const nominalFree = slots - fixed.length;

    // Quem já começou hoje entra primeiro, antes das fixas: o plano refeito no mesmo dia
    // (D-099) não tira uma matéria que o aluno já começou.
    all
      .filter((subject) => ready(subject) && subject.startedToday === true)
      .slice(0, slots)
      .forEach((subject) =>
        entering.set(
          subject.subjectId,
          zero.includes(subject) ? 'vaga' : members.includes(subject) ? 'rodizio' : 'peso',
        ),
      );
    fixed.filter(ready).forEach((subject) => {
      if (entering.has(subject.subjectId)) return;
      if (entering.size < slots) entering.set(subject.subjectId, 'peso');
      else {
        resting.set(
          subject.subjectId,
          'fica de fora hoje: as vagas do bloco são das matérias já começadas hoje; volta no próximo dia de estudo',
        );
      }
    });
    if (rotating) {
      take(members, (studyDays * nominalFree) % members.length, slots - entering.size, 'rodizio');
      members.forEach((subject, index) => {
        if (entering.has(subject.subjectId) || !ready(subject)) return;
        const days = daysUntilTurn(index, members.length, nominalFree, studyDays);
        const share = universe[primary.indexOf(subject)] ?? 0;
        resting.set(
          subject.subjectId,
          `fica de fora hoje, no rodízio: pelo peso seriam ${share} min, abaixo de ${min}; ` +
            (days === 1
              ? 'volta no próximo dia de estudo'
              : `volta em até ${plural(days, 'dia', 'dias')} de estudo`),
        );
      });
    }
    const free = slots - entering.size;
    if (free > 0 && zero.length > 0) take(zero, (studyDays * free) % zero.length, free, 'vaga');
    zero.forEach((subject) => {
      if (!entering.has(subject.subjectId) && ready(subject)) {
        resting.set(subject.subjectId, 'peso 0: entra só no tempo que sobrar no bloco');
      }
    });
  }

  const inToday = all.filter((subject) => entering.has(subject.subjectId));
  const floor = chosen ? 0 : Math.min(min, Math.floor(minutes / Math.max(1, inToday.length)));
  const { shares, held } = withFloor(
    inToday.map((subject) => (weighted ? subject.weight : 1)),
    minutes,
    floor,
  );

  return all.map((subject): SubjectSlice => {
    const base = { subjectId: subject.subjectId, weight: subject.weight };
    const i = inToday.indexOf(subject);
    const share = i < 0 ? 0 : (shares[i] ?? 0);
    if (i < 0 || share === 0) {
      // Entrou, mas sem minuto (teto 0, ou mais matérias que minutos sem rodízio): fora hoje.
      return {
        ...base,
        minutes: 0,
        rotation: false,
        reason: [
          i >= 0
            ? 'fica de fora hoje: não sobrou tempo no bloco para ela'
            : (resting.get(subject.subjectId) ??
              'nenhum Ofício para hoje; o tempo foi para as outras matérias'),
        ],
      };
    }
    const kind = entering.get(subject.subjectId);
    const how = chosen
      ? share === subject.weight
        ? `${share} min escolhidos`
        : `${share} min, na proporção dos ${subject.weight} min escolhidos`
      : inToday.length === 1
        ? `${share} min: a única matéria de hoje`
        : held.has(i)
          ? `${share} min, a fatia mínima (pelo peso seriam ${held.get(i) ?? 0})`
          : weighted
            ? `${share} min pelo peso ${subject.weight} da matéria`
            : `${share} min em partes iguais: nenhuma matéria tem peso`;
    return {
      ...base,
      minutes: share,
      rotation: kind === 'rodizio',
      reason: [
        ...(kind === 'rodizio' ? ['vez da matéria no rodízio'] : []),
        ...(kind === 'vaga' ? ['matéria de peso 0, numa vaga que sobrou no bloco'] : []),
        how,
      ],
    };
  });
}

export interface PlacedSkill extends RankedSkill {
  minutes: number;
}

/**
 * Os Ofícios dentro das fatias. O primeiro de cada matéria em `ordered` (a ordem da seção 4)
 * recebe `min(fatia, estimatedMinutes)` e pode ser parcial. Quem precisa de menos cede a
 * sobra às outras matérias do dia, pelo peso, até o que cada uma precisa. O que ainda sobrar
 * vai a Ofícios inteiros que caibam, na ordem de `ordered`, de qualquer matéria: um segundo
 * Ofício nunca é parcial. Saem os primeiros de cada matéria e depois os da sobra, cada grupo
 * na ordem de `ordered`. A soma nunca passa da soma das fatias.
 */
export function fillSlices(
  slices: readonly SubjectSlice[],
  ordered: readonly RankedSkill[],
): PlacedSkill[] {
  const firsts = slices
    .filter((slice) => slice.minutes > 0)
    .flatMap((slice) => {
      const entry = ordered.find((candidate) => candidate.skill.subjectId === slice.subjectId);
      return entry === undefined
        ? []
        : [
            {
              slice,
              entry,
              minutes: Math.min(slice.minutes, entry.skill.estimatedMinutes),
              extra: 0,
            },
          ];
    });
  let spare =
    slices.reduce((sum, slice) => sum + slice.minutes, 0) -
    firsts.reduce((sum, first) => sum + first.minutes, 0);
  // Cada volta dá toda a sobra ou completa alguém, que sai da conta.
  for (;;) {
    const needy = firsts.filter((first) => first.minutes < first.entry.skill.estimatedMinutes);
    if (spare === 0 || needy.length === 0) break;
    const parts = byWeight(
      needy.map((first) => first.slice.weight),
      spare,
    );
    needy.forEach((first, k) => {
      const add = Math.min(parts[k] ?? 0, first.entry.skill.estimatedMinutes - first.minutes);
      first.minutes += add;
      first.extra += add;
      spare -= add;
    });
  }

  const position = new Map(ordered.map((entry, i) => [entry.skill.id, i]));
  const at = (entry: RankedSkill) => position.get(entry.skill.id) ?? 0;
  const placed = new Set(firsts.map(({ entry }) => entry.skill.id));
  const leftover = ordered.filter((entry) => {
    if (placed.has(entry.skill.id) || entry.skill.estimatedMinutes > spare) return false;
    spare -= entry.skill.estimatedMinutes;
    return true;
  });

  return [
    ...firsts
      .sort((a, b) => at(a.entry) - at(b.entry))
      .map(({ slice, entry, minutes, extra }): PlacedSkill => {
        const given = minutes - extra;
        return {
          ...entry,
          minutes,
          breakdown: { ...entry.breakdown, fatia: slice.minutes, rodizio: slice.rotation ? 1 : 0 },
          reason: [
            ...entry.reason,
            ...slice.reason,
            ...(given < slice.minutes
              ? [
                  `o Ofício precisa de ${given} min; os outros ${slice.minutes - given} foram para o resto do bloco`,
                ]
              : []),
            ...(extra > 0 ? [`+${extra} min que sobraram de outra matéria`] : []),
          ],
        };
      }),
    ...leftover.map((entry): PlacedSkill => ({
      ...entry,
      minutes: entry.skill.estimatedMinutes,
      breakdown: { ...entry.breakdown, fatia: 0, rodizio: 0 },
      reason: [...entry.reason, 'entra no tempo que sobrou no bloco'],
    })),
  ];
}

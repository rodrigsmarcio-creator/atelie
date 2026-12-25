import type {
  BlockKind,
  PlanChoice,
  PlanSubject,
  SessionBlock,
  SessionMode,
  StateSnapshot,
  StudyMethod,
  StudyPlan,
  ULID,
} from '../types';
import { plural } from './order';
import type { SubjectSlice } from './split';

// O plano de estudo do dia (docs/03-gregor.md, seção 5; D-117, D-127): as escolhas da janela,
// lidas de uma sessão já montada.

export const MODE_NAMES = { completa: 'Completa', curta: 'Curta' } as const satisfies Record<
  SessionMode,
  string
>;

export const METHODS = [
  'leitura',
  'exercicios',
  'revisoes',
  'cartoes',
] as const satisfies readonly StudyMethod[];

const sum = (values: readonly number[]): number => values.reduce((total, n) => total + n, 0);

export function blockOf(blocks: readonly SessionBlock[], kind: BlockKind): SessionBlock {
  const block = blocks.find((candidate) => candidate.kind === kind);
  if (block === undefined) throw new Error(`a sessão não tem o bloco ${kind}`);
  return block;
}

/** Os minutos de cada matéria no bloco 2, pela matéria do Ofício de cada item. */
export function subjectMinutes(state: StateSnapshot, study: SessionBlock): Map<ULID, number> {
  const subjectOf = new Map(state.skills.map((skill) => [skill.id, skill.subjectId]));
  const minutes = new Map<ULID, number>();
  for (const item of study.items) {
    const subjectId = subjectOf.get(item.skillId);
    if (subjectId !== undefined)
      minutes.set(subjectId, (minutes.get(subjectId) ?? 0) + item.minutes);
  }
  return minutes;
}

/**
 * As matérias do plano: as da divisão do bloco 2, na ordem dela, com os minutos que cada uma
 * tem no bloco e o motivo da fatia. A que ficou de fora vem com 0 min e o motivo.
 */
export function planSubjects(
  state: StateSnapshot,
  study: SessionBlock,
  slices: readonly SubjectSlice[],
): PlanSubject[] {
  const used = subjectMinutes(state, study);
  return slices.map((slice) => {
    const minutes = used.get(slice.subjectId) ?? 0;
    const extra =
      minutes === slice.minutes
        ? []
        : slice.minutes === 0
          ? [`${minutes} min no tempo que sobrou no bloco`]
          : [`no bloco: ${minutes} min, pelos Ofícios que couberam`];
    return { subjectId: slice.subjectId, minutes, reason: [...slice.reason, ...extra] };
  });
}

const first = (block: SessionBlock): string => block.reason[0] ?? '';

/**
 * O plano recomendado é a sessão do modo (D-127): os minutos reais de cada método, não os
 * tetos. Leitura é a fase Aprender do bloco 2; exercícios, o resto do bloco 2; revisões, os
 * blocos 1 e 3; cartões, o bloco 4.
 */
export function recommendedPlanOf(
  state: StateSnapshot,
  mode: SessionMode,
  blocks: readonly SessionBlock[],
  slices: readonly SubjectSlice[],
): StudyPlan {
  const review = blockOf(blocks, 'revisao_previa');
  const study = blockOf(blocks, 'materia_nova');
  const reinforcement = blockOf(blocks, 'reforco');
  const cards = blockOf(blocks, 'cartoes');
  const reading = sum(study.items.map((item) => item.learnMinutes));
  const withReading = study.items.filter((item) => item.learnMinutes > 0).length;
  const exercises = study.minutes - reading;

  const methods: Record<StudyMethod, PlanChoice> = {
    leitura: {
      minutes: reading,
      reason:
        reading > 0
          ? [
              `${reading} min de leitura na fase Aprender, em ${plural(withReading, 'Ofício', 'Ofícios')}`,
            ]
          : [
              study.skipped
                ? 'nenhum Ofício na matéria nova hoje'
                : 'nenhum Ofício da matéria nova com fase Aprender hoje',
            ],
    },
    exercicios: {
      minutes: exercises,
      reason: study.skipped
        ? [first(study)]
        : [
            `${exercises} min de exercícios em ${plural(study.items.length, 'Ofício', 'Ofícios')} da matéria nova`,
          ],
    },
    revisoes: {
      minutes: review.minutes + reinforcement.minutes,
      reason: [
        review.minutes > 0
          ? `${review.minutes} min de revisão pré-matéria`
          : `revisão pré-matéria: ${first(review)}`,
        reinforcement.minutes > 0
          ? `${reinforcement.minutes} min de reforço`
          : `reforço: ${first(reinforcement)}`,
      ],
    },
    cartoes: {
      minutes: cards.minutes,
      reason: [
        cards.minutes > 0 ? `${cards.minutes} min de cartões: ${first(cards)}` : first(cards),
      ],
    },
  };
  const minutes = sum(METHODS.map((method) => methods[method].minutes));
  return {
    source: 'recomendado',
    minutes,
    subjects: planSubjects(state, study, slices),
    methods,
    reason: [`plano recomendado da sessão ${MODE_NAMES[mode]}: ${minutes} min`],
  };
}

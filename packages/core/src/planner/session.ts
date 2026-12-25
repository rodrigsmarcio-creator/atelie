import * as params from '../params';
import type {
  BlockKind,
  DaySession,
  ParamValue,
  Rng,
  SessionBlock,
  SessionItem,
  SessionMode,
  PlannedExercise,
  StateSnapshot,
  ULID,
  WaitingSkill,
} from '../types';
import {
  isNewUser,
  newMaterialCandidates,
  orderCards,
  orderNewMaterial,
  orderReinforcement,
  orderReview,
  plural,
  triedSkillIds,
  type RankedPractice,
  type RankedSkill,
} from './order';
import { orderNewCards } from './new-cards';
import { buildQueues, type SkillQueue } from './queue';
import { shuffled } from './shuffle';
import { studyList } from './study-list';
import { checkWaiting } from './waiting';

// A sessão do dia (docs/03-gregor.md, seção 5): sempre 4 blocos, na ordem fixa (D-024).

const BLOCK_NUMBER = {
  revisao_previa: 1,
  materia_nova: 2,
  reforco: 3,
  cartoes: 4,
} as const satisfies Record<BlockKind, SessionBlock['block']>;

function makeBlock(kind: BlockKind, items: SessionItem[], reason: string[]): SessionBlock {
  return {
    block: BLOCK_NUMBER[kind],
    kind,
    minutes: items.reduce((sum, item) => sum + item.minutes, 0),
    items,
    skipped: items.length === 0,
    reason,
  };
}

/**
 * Reparte o teto entre os Ofícios: quem precisa de menos usa só o que precisa, e a sobra
 * vai para os outros. Com um Ofício só, é o estudo parcial da D-038.
 */
function shareMinutes(entries: readonly RankedSkill[], ceiling: number): Map<ULID, number> {
  const shares = new Map<ULID, number>();
  // Do menor para o maior; no empate, o primeiro da ordem fica por último, com o arredondamento.
  const byNeed = [...entries]
    .reverse()
    .sort((a, b) => a.skill.estimatedMinutes - b.skill.estimatedMinutes);
  let left = ceiling;
  byNeed.forEach(({ skill }, i) => {
    const minutes = Math.min(skill.estimatedMinutes, Math.floor(left / (byNeed.length - i)));
    shares.set(skill.id, minutes);
    left -= minutes;
  });
  return shares;
}

type StudyEntry = RankedSkill & {
  minutes: number;
  learnMinutes: number;
  exercises: PlannedExercise[];
};

/**
 * A fase Aprender (D-052): leitura antes da prova, só no Ofício sem nenhuma tentativa. Sai
 * de dentro dos minutos do Ofício, no máximo a metade deles, para sobrar prática.
 */
function planLearning(
  hasStudy: boolean,
  tried: boolean,
  minutes: number,
): { learnMinutes: number; reason: string[] } {
  if (tried) return { learnMinutes: 0, reason: [] };
  if (!hasStudy) {
    return { learnMinutes: 0, reason: ['sem fase Aprender: o Ofício não tem texto de estudo'] };
  }
  const learnMinutes = Math.min(params.LEARN_MINUTES, Math.floor(minutes * params.LEARN_MAX_SHARE));
  return {
    learnMinutes,
    reason: [
      learnMinutes > 0
        ? `fase Aprender: ${learnMinutes} min de leitura antes da prova`
        : 'sem fase Aprender: o tempo é curto demais',
    ],
  };
}

/**
 * O bloco 2: os candidatos aguardando (D-119) saem antes da ordem, e o próximo entra no
 * lugar. Quem fica com uma dimensão parada leva a linha dela no motivo. Cada Ofício leva a
 * lista de exercícios (D-122) nos minutos que sobram da fase Aprender.
 */
function planNewMaterial(
  state: StateSnapshot,
  ceiling: number,
  rng: Rng | undefined,
): { study: StudyEntry[]; waiting: WaitingSkill[] } {
  const checked = newMaterialCandidates(state).map((skill) => ({
    skill,
    ...checkWaiting(skill, state),
  }));
  const byId = new Map(checked.map((entry) => [entry.skill.id, entry]));
  const orderOf = (isWaiting: boolean) =>
    orderNewMaterial(
      checked.filter((entry) => (entry.waiting !== null) === isWaiting).map(({ skill }) => skill),
      state,
    );
  const waiting = orderOf(true).flatMap(({ skill }) => byId.get(skill.id)?.waiting ?? []);
  const ordered = orderOf(false).map((entry) => ({
    ...entry,
    reason: [...entry.reason, ...(byId.get(entry.skill.id)?.notes ?? [])],
  }));
  // Só estes podem entrar parciais: o primeiro ou, no usuário novo, um de cada matéria.
  // Com mais matérias que minutos, entram as primeiras da ordem.
  const opening = isNewUser(state)
    ? ordered.filter((entry) => entry.breakdown.primeiroDaMateria === 1).slice(0, ceiling)
    : ordered.slice(0, 1);
  const shares = shareMinutes(opening, ceiling);
  const tried = triedSkillIds(state);
  let left = ceiling - [...shares.values()].reduce((sum, minutes) => sum + minutes, 0);

  const study = ordered.flatMap((entry) => {
    const needed = entry.skill.estimatedMinutes;
    let minutes = shares.get(entry.skill.id);
    if (minutes === undefined) {
      if (needed > left) return [];
      minutes = needed;
      left -= needed;
    }
    const partial = minutes < needed ? [`estudo parcial: ${minutes} de ${needed} min`] : [];
    const learning = planLearning(entry.skill.hasStudy, tried.has(entry.skill.id), minutes);
    const list = studyList(entry.skill, state, minutes - learning.learnMinutes, rng);
    return [
      {
        ...entry,
        minutes,
        learnMinutes: learning.learnMinutes,
        exercises: list.exercises,
        reason: [...entry.reason, ...partial, ...learning.reason, ...list.reason],
      },
    ];
  });
  return { study, waiting };
}

function studyReason(studied: number, waiting: number): string[] {
  const aside =
    waiting > 0
      ? [`${plural(waiting, 'Ofício aguardando', 'Ofícios aguardando')}, fora do bloco`]
      : [];
  if (studied > 0) return [`${plural(studied, 'Ofício', 'Ofícios')} para estudar`, ...aside];
  return waiting > 0
    ? [`nenhum Ofício para estudar: ${waiting} aguardando`]
    : ['nenhum Ofício disponível nem em andamento'];
}

interface PracticeRule {
  kind: BlockKind;
  ceiling: number;
  minutesEach: number;
  names: [one: string, many: string];
  empty: string; // motivo quando não há nada a praticar
}

/** Enche o bloco até o teto. O corte vem antes do sorteio: `rng` não muda quem entra. */
function planPractice(
  ordered: readonly RankedPractice[],
  { kind, ceiling, minutesEach, names, empty }: PracticeRule,
  rng: Rng | undefined,
): SessionBlock {
  const total = ordered.reduce((sum, { itemIds }) => sum + itemIds.length, 0);
  if (total === 0) return makeBlock(kind, [], [empty]);

  const capacity = Math.floor(ceiling / minutesEach);
  let placed = 0;
  const items = ordered.flatMap(({ skill, itemIds, breakdown, reason }): SessionItem[] => {
    const chosen = itemIds.slice(0, capacity - placed);
    if (chosen.length === 0) return [];
    // Minutos inteiros: o acumulado arredondado para cima, menos o já contado. Assim a
    // soma dos Ofícios nunca passa do teto (o cartão custa 1,5).
    const before = Math.ceil(placed * minutesEach);
    placed += chosen.length;
    const cut =
      chosen.length < itemIds.length
        ? [`entram ${chosen.length} de ${itemIds.length}, pelo tempo do bloco`]
        : [];
    return [
      {
        skillId: skill.id,
        itemIds: shuffled(chosen, rng),
        minutes: Math.ceil(placed * minutesEach) - before,
        learnMinutes: 0,
        exercises: [],
        reason: [...reason, ...cut],
        breakdown,
      },
    ];
  });

  if (items.length === 0) {
    return makeBlock(kind, [], [`o bloco de ${ceiling} min não comporta nenhum ${names[0]}`]);
  }
  const left = total - placed;
  return makeBlock(kind, items, [
    `${plural(placed, ...names)} em ${plural(new Set(items.map((i) => i.skillId)).size, 'Ofício', 'Ofícios')}`,
    ...(left > 0 ? [`${plural(left, ...names)} de fora, pelo tempo do bloco`] : []),
  ]);
}

// Cópia de verdade: mexer na sessão não pode mexer nos números do Gregor.
const copyParams = () => JSON.parse(JSON.stringify({ ...params })) as Record<string, ParamValue>;

// Os vencidos de hoje sem os itens da lista do bloco 2, que já os traz.
const withoutDue = (queues: readonly SkillQueue[], used: ReadonlySet<ULID>): SkillQueue[] =>
  queues.map((queue) => ({
    ...queue,
    dueExercises: queue.dueExercises.filter(({ itemId }) => !used.has(itemId)),
  }));

/**
 * Monta a sessão do dia. `rng`, com semente, só muda a ordem dos itens dentro de um
 * Ofício: nunca quais entram, nem a ordem dos Ofícios.
 */
export function planSession(state: StateSnapshot, mode: SessionMode, rng?: Rng): DaySession {
  const ceilings = mode === 'completa' ? params.BLOCK_MINUTES_FULL : params.BLOCK_MINUTES_SHORT;
  const queues = buildQueues(state);

  // O bloco 2 vem primeiro na conta: a revisão começa pelos pré-requisitos dele.
  // Item da lista do bloco 2 não se repete nos blocos 1 e 3.
  const { study: newMaterial, waiting } = planNewMaterial(state, ceilings.materia_nova, rng);
  const planned = new Set(
    newMaterial.flatMap((entry) => entry.exercises.map(({ itemId }) => itemId)),
  );
  const review = planPractice(
    orderReview(
      withoutDue(queues, planned),
      newMaterial.map((entry) => entry.skill),
    ),
    {
      kind: 'revisao_previa',
      ceiling: ceilings.revisao_previa,
      minutesEach: params.MIN_PER_MINI,
      names: ['exercício', 'exercícios'],
      empty: 'nenhum exercício com revisão vencida hoje',
    },
    rng,
  );
  const reinforcement = planPractice(
    orderReinforcement(
      queues,
      new Set([...planned, ...review.items.flatMap((item) => item.itemIds)]),
    ),
    {
      kind: 'reforco',
      ceiling: ceilings.reforco,
      minutesEach: params.MIN_PER_MINI,
      names: ['exercício', 'exercícios'],
      empty: 'nenhum ponto fraco para reforçar hoje',
    },
    rng,
  );
  // Vencidos antes, depois os novos: o corte pelo teto tira os novos primeiro.
  const cardEntries = [
    ...orderCards(queues),
    ...orderNewCards(
      state,
      newMaterial.map((entry) => entry.skill),
      waiting,
    ),
  ];
  const cards = planPractice(
    cardEntries,
    {
      kind: 'cartoes',
      ceiling: ceilings.cartoes,
      minutesEach: params.MIN_PER_CARD,
      names: ['cartão', 'cartões'],
      empty: isNewUser(state)
        ? 'nenhum cartão vencido; cartões novos aparecem depois da primeira resposta'
        : 'nenhum cartão vencido nem novo hoje',
    },
    rng,
  );
  const study = makeBlock(
    'materia_nova',
    newMaterial.map(({ skill, minutes, learnMinutes, exercises, reason, breakdown }) => ({
      skillId: skill.id,
      itemIds: exercises.map(({ itemId }) => itemId),
      minutes,
      learnMinutes,
      exercises,
      reason,
      breakdown,
    })),
    studyReason(newMaterial.length, waiting.length),
  );

  const blocks = [review, study, reinforcement, cards];
  const active = blocks.filter((block) => !block.skipped);
  const minutes = active.reduce((sum, block) => sum + block.minutes, 0);
  return {
    generatedAt: state.now,
    mode,
    blocks,
    waiting,
    reason:
      active.length === 0
        ? ['nada a estudar agora']
        : [`${minutes} min em ${plural(active.length, 'bloco', 'blocos')}`],
    params: copyParams(),
  };
}

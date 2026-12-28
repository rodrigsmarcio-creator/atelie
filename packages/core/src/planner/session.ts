import { attemptDays, calendarDays, touchesDay } from '../calendar';
import { provenDimensions } from '../mastery/mastery';
import * as params from '../params';
import type {
  BlockKind,
  CustomPlan,
  DaySession,
  ParamValue,
  Rng,
  SessionBlock,
  SessionItem,
  SessionMode,
  PlannedExercise,
  PlanNotice,
  SkillState,
  StateSnapshot,
  StudyPlan,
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
  type RankedPractice,
  type RankedSkill,
} from './order';
import { fixationOf, orderFixation, type Fixation, type FixationState } from './fixation';
import { orderNewCards } from './new-cards';
import {
  customNotices,
  customPlanOf,
  normalizePlan,
  subjectNoticesOf,
  type NormalizedPlan,
} from './custom-plan';
import { recommendedPlanOf } from './plan';
import { buildQueues, type SkillQueue } from './queue';
import { shuffled } from './shuffle';
import { FLUENCY_PER_DAY, fluencyDoneToday, studyList } from './study-list';
import {
  byWeight,
  fillSlices,
  splitByWeight,
  type PlacedSkill,
  type SplitSubject,
  type SubjectSlice,
} from './split';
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

type StudyEntry = RankedSkill & {
  minutes: number;
  learnMinutes: number;
  exercises: PlannedExercise[];
};

// Ofícios com alguma tentativa antes de hoje, pelo dia da tentativa no fuso (D-126).
function triedBeforeToday(state: StateSnapshot): ReadonlySet<ULID> {
  const today = calendarDays(state.timezone)(state.now);
  const dayOf = attemptDays(state.timezone);
  return new Set(
    state.attempts.filter((attempt) => dayOf(attempt) < today).map((attempt) => attempt.skillId),
  );
}

/**
 * A fase Aprender (D-052, D-094): leitura antes da prova, no Ofício sem nenhuma tentativa
 * antes de hoje. No dia da primeira tentativa ela continua contada, para o plano refeito
 * (D-099) não dar à lista os minutos da leitura já feita (D-122). Sai de dentro dos minutos
 * do Ofício, no máximo a metade deles, para sobrar prática.
 */
function planLearning(
  hasStudy: boolean,
  triedBefore: boolean,
  triedToday: boolean,
  minutes: number,
): { learnMinutes: number; reason: string[] } {
  if (triedBefore) return { learnMinutes: 0, reason: [] };
  if (!hasStudy) {
    return { learnMinutes: 0, reason: ['sem fase Aprender: o Ofício não tem texto de estudo'] };
  }
  const learnMinutes = Math.min(params.LEARN_MINUTES, Math.floor(minutes * params.LEARN_MAX_SHARE));
  return {
    learnMinutes,
    reason: [
      learnMinutes === 0
        ? 'sem fase Aprender: o tempo é curto demais'
        : triedToday
          ? `fase Aprender: ${learnMinutes} min de leitura, contados no dia da primeira resposta`
          : `fase Aprender: ${learnMinutes} min de leitura antes da prova`,
    ],
  };
}

/**
 * A leitura do plano personalizado (D-128): os minutos de leitura que o aluno escolheu vão para
 * os Ofícios do bloco 2 com texto, já começados ou não, pelos minutos de cada um. A leitura de
 * um Ofício nunca passa dos minutos dele; o que não couber fica nos exercícios.
 */
function readingShares(placed: readonly PlacedSkill[], reading: number): Map<ULID, number> {
  const withText = placed.filter((entry) => entry.skill.hasStudy);
  const room = withText.reduce((sum, entry) => sum + entry.minutes, 0);
  const shares = byWeight(
    withText.map((entry) => entry.minutes),
    Math.min(reading, room),
  );
  return new Map(
    withText.map((entry, i) => [entry.skill.id, Math.min(entry.minutes, shares[i] ?? 0)]),
  );
}

function chosenLearning(
  hasStudy: boolean,
  triedBefore: boolean,
  triedToday: boolean,
  learnMinutes: number,
): { learnMinutes: number; reason: string[] } {
  if (!hasStudy) {
    return {
      learnMinutes: 0,
      reason: triedBefore ? [] : ['sem fase Aprender: o Ofício não tem texto de estudo'],
    };
  }
  if (learnMinutes === 0) {
    return {
      learnMinutes: 0,
      reason: triedBefore ? [] : ['sem fase Aprender: 0 min de leitura no plano escolhido'],
    };
  }
  return {
    learnMinutes,
    reason: [
      triedBefore
        ? `releitura: ${learnMinutes} min de leitura escolhidos`
        : triedToday
          ? `fase Aprender: ${learnMinutes} min de leitura escolhidos, contados no dia da primeira resposta`
          : `fase Aprender: ${learnMinutes} min de leitura escolhidos, antes da prova`,
    ],
  };
}

// Dias de calendário do fuso com alguma tentativa, antes de hoje: a vez do rodízio (D-123).
// O dia é o da tentativa (D-126).
function studyDaysBefore(state: StateSnapshot): number {
  const today = calendarDays(state.timezone)(state.now);
  const dayOf = attemptDays(state.timezone);
  return new Set(state.attempts.map(dayOf).filter((day) => day < today)).size;
}

/**
 * As matérias que concorrem ao bloco 2: as que têm Ofício candidato, aguardando ou não. Pronta
 * é a que tem um que não aguarda. Começou hoje a que tem hoje, até `now`, uma resposta de
 * exercício num Ofício candidato dela, já feito antes ou não; é de hoje a resposta contada hoje
 * ou enviada hoje (`touchesDay`, D-126).
 */
function subjectsToSplit(
  state: StateSnapshot,
  checked: readonly { skill: SkillState; waiting: WaitingSkill | null }[],
): SplitSubject[] {
  const today = calendarDays(state.timezone)(state.now);
  const isOn = touchesDay(state.timezone);
  const subjectOf = new Map(checked.map(({ skill }) => [skill.id, skill.subjectId]));
  const started = new Set(
    state.attempts
      .filter((a) => a.kind === 'exercicio' && a.at <= state.now && isOn(a, today))
      .flatMap((attempt) => subjectOf.get(attempt.skillId) ?? []),
  );
  const ids = [...new Set(checked.map(({ skill }) => skill.subjectId))];
  return ids.map((subjectId) => ({
    subjectId,
    weight: state.subjects.find((subject) => subject.id === subjectId)?.weight ?? 0,
    ready: checked.some(({ skill, waiting }) => skill.subjectId === subjectId && waiting === null),
    startedToday: started.has(subjectId),
  }));
}

/**
 * O motivo do bloco para as matérias que ficaram de fora hoje, sem nenhum Ofício no bloco.
 * O Gregor não recebe o nome da matéria: ela é dita pelo primeiro Ofício dela na ordem.
 */
function restingReason(
  slices: readonly SubjectSlice[],
  placed: readonly RankedSkill[],
  named: readonly RankedSkill[],
  waiting: readonly WaitingSkill[],
): string[] {
  const inBlock = new Set(placed.map(({ skill }) => skill.subjectId));
  return slices.flatMap((slice) => {
    if (slice.minutes > 0 || inBlock.has(slice.subjectId)) return [];
    const skills = named.filter(({ skill }) => skill.subjectId === slice.subjectId);
    const first = skills[0];
    if (first === undefined) return [];
    const aside = skills.filter(({ skill }) => waiting.some((w) => w.skillId === skill.id)).length;
    const count = aside > 0 && aside === skills.length ? ` (${aside} aguardando)` : '';
    return slice.reason.map((line) => `matéria de "${first.skill.name}"${count}: ${line}`);
  });
}

// As matérias do plano personalizado (D-128); sem matérias escolhidas, todas as ativas.
const scopeOf =
  (custom: NormalizedPlan | null) =>
  (skill: SkillState): boolean =>
    !custom?.scope || custom.scope.some((entry) => entry.subjectId === skill.subjectId);

/**
 * O bloco 2: os candidatos aguardando (D-119) saem antes da ordem, e o próximo entra no
 * lugar. Quem fica com uma dimensão parada leva a linha dela no motivo. O tempo é dividido
 * pelo peso das matérias e cada uma recebe o Ofício dela (D-123). Cada Ofício leva a lista de
 * exercícios (D-122) nos minutos que sobram da fase Aprender.
 */
function planNewMaterial(
  state: StateSnapshot,
  ceiling: number,
  rng: Rng | undefined,
  custom: NormalizedPlan | null,
  fixation: readonly FixationState[],
): { study: StudyEntry[]; waiting: WaitingSkill[]; resting: string[]; slices: SubjectSlice[] } {
  const inScope = scopeOf(custom);
  const checked = newMaterialCandidates(state)
    .filter(inScope)
    .map((skill) => ({
      skill,
      ...checkWaiting(skill, state),
    }));
  const byId = new Map(checked.map((entry) => [entry.skill.id, entry]));
  const orderOf = (isWaiting: boolean) =>
    orderNewMaterial(
      checked.filter((entry) => (entry.waiting !== null) === isWaiting).map(({ skill }) => skill),
      state,
    );
  const waitingOrder = orderOf(true);
  const waiting = waitingOrder.flatMap(({ skill }) => byId.get(skill.id)?.waiting ?? []);
  const ordered = orderOf(false).map((entry) => ({
    ...entry,
    reason: [...entry.reason, ...(byId.get(entry.skill.id)?.notes ?? [])],
  }));
  // No plano personalizado com matérias escolhidas, todas entram, sem rodízio; com minutos por
  // matéria, eles são o peso da divisão (D-128). O peso do estado continua na ordem.
  const chosen = custom?.subjectMinutes ?? null;
  const toSplit = subjectsToSplit(state, checked).map((subject) =>
    chosen === null ? subject : { ...subject, weight: chosen.get(subject.subjectId) ?? 0 },
  );
  const slices = splitByWeight(
    toSplit,
    ceiling,
    studyDaysBefore(state),
    custom?.scope ? { rotation: false, chosen: chosen !== null } : {},
  );
  const placed = fillSlices(slices, ordered);
  const triedBefore = triedBeforeToday(state);
  const tried = new Set(state.attempts.map((attempt) => attempt.skillId));
  const reading = custom === null ? null : readingShares(placed, custom.methods.leitura.minutes);

  const study = placed.map((entry) => {
    const { minutes } = entry;
    const needed = entry.skill.estimatedMinutes;
    const partial = minutes < needed ? [`estudo parcial: ${minutes} de ${needed} min`] : [];
    const learning =
      reading === null
        ? planLearning(
            entry.skill.hasStudy,
            triedBefore.has(entry.skill.id),
            tried.has(entry.skill.id),
            minutes,
          )
        : chosenLearning(
            entry.skill.hasStudy,
            triedBefore.has(entry.skill.id),
            tried.has(entry.skill.id),
            reading.get(entry.skill.id) ?? 0,
          );
    const list = studyList(entry.skill, state, minutes - learning.learnMinutes, rng, fixation);
    return {
      ...entry,
      learnMinutes: learning.learnMinutes,
      exercises: list.exercises,
      reason: [...entry.reason, ...partial, ...learning.reason, ...list.reason],
    };
  });
  return {
    study,
    waiting,
    resting: restingReason(slices, placed, [...ordered, ...waitingOrder], waiting),
    slices,
  };
}

function studyReason(studied: number, waiting: number, resting: readonly string[]): string[] {
  const aside =
    waiting > 0
      ? [`${plural(waiting, 'Ofício aguardando', 'Ofícios aguardando')}, fora do bloco`]
      : [];
  if (studied > 0) {
    return [`${plural(studied, 'Ofício', 'Ofícios')} para estudar`, ...aside, ...resting];
  }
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

/**
 * Os itens de Fluência que passariam do teto do dia (D-122), entre os `candidates` de um bloco,
 * na ordem dele: para cada Ofício que ainda não provou a Fluência, cabem `FLUENCY_PER_DAY`
 * menos o feito hoje e o que os blocos anteriores (`ahead`) já trazem. O resto volta amanhã:
 * mais um tiraria da janela de 10 o mínimo de outro dia e impediria a prova.
 */
function overFluencyCap(
  state: StateSnapshot,
  ahead: ReadonlySet<ULID>,
  candidates: readonly ULID[],
): Set<ULID> {
  const open = new Set(
    state.skills
      .filter((skill) => !provenDimensions(skill).includes('fluencia'))
      .map((skill) => skill.id),
  );
  const skillOf = new Map(
    state.memory
      .filter((item) => item.dimension === 'fluencia' && open.has(item.skillId))
      .map((item) => [item.itemId, item.skillId]),
  );
  const room = new Map<ULID, number>();
  const roomOf = (skillId: ULID) =>
    room.get(skillId) ??
    FLUENCY_PER_DAY -
      fluencyDoneToday(skillId, state) -
      [...ahead].filter((id) => skillOf.get(id) === skillId).length;
  const held = new Set<ULID>();
  for (const id of candidates) {
    const skillId = skillOf.get(id);
    if (skillId === undefined || held.has(id)) continue;
    const left = roomOf(skillId);
    if (left > 0) room.set(skillId, left - 1);
    else {
      room.set(skillId, left);
      held.add(id);
    }
  }
  return held;
}

// O motivo do bloco para os itens de Fluência que o teto do dia tirou dele, por Ofício.
function heldReason(state: StateSnapshot, held: readonly ULID[]): string[] {
  return state.skills.flatMap((skill) => {
    const count = new Set(
      held.filter((id) =>
        state.memory.some((item) => item.itemId === id && item.skillId === skill.id),
      ),
    ).size;
    return count === 0
      ? []
      : [
          `${skill.name}: ${plural(count, 'exercício', 'exercícios')} de Fluência para amanhã, pelo teto de ${FLUENCY_PER_DAY} por dia`,
        ];
  });
}

const NO_WEAK = 'nenhum ponto fraco para reforçar hoje';

const withReason = (block: SessionBlock, lines: string[]): SessionBlock =>
  lines.length === 0 ? block : { ...block, reason: [...block.reason, ...lines] };

// Cópia de verdade: mexer na sessão não pode mexer nos números do Gregor.
const copyParams = () => JSON.parse(JSON.stringify({ ...params })) as Record<string, ParamValue>;

// Os vencidos de hoje sem os itens da lista do bloco 2, que já os traz.
const withoutDue = (queues: readonly SkillQueue[], used: ReadonlySet<ULID>): SkillQueue[] =>
  queues.map((queue) => ({
    ...queue,
    dueExercises: queue.dueExercises.filter(({ itemId }) => !used.has(itemId)),
  }));

type Ceilings = Readonly<Record<BlockKind, number>>;

interface Built {
  blocks: SessionBlock[];
  waiting: WaitingSkill[];
  slices: SubjectSlice[];
  reviewLeft: number; // exercícios vencidos que ficaram fora dos blocos 1 e 3, pelos tetos deles
}

/**
 * Os 4 blocos. Sem `custom`, os tetos são os do modo. No plano personalizado (D-128), os tetos
 * vêm dos métodos escolhidos e só as matérias escolhidas entram (a revisão pré-matéria também
 * traz os pré-requisitos diretos do bloco 2, de qualquer matéria). Os minutos de revisões vão
 * primeiro ao bloco 1, até onde as vencidas precisam, e o bloco 3 fica com o resto (D-129).
 */
function buildSession(
  state: StateSnapshot,
  ceilings: Ceilings,
  custom: NormalizedPlan | null,
  rng: Rng | undefined,
  // O reforço e a fixação saem do histórico uma vez por `planSession` (D-130), mesmo quando o
  // plano personalizado refaz os blocos várias vezes.
  fixation: Fixation,
): Built {
  const inScope = scopeOf(custom);
  const allQueues = buildQueues(state, fixation.states);
  const queues = allQueues.filter((queue) => inScope(queue.skill));

  // O bloco 2 vem primeiro na conta: a revisão começa pelos pré-requisitos dele.
  // Item da lista do bloco 2 não se repete nos blocos 1 e 3.
  const {
    study: newMaterial,
    waiting,
    resting,
    slices,
  } = planNewMaterial(state, ceilings.materia_nova, rng, custom, fixation.states);
  const planned = new Set(
    newMaterial.flatMap((entry) => entry.exercises.map(({ itemId }) => itemId)),
  );
  const reviewQueues = allQueues.filter(
    (queue) =>
      inScope(queue.skill) ||
      newMaterial.some((entry) => entry.skill.prereqIds.includes(queue.skill.id)),
  );
  // A Fluência no teto do dia não volta pelos blocos 1 e 3 (D-122).
  const dueHeld = overFluencyCap(
    state,
    planned,
    reviewQueues
      .flatMap((queue) => queue.dueExercises.map(({ itemId }) => itemId))
      .filter((id) => !planned.has(id)),
  );
  const reviewOrder = orderReview(
    withoutDue(reviewQueues, new Set([...planned, ...dueHeld])),
    newMaterial.map((entry) => entry.skill),
  );
  const review = withReason(
    planPractice(
      reviewOrder,
      {
        kind: 'revisao_previa',
        ceiling: ceilings.revisao_previa,
        minutesEach: params.MIN_PER_MINI,
        names: ['exercício', 'exercícios'],
        empty: 'nenhum exercício com revisão vencida hoje',
      },
      rng,
    ),
    heldReason(state, [...dueHeld]),
  );
  const used = new Set([...planned, ...review.items.flatMap((item) => item.itemIds)]);
  // Na ordem do reforço: só Ofício com erro recente ou "precisa revisar", errados antes.
  const weak = new Set(
    queues
      .filter((queue) => queue.recentErrors > 0 || queue.needsReview)
      .flatMap((queue) => [...queue.wrongItems, ...queue.dueExercises.map(({ itemId }) => itemId)])
      .filter((id) => !used.has(id)),
  );
  const weakHeld = overFluencyCap(state, used, [...weak]);
  // As revisões do plano personalizado são uma só: o bloco 3 fica com o que o bloco 1 não usou.
  const reviews = custom?.methods.revisoes.minutes ?? null;
  const reinforcementCeiling = reviews === null ? ceilings.reforco : reviews - review.minutes;
  const reinforcementBlock = planPractice(
    orderReinforcement(queues, new Set([...used, ...weakHeld])),
    {
      kind: 'reforco',
      ceiling: reinforcementCeiling,
      minutesEach: params.MIN_PER_MINI,
      names: ['exercício', 'exercícios'],
      empty: NO_WEAK,
    },
    rng,
  );
  // No plano personalizado, o motivo diz quantos minutos de revisões sobraram das vencidas.
  const afterReview = (block: SessionBlock): SessionBlock => {
    if (reviews === null || review.minutes === 0 || block.reason[0] === NO_WEAK) return block;
    return reinforcementCeiling === 0
      ? makeBlock(
          'reforco',
          [],
          [`os ${reviews} min de revisões ficaram com as revisões vencidas do bloco 1`],
        )
      : withReason(block, [
          `${reinforcementCeiling} dos ${reviews} min de revisões, os que as vencidas do bloco 1 não usaram`,
        ]);
  };
  // Vencidos que nem o bloco 1 nem o reforço trazem hoje (D-150).
  const inReinforcement = new Set(reinforcementBlock.items.flatMap((item) => item.itemIds));
  const reviewLeft = reviewOrder
    .flatMap(({ itemIds }) => itemIds)
    .filter((id) => !used.has(id) && !inReinforcement.has(id)).length;
  const reinforcement = withReason(
    afterReview(reinforcementBlock),
    // O vencido que o teto já tirou do bloco 1 tem o motivo lá.
    heldReason(
      state,
      [...weakHeld].filter((id) => !dueHeld.has(id)),
    ),
  );
  // Os testes de fixação das matérias da sessão, sem o que os blocos 1 a 3 já trazem; o de
  // Fluência no teto do dia fica para amanhã (D-122, D-130).
  const taken = new Set([...used, ...reinforcement.items.flatMap((item) => item.itemIds)]);
  const scoped = fixation.states.filter((entry) =>
    queues.some((queue) => queue.skill.id === entry.skillId),
  );
  const testHeld = overFluencyCap(
    state,
    taken,
    orderFixation(state, scoped, taken).flatMap((entry) => entry.itemIds),
  );
  // Fixação, vencidos, novos: o corte pelo teto tira os novos primeiro e a fixação por último.
  const cardEntries = [
    ...orderFixation(state, scoped, new Set([...taken, ...testHeld])),
    ...orderCards(queues),
    ...orderNewCards(
      state,
      newMaterial.map((entry) => entry.skill),
      waiting,
      inScope,
    ),
  ];
  const cardsBlock = planPractice(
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
  const fixedToday = fixation.fixedToday.filter((itemId) =>
    queues.some((queue) =>
      state.memory.some((i) => i.itemId === itemId && i.skillId === queue.skill.id),
    ),
  ).length;
  const cards = withReason(cardsBlock, [
    ...heldReason(state, [...testHeld]),
    ...(fixedToday > 0
      ? [`${plural(fixedToday, 'exercício fixado', 'exercícios fixados')} hoje`]
      : []),
  ]);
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
    studyReason(newMaterial.length, waiting.length, resting),
  );

  if (custom === null) {
    return { blocks: [review, study, reinforcement, cards], waiting, slices, reviewLeft };
  }
  // Método com 0 min no plano escolhido: o bloco é pulado com o motivo.
  const outside = (block: SessionBlock, chosen: number, method: string): SessionBlock =>
    chosen > 0 ? block : makeBlock(block.kind, [], [`fora do plano escolhido: 0 min de ${method}`]);
  return {
    blocks: [
      outside(review, reviews ?? 0, 'revisões'),
      outside(study, ceilings.materia_nova, 'leitura e exercícios'),
      outside(reinforcement, reviews ?? 0, 'revisões'),
      outside(cards, ceilings.cartoes, 'cartões'),
    ],
    waiting,
    slices,
    reviewLeft,
  };
}

function daySession(
  state: StateSnapshot,
  mode: SessionMode,
  { blocks, waiting }: Built,
  plan: StudyPlan,
  notices: PlanNotice[],
): DaySession {
  const active = blocks.filter((block) => !block.skipped);
  const minutes = active.reduce((sum, block) => sum + block.minutes, 0);
  return {
    generatedAt: state.now,
    mode,
    blocks,
    waiting,
    plan,
    notices,
    reason:
      active.length === 0
        ? ['nada a estudar agora']
        : [`${minutes} min em ${plural(active.length, 'bloco', 'blocos')}`],
    params: copyParams(),
  };
}

interface ReviewShift {
  ceilings: Ceilings;
  fromSpare: number; // minutos que sobravam nos blocos 3 e 4
  fromStudySpare: number; // minutos que o bloco 2 não usou
  fromNew: number; // minutos tirados da matéria nova, depois dos que o bloco 2 não usou
  left: number; // vencidos que não cabiam nos blocos 1 e 3
}

/**
 * A fila de revisões (D-150, ATL-239): quando sobram exercícios vencidos fora dos blocos 1 e 3,
 * o bloco 1 ganha primeiro o tempo que os blocos 3 e 4 não usaram e, se ainda faltar, até
 * `maxFromNew` minutos do bloco 2: os que ele não usou e, depois, os da matéria nova, sem descer
 * o teto abaixo do mínimo das matérias que entraram hoje. Os blocos 3 e 4 ficam com o que já
 * usavam: a sessão não passa do total do modo. `null` quando não sobra vencido.
 */
function reviewShift(base: Ceilings, probe: Built, maxFromNew: number): ReviewShift | null {
  const [review, study, reinforcement, cards] = probe.blocks;
  if (
    review === undefined ||
    study === undefined ||
    reinforcement === undefined ||
    cards === undefined
  ) {
    return null;
  }
  // O minuto que o bloco 1 não usou (o teto ímpar não fecha em exercícios de 2 min) já conta.
  const idle = base.revisao_previa - review.minutes;
  const need = Math.max(0, probe.reviewLeft * params.MIN_PER_MINI - idle);
  if (need === 0) return null;
  // Os blocos 3 e 4 nunca passam do teto: a sobra não é negativa.
  const spare = Math.floor(base.reforco - reinforcement.minutes + (base.cartoes - cards.minutes));
  const fromSpare = Math.min(need, spare);
  // Do bloco 2, até `maxFromNew` e sem descer o teto abaixo do mínimo das matérias que entraram
  // hoje: primeiro o que ele não usou, depois a matéria nova. `recommendedSession` ainda confere
  // que o bloco 2 ficou com as mesmas matérias.
  const entered = probe.slices.filter((slice) => slice.minutes > 0).length;
  const floor = base.materia_nova - entered * params.SUBJECT_MIN_MINUTES;
  const fromBlock2 = Math.max(0, Math.min(need - fromSpare, maxFromNew, floor));
  const fromStudySpare = Math.min(fromBlock2, base.materia_nova - study.minutes);
  const fromNew = fromBlock2 - fromStudySpare;
  const gain = fromStudySpare + fromSpare + fromNew;
  if (gain === 0) return null;
  return {
    ceilings: {
      revisao_previa: base.revisao_previa + gain,
      materia_nova: base.materia_nova - fromStudySpare - fromNew,
      reforco: reinforcement.minutes,
      cartoes: cards.minutes,
    },
    fromStudySpare,
    fromSpare,
    fromNew,
    left: probe.reviewLeft,
  };
}

// O motivo diz quando a regra da fila de revisões agiu, e de onde vieram os minutos.
function withReviewReasons(
  built: Built,
  { ceilings, fromStudySpare, fromSpare, fromNew, left }: ReviewShift,
  base: Ceilings,
): Built {
  const [review, study, reinforcement, cards] = built.blocks;
  if (
    review === undefined ||
    study === undefined ||
    reinforcement === undefined ||
    cards === undefined
  ) {
    return built;
  }
  // O bloco que ficou com 0 min e tinha o que fazer diz para onde foi o tempo, em vez de
  // "bloco de 0 min"; o que não tinha nada mantém esse motivo.
  const ceded = (block: SessionBlock, kind: 'reforco' | 'cartoes'): SessionBlock =>
    block.skipped && ceilings[kind] === 0 && block.reason[0]?.startsWith('o bloco de 0 min')
      ? makeBlock(
          kind,
          [],
          [
            base[kind] === 1
              ? 'o 1 min do bloco foi para a fila de revisões do bloco 1'
              : `os ${base[kind]} min do bloco foram para a fila de revisões do bloco 1`,
          ],
        )
      : block;
  const lines = [
    `fila de revisões: ${plural(left, 'exercício vencido não cabia', 'exercícios vencidos não cabiam')} nos blocos 1 e 3`,
    ...(fromSpare > 0 ? [`+${fromSpare} min que sobravam nos blocos 3 e 4`] : []),
    ...(fromStudySpare > 0 ? [`+${fromStudySpare} min que o bloco 2 não usou`] : []),
    ...(fromNew > 0 ? [`+${fromNew} min da matéria nova`] : []),
  ];
  return {
    ...built,
    blocks: [
      withReason(review, lines),
      fromStudySpare + fromNew > 0
        ? withReason(study, [`${fromStudySpare + fromNew} min para a fila de revisões do bloco 1`])
        : study,
      ceded(reinforcement, 'reforco'),
      ceded(cards, 'cartoes'),
    ],
  };
}

// As mesmas matérias entram no bloco 2, na mesma ordem e pela mesma razão.
const sameSlices = (a: readonly SubjectSlice[], b: readonly SubjectSlice[]): boolean => {
  const entering = (slices: readonly SubjectSlice[]) =>
    slices
      .filter((slice) => slice.minutes > 0)
      .map((slice) => `${slice.subjectId}:${slice.rotation}`)
      .join(',');
  return entering(a) === entering(b);
};

// A sessão do modo, com o plano recomendado lido dela (D-127).
function recommendedSession(
  state: StateSnapshot,
  mode: SessionMode,
  rng?: Rng,
  fixation: Fixation = fixationOf(state),
): DaySession {
  const base = mode === 'completa' ? params.BLOCK_MINUTES_FULL : params.BLOCK_MINUTES_SHORT;
  const probe = buildSession(state, base, null, rng, fixation);
  const withShift = (shift: ReviewShift) =>
    withReviewReasons(buildSession(state, shift.ceilings, null, rng, fixation), shift, base);
  const shift = reviewShift(base, probe, params.REVIEW_FROM_NEW_MAX[mode]);
  let built = shift === null ? probe : withShift(shift);
  // Com o teto menor, o rodízio pode trocar quem entra no bloco 2: então a fila fica só com a
  // sobra dos blocos 3 e 4, e o bloco 2 segue igual (D-150).
  if (shift !== null && !sameSlices(probe.slices, built.slices)) {
    const spareOnly = reviewShift(base, probe, 0);
    built = spareOnly === null ? probe : withShift(spareOnly);
  }
  return daySession(
    state,
    mode,
    built,
    recommendedPlanOf(state, mode, built.blocks, built.slices),
    [],
  );
}

/**
 * Os tetos do plano personalizado (D-128, D-129): leitura + exercícios no bloco 2; todos os
 * minutos de revisões no bloco 1, que usa só o que as vencidas precisam (o bloco 3 fica com o
 * resto, em `buildSession`); cartões no bloco 4.
 */
const customCeilings = ({ methods }: NormalizedPlan): Ceilings => ({
  revisao_previa: methods.revisoes.minutes,
  materia_nova: methods.leitura.minutes + methods.exercicios.minutes,
  reforco: 0,
  cartoes: methods.cartoes.minutes,
});

/**
 * O plano personalizado (D-128): normalizado contra o recomendado do mesmo modo, que é montado
 * sem `rng`. Igual ao recomendado, é a sessão do modo. Senão, a sessão dentro do plano, com os
 * avisos do que ficou de fora.
 */
function customSession(state: StateSnapshot, custom: CustomPlan, rng?: Rng): DaySession {
  const mode: SessionMode = custom.mode === 'curta' ? 'curta' : 'completa';
  const fixation = fixationOf(state);
  const base = recommendedSession(state, mode, undefined, fixation);
  const plan = normalizePlan(state, custom, mode, base.plan);
  if (plan.sameAsRecommended) {
    // A matéria escolhida que saiu (arquivada, inexistente...) ainda avisa (D-138).
    return { ...recommendedSession(state, mode, rng, fixation), notices: subjectNoticesOf(plan) };
  }

  const built = buildSession(state, customCeilings(plan), plan, rng, fixation);
  const session = daySession(state, mode, built, customPlanOf(state, plan, built), []);
  // Os avisos refazem os blocos com outros minutos de um método para dizer com quantos tudo entra.
  // Sem `rng`: ele só muda a ordem dentro de um Ofício, nunca quem entra.
  const rebuild = (method: 'revisoes' | 'cartoes', minutes: number): SessionBlock[] => {
    const changed: NormalizedPlan = {
      ...plan,
      methods: { ...plan.methods, [method]: { ...plan.methods[method], minutes } },
    };
    return buildSession(state, customCeilings(changed), changed, undefined, fixation).blocks;
  };
  return {
    ...session,
    notices: customNotices(state, plan, base, session, built.slices, rebuild),
  };
}

/**
 * Monta a sessão do dia: a do modo (`'completa'` ou `'curta'`) ou a do plano que o aluno montou
 * (`CustomPlan`, D-128). `rng`, com semente, só muda a ordem dos itens dentro de um Ofício:
 * nunca quais entram, nem a ordem dos Ofícios.
 */
export function planSession(
  state: StateSnapshot,
  plan: SessionMode | CustomPlan,
  rng?: Rng,
): DaySession {
  return typeof plan === 'string'
    ? recommendedSession(state, plan, rng)
    : customSession(state, plan, rng);
}

/**
 * O plano recomendado do modo, como escolhas editáveis (D-117, D-127): os minutos reais da
 * sessão do modo, por matéria e por método, cada um com o motivo.
 */
export function recommendPlan(state: StateSnapshot, mode: SessionMode): StudyPlan {
  return recommendedSession(state, mode).plan;
}

/** A lista de exercícios de um Ofício aberto pela Fila de hoje (ATL-242, D-142, D-147). */
export interface SkillExercises {
  skillId: ULID;
  inSession: boolean; // está no bloco 2 da sessão: a mesma lista dela
  minutes: number; // do Ofício hoje: a fatia do bloco 2 ou, fora dele, `estimatedMinutes`
  learnMinutes: number; // a fase Aprender, dentro de `minutes`
  exercises: PlannedExercise[];
  reason: string[];
}

/**
 * Os exercícios de um Ofício, para a tela abrir qualquer um (ATL-232). No bloco 2 de `session`,
 * a lista dele, igual à sessão. Fora dele, a mesma regra com os minutos do Ofício (D-142) e a
 * fase Aprender do bloco 2, sem os itens que os outros blocos da sessão já trazem e com o teto
 * de Fluência do dia contando esses itens (D-122): a lista não repete nem empurra o 7º de
 * Fluência. `session` é a de hoje, do mesmo `state`; quem chama confere se o Ofício existe e
 * está disponível. A lista muda a cada resposta: a tela pede de novo.
 */
export function skillExercises(
  state: StateSnapshot,
  skill: SkillState,
  session: DaySession,
): SkillExercises {
  const planned = session.blocks
    .find((block) => block.kind === 'materia_nova')
    ?.items.find((item) => item.skillId === skill.id);
  if (planned !== undefined) {
    return {
      skillId: skill.id,
      inSession: true,
      minutes: planned.minutes,
      learnMinutes: planned.learnMinutes,
      exercises: planned.exercises,
      reason: ['no bloco 2 de hoje: a lista da sessão', ...planned.reason],
    };
  }

  const minutes = skill.estimatedMinutes;
  const tried = state.attempts.some((attempt) => attempt.skillId === skill.id);
  const learning = planLearning(
    skill.hasStudy,
    triedBeforeToday(state).has(skill.id),
    tried,
    minutes,
  );
  const list = studyList(skill, state, minutes - learning.learnMinutes);
  const used = new Set(session.blocks.flatMap((block) => block.items.flatMap((i) => i.itemIds)));
  const free = list.exercises.filter((exercise) => !used.has(exercise.itemId));
  const held = overFluencyCap(
    state,
    used,
    free.map((exercise) => exercise.itemId),
  );
  const repeated = list.exercises.length - free.length;
  return {
    skillId: skill.id,
    inSession: false,
    minutes,
    learnMinutes: learning.learnMinutes,
    exercises: free.filter((exercise) => !held.has(exercise.itemId)),
    reason: [
      `fora do bloco 2 de hoje: ${minutes} min, o tempo estimado do Ofício`,
      ...learning.reason,
      ...list.reason,
      ...(repeated > 0
        ? [`${plural(repeated, 'exercício já está', 'exercícios já estão')} em outro bloco de hoje`]
        : []),
      ...heldReason(state, [...held]),
    ],
  };
}

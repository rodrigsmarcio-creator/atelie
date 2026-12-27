import { attemptDays, calendarDays, touchesDay } from '../calendar';
import { DIMENSION_NAMES, provenDimensions } from '../mastery/mastery';
import { EXPLANATIONS_PER_DAY, FLUENCY_MIN_PER_DAY, FLUENCY_WINDOW, ITEM_MINUTES } from '../params';
import type {
  Attempt,
  ItemDimension,
  MemoryItem,
  PlannedExercise,
  ProofKind,
  Rng,
  SkillState,
  StateSnapshot,
  ULID,
} from '../types';
import { fixationHeld, fixationStates, type FixationState } from './fixation';
import { plural } from './order';
import { buildQueues, compareText, settledToday } from './queue';
import { problemRound } from './round';
import { shuffled } from './shuffle';
import { missingDimensions, stalledDimensions } from './waiting';

// A lista de exercícios de um Ofício do bloco 2 (docs/03-gregor.md, seção 5; D-115, D-122):
// primeiro o que falta provar, depois a prática do que já foi provado, até os minutos.

export interface StudyList {
  exercises: PlannedExercise[];
  reason: string[]; // linhas para o motivo do Ofício
}

// O teto de Fluência por dia: o que um dia pode pôr na janela da prova junto com os
// `FLUENCY_MIN_PER_DAY` de outro dia (6 de 10).
export const FLUENCY_PER_DAY = FLUENCY_WINDOW - FLUENCY_MIN_PER_DAY;

/**
 * Os exercícios válidos de Fluência do Ofício hoje (dia de calendário do fuso), até `now`:
 * o que já conta para o teto de `FLUENCY_PER_DAY`. É de hoje a tentativa contada hoje ou
 * enviada hoje (`touchesDay`, D-126).
 */
export function fluencyDoneToday(skillId: ULID, state: StateSnapshot): number {
  const today = calendarDays(state.timezone)(state.now);
  const isOn = touchesDay(state.timezone);
  const now = Date.parse(state.now);
  const fluencyIds = new Set(
    state.memory
      .filter((item) => item.skillId === skillId && item.dimension === 'fluencia')
      .map((item) => item.itemId),
  );
  return state.attempts.filter(
    (attempt) =>
      attempt.skillId === skillId &&
      attempt.kind === 'exercicio' &&
      !attempt.viewedSolution &&
      fluencyIds.has(attempt.itemId) &&
      Date.parse(attempt.at) <= now &&
      isOn(attempt, today),
  ).length;
}

const minutesOf = (item: Pick<MemoryItem, 'dimension'> | undefined): number =>
  ITEM_MINUTES[item?.dimension ?? 'geral'];

// Um grupo da lista: itens de uma dimensão só, todos com o mesmo custo, já na ordem.
interface Group {
  goal: ProofKind | null;
  items: MemoryItem[];
  limit: number; // quantos podem entrar, antes do corte pelos minutos
  roundId: ULID | null;
  reason: (item: MemoryItem) => string[];
}

/**
 * A lista de exercícios do Ofício para hoje, dentro de `minutes` (os minutos de exercício,
 * já sem a fase Aprender: quem chama decide a leitura). Mesma entrada, mesma lista; `rng`
 * só embaralha, depois do corte, os itens nunca feitos de uma mesma dimensão e a rodada de
 * problemas. O exercício em fixação e o item do teste dele ficam fora, salvo na rodada de
 * problemas, que é fixa (D-093, D-130), e na prova que ainda falta, onde voltam depois dos
 * livres (D-144); `fixation` é o da sessão.
 */
export function studyList(
  skill: SkillState,
  state: StateSnapshot,
  minutes: number,
  rng?: Rng,
  fixation: readonly FixationState[] = fixationStates(state),
): StudyList {
  const today = calendarDays(state.timezone)(state.now);
  const dayOf = attemptDays(state.timezone);
  const isOn = touchesDay(state.timezone);
  const now = Date.parse(state.now);
  const memoryById = new Map(state.memory.map((item) => [item.itemId, item]));
  const everTried = new Set(state.attempts.map((attempt) => attempt.itemId)); // como em problemRound

  const lastAt = new Map<ULID, number>(); // envio da última tentativa de cada item, até `now`
  const lastAttempt = new Map<ULID, Attempt>(); // a mesma tentativa, para o dia dela
  const doneToday: Attempt[] = []; // exercícios válidos do Ofício hoje, até `now`
  let explanationsToday = 0;
  for (const attempt of state.attempts) {
    const time = Date.parse(attempt.at);
    if (time > now) continue;
    if (time >= (lastAt.get(attempt.itemId) ?? time)) {
      lastAt.set(attempt.itemId, time);
      lastAttempt.set(attempt.itemId, attempt);
    }
    if (attempt.skillId !== skill.id || attempt.kind !== 'exercicio') continue;
    // A Explicação de hoje (D-100) não se repete: conta a enviada hoje também (D-126).
    if (attempt.correct === null && isOn(attempt, today)) explanationsToday++;
    if (dayOf(attempt) !== today) continue;
    if (!attempt.viewedSolution) doneToday.push(attempt);
  }

  // O plano refeito no meio do dia (D-099) desconta o que já foi feito, para o bloco acabar.
  const done = Math.min(
    minutes,
    doneToday.reduce((sum, attempt) => sum + minutesOf(memoryById.get(attempt.itemId)), 0),
  );
  let left = minutes - done;

  const freshFirst = (a: MemoryItem, b: MemoryItem) =>
    (lastAt.get(a.itemId) ?? -1) - (lastAt.get(b.itemId) ?? -1) || compareText(a.itemId, b.itemId);
  const settled = settledToday(state);
  const held = fixationHeld(fixation);
  const unsettled = state.memory
    .filter((item) => item.skillId === skill.id && item.kind !== 'cartao')
    .filter((item) => !settled.has(item.itemId))
    .sort(freshFirst);
  const own = unsettled.filter((item) => !held.has(item.itemId));
  const ofDimension = (dimension: ItemDimension | null) =>
    own.filter((item) => item.dimension === dimension);
  // Os guardados para a fixação, com os de armadilha ativa antes: neles quem testa é a armadilha,
  // no bloco 4, e fazer o exercício não é teste. Nos outros, o acerto aqui já conta como teste.
  const trapped = new Set(state.traps.filter((trap) => !trap.archived).map((t) => t.trapOf));
  const heldOnes = unsettled.filter((item) => held.has(item.itemId));
  const fixing = [
    ...heldOnes.filter((item) => trapped.has(item.itemId)),
    ...heldOnes.filter((item) => !trapped.has(item.itemId)),
  ];
  // Para a prova que falta: os livres, depois os guardados. Sem eles, um Ofício com poucos
  // exercícios ficaria sem nada a fazer, sem aguardar nem avisar a Jane (D-144).
  const forProof = (dimension: ItemDimension) => [
    ...ofDimension(dimension),
    ...fixing.filter((item) => item.dimension === dimension),
  ];

  const lastSeen = (item: MemoryItem): string => {
    const last = lastAttempt.get(item.itemId);
    if (last === undefined) return 'ainda não feito';
    const days = today - dayOf(last);
    return days === 0 ? 'feito hoje' : `feito há ${plural(days, 'dia', 'dias')}`;
  };
  const toProve = (goal: ProofKind) => (item: MemoryItem) => [
    `${DIMENSION_NAMES[goal]}: ${lastSeen(item)}`,
    ...(fixing.includes(item)
      ? ['guardado para a fixação: volta porque esta prova ainda falta']
      : []),
  ];

  const exercises: PlannedExercise[] = [];
  const lines: string[] = [];
  // Entra o que cabe e pula o que não cabe, como os Ofícios do bloco 2. Devolve quantos entraram.
  const place = ({ goal, items, limit, roundId, reason }: Group): number => {
    const placed: PlannedExercise[] = [];
    for (const item of items.slice(0, limit)) {
      if (exercises.some((exercise) => exercise.itemId === item.itemId)) continue;
      const cost = minutesOf(item);
      if (cost > left) continue;
      left -= cost;
      placed.push({ itemId: item.itemId, goal, minutes: cost, roundId, reason: reason(item) });
    }
    // O sorteio vem depois do corte e só troca de lugar os nunca feitos (o empate).
    const fresh = placed.filter((exercise) => !lastAt.has(exercise.itemId));
    const seen = placed.filter((exercise) => lastAt.has(exercise.itemId));
    exercises.push(...shuffled(fresh, rng), ...seen);
    return placed.length;
  };

  const missing = missingDimensions(skill);
  const stalled = stalledDimensions(skill, state);
  const active = missing.filter((kind) => stalled[kind] === undefined);

  const fluencyToday = fluencyDoneToday(skill.id, state);
  const fluency = forProof('fluencia');
  const fluencyLimit = Math.max(0, FLUENCY_PER_DAY - fluencyToday);
  const explanationLimit = Math.max(0, EXPLANATIONS_PER_DAY - explanationsToday);

  // Ordem canônica das dimensões que faltam. Exceção: com a conceitual provada, a Explicação
  // vem primeiro, para a nota da Jane correr em paralelo, se depois dela ainda cabe o mínimo
  // do dia da Fluência.
  const fluencyNeeded = active.includes('fluencia')
    ? Math.min(FLUENCY_MIN_PER_DAY, fluencyLimit, fluency.length) * ITEM_MINUTES.fluencia
    : 0;
  const early =
    !missing.includes('conceitual') &&
    active.includes('explicacao') &&
    explanationLimit > 0 &&
    ofDimension('explicacao').length > 0 &&
    left >= ITEM_MINUTES.explicacao + fluencyNeeded;
  const order: ProofKind[] = early
    ? ['explicacao', ...active.filter((kind) => kind !== 'explicacao')]
    : active;
  if (early) lines.push('Explicação primeiro: a nota da Jane vem enquanto pratica o resto');

  for (const goal of order) {
    if (goal === 'conceitual') {
      place({
        goal,
        items: forProof('conceitual'),
        limit: Infinity,
        roundId: null,
        reason: toProve(goal),
      });
    } else if (goal === 'fluencia') {
      if (fluencyLimit < fluency.length) {
        lines.push(
          fluencyLimit === 0
            ? `${DIMENSION_NAMES.fluencia}: o teto de ${FLUENCY_PER_DAY} por dia já foi feito`
            : `${DIMENSION_NAMES.fluencia}: até ${plural(fluencyLimit, 'exercício', 'exercícios')} hoje, pelo teto de ${FLUENCY_PER_DAY} por dia`,
        );
      }
      place({ goal, items: fluency, limit: fluencyLimit, roundId: null, reason: toProve(goal) });
    } else if (goal === 'problemas') {
      // Sem `rng`: a rodada é a mesma em toda recarga (D-093). A sessão não reserva nada:
      // a tela confirma a rodada em `/api/round` (D-102).
      const round = problemRound(skill, state);
      const items = round.itemIds.flatMap((id) => memoryById.get(id) ?? []);
      const placed = place({
        goal,
        items,
        limit: Infinity,
        roundId: round.roundId,
        reason: () => [
          `${DIMENSION_NAMES.problemas}: ${round.roundId === null ? 'rodada nova' : 'rodada começada'}`,
        ],
      });
      if (placed < items.length) {
        lines.push(
          `entram ${placed} de ${plural(items.length, 'problema', 'problemas')} da rodada`,
        );
      }
    } else if (goal === 'autonomia') {
      // Qualquer acerto válido em exercício a conquista; a Explicação nunca (D-100).
      if (exercises.some((exercise) => exercise.goal !== 'explicacao')) {
        lines.push(`${DIMENSION_NAMES.autonomia}: um acerto sem consultar, na lista, a conquista`);
      } else {
        // Geral antes; depois outro exercício, nunca problema inédito (gastaria a rodada).
        const others = own.filter(
          (item) =>
            item.dimension !== null &&
            item.dimension !== 'explicacao' &&
            (item.dimension !== 'problemas' || everTried.has(item.itemId)),
        );
        place({
          goal,
          items: [...ofDimension(null), ...others, ...fixing],
          limit: 1,
          roundId: null,
          reason: () => [`${DIMENSION_NAMES.autonomia}: um acerto sem consultar conquista a prova`],
        });
      }
    } else {
      if (explanationLimit === 0 && ofDimension('explicacao').length > 0)
        lines.push(`${DIMENSION_NAMES.explicacao}: já feita hoje`);
      place({
        goal,
        items: ofDimension('explicacao'),
        limit: explanationLimit,
        roundId: null,
        reason: toProve(goal),
      });
    }
  }
  const proving = exercises.length;

  // Sobra: prática do que já foi provado e dos gerais, pela mesma ordem. Nunca problema
  // inédito, Explicação ou cartão; nem o que os blocos 1 e 3 já trazem (vencido ou errado).
  const queue = buildQueues(state, fixation).find((entry) => entry.skill.id === skill.id);
  const taken = new Set([
    ...(queue?.dueExercises.map(({ itemId }) => itemId) ?? []),
    ...(queue?.wrongItems ?? []),
  ]);
  const proven = provenDimensions(skill);
  const practiced: (ItemDimension | null)[] = [
    ...(['conceitual', 'fluencia', 'problemas'] as const).filter((kind) => proven.includes(kind)),
    null,
  ];
  for (const dimension of practiced) {
    place({
      goal: null,
      items: ofDimension(dimension).filter(
        (item) =>
          !taken.has(item.itemId) && (dimension !== 'problemas' || everTried.has(item.itemId)),
      ),
      limit: Infinity,
      roundId: null,
      reason: (item) => [
        `prática: ${dimension === null ? 'exercício geral' : `${DIMENSION_NAMES[dimension]} já provada`}`,
        lastSeen(item),
      ],
    });
  }
  const practice = exercises.length - proving;

  return {
    exercises,
    reason: [
      proving === 0
        ? 'nenhum exercício para as provas que faltam'
        : `${plural(proving, 'exercício', 'exercícios')} para as provas que faltam`,
      ...lines,
      ...(practice > 0 ? [`${plural(practice, 'exercício', 'exercícios')} de prática`] : []),
      ...(done > 0 ? [`${done} min já feitos hoje`] : []),
      ...(left > 0 ? [`sobram ${left} min`] : []),
    ],
  };
}

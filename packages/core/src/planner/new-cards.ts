import { calendarDays, touchesDay } from '../calendar';
import { gradeOf } from '../memory/review';
import { NEW_CARDS_PER_DAY } from '../params';
import type { SkillState, StateSnapshot, ULID, WaitingSkill } from '../types';
import { plural, triedSkillIds, type RankedPractice } from './order';
import { activeSkills, compareText } from './queue';

// Cartões novos do bloco 4 (docs/03-gregor.md, seções 4 e 5; D-120): cartão sem revisão
// agendada entra alguns por dia, depois dos vencidos. Depois da primeira resposta com nota,
// o FSRS cria o cartão e ele segue como os outros.

interface TodayAttempts {
  today: Set<ULID>; // itens com tentativa hoje, até `now`
  gradedBefore: Set<ULID>; // cartões com tentativa com nota antes de hoje
}

// É de hoje a tentativa contada hoje ou enviada hoje (`touchesDay`, D-126): a de 00h05 aberta
// às 23h50 gasta o limite de hoje e não volta como nova; ela não tem nota "antes de hoje".
function todayAttempts(state: StateSnapshot): TodayAttempts {
  const today = calendarDays(state.timezone)(state.now);
  const isOn = touchesDay(state.timezone);
  const now = Date.parse(state.now);
  const result: TodayAttempts = { today: new Set(), gradedBefore: new Set() };
  for (const attempt of state.attempts) {
    if (Date.parse(attempt.at) > now) continue;
    if (isOn(attempt, today)) result.today.add(attempt.itemId);
    else if (attempt.kind === 'cartao' && gradeOf(attempt) !== null) {
      result.gradedBefore.add(attempt.itemId);
    }
  }
  return result;
}

/**
 * Os cartões novos que já gastaram o limite de hoje: cartão com tentativa hoje (dia de
 * calendário do fuso, até `now`) e sem tentativa com nota antes de hoje. Cartão visto só
 * com a solução, ou sem nota, também gasta; armadilha não.
 */
export function newCardsTriedToday(state: StateSnapshot): ReadonlySet<ULID> {
  const { today, gradedBefore } = todayAttempts(state);
  // Cartão de matéria arquivada respondido hoje (pela rota livre) não gasta o limite das ativas.
  // A armadilha é teste de fixação, não cartão novo: nunca gasta o limite (D-130).
  const active = new Set(activeSkills(state).map((skill) => skill.id));
  const archived = new Set(state.skills.filter((s) => !active.has(s.id)).map((s) => s.id));
  const traps = new Set(state.traps.map((trap) => trap.itemId));
  const cards = new Set(
    state.attempts
      .filter(
        (attempt) =>
          attempt.kind === 'cartao' && !archived.has(attempt.skillId) && !traps.has(attempt.itemId),
      )
      .map((a) => a.itemId),
  );
  return new Set([...today].filter((itemId) => cards.has(itemId) && !gradedBefore.has(itemId)));
}

const ORIGIN = [
  'do Ofício da matéria nova de hoje',
  'de Ofício aguardando',
  'de Ofício já estudado',
] as const;

/**
 * Os cartões novos de hoje, já ordenados e cortados pelo limite do dia. Entram cartões sem
 * revisão agendada e sem tentativa hoje, de Ofícios de matéria ativa já tentados (leitura
 * feita ou pulada). Ordem dos Ofícios: os do bloco 2, na ordem do bloco; os aguardando, na
 * ordem de `waiting`; os outros, pela primeira tentativa, da mais antiga. Dentro do Ofício,
 * o cartão nunca tentado antes do já visto; entre os vistos, o visto há mais tempo. `inScope`
 * (o plano personalizado, D-128) só filtra os Ofícios: o limite do dia conta todas as matérias.
 */
export function orderNewCards(
  state: StateSnapshot,
  studied: readonly SkillState[],
  waiting: readonly WaitingSkill[],
  inScope: (skill: SkillState) => boolean = () => true,
): RankedPractice[] {
  let left = Math.max(0, NEW_CARDS_PER_DAY - newCardsTriedToday(state).size);
  if (left === 0) return [];

  const { today } = todayAttempts(state);
  const now = Date.parse(state.now);
  const firstAt = new Map<ULID, number>(); // por Ofício
  const lastAt = new Map<ULID, number>(); // por item
  for (const { skillId, itemId, at } of state.attempts) {
    const time = Date.parse(at);
    if (time > now) continue;
    firstAt.set(skillId, Math.min(time, firstAt.get(skillId) ?? time));
    lastAt.set(itemId, Math.max(time, lastAt.get(itemId) ?? time));
  }

  const tried = triedSkillIds(state);
  const studiedIds = studied.map((skill) => skill.id);
  const waitingIds = waiting.map((entry) => entry.skillId);
  const keyOf = (skill: SkillState): [group: 0 | 1 | 2, rank: number] => {
    if (studiedIds.includes(skill.id)) return [0, studiedIds.indexOf(skill.id)];
    if (waitingIds.includes(skill.id)) return [1, waitingIds.indexOf(skill.id)];
    return [2, firstAt.get(skill.id) ?? 0];
  };
  const skills = activeSkills(state)
    .filter((skill) => tried.has(skill.id) && inScope(skill))
    .map((skill) => ({ skill, key: keyOf(skill) }))
    .sort(
      (a, b) => a.key[0] - b.key[0] || a.key[1] - b.key[1] || compareText(a.skill.id, b.skill.id),
    );

  const seenFirst = (itemId: ULID) => lastAt.get(itemId) ?? -1;
  return skills.flatMap(({ skill, key: [group] }): RankedPractice[] => {
    if (left === 0) return [];
    const fresh = state.memory
      .filter(
        (item) =>
          item.skillId === skill.id &&
          item.kind === 'cartao' &&
          item.card === null &&
          !today.has(item.itemId),
      )
      .map(({ itemId }) => itemId)
      .sort((a, b) => seenFirst(a) - seenFirst(b) || compareText(a, b));
    const itemIds = fresh.slice(0, left);
    if (itemIds.length === 0) return [];
    left -= itemIds.length;
    const cut =
      itemIds.length < fresh.length
        ? [
            `entram ${itemIds.length} de ${fresh.length}, pelo limite de ${NEW_CARDS_PER_DAY} cartões novos por dia`,
          ]
        : [];
    return [
      {
        skill,
        itemIds,
        breakdown: { cartoesNovos: itemIds.length, origem: group + 1 },
        reason: [
          `${plural(itemIds.length, 'cartão novo', 'cartões novos')} ${ORIGIN[group]}`,
          ...cut,
        ],
      },
    ];
  });
}

import { calendarDays } from '../calendar';
import * as params from '../params';
import type { DaySession, MemoryItem, StateSnapshot, ULID } from '../types';
import { activeSkills, compareText } from './queue';

// Prática livre (ATL-224, D-140, D-151): o que dá para praticar quando a sessão do dia não tem
// mais nada. A resposta conta só para a ofensiva; o banco a deixa fora do resto do Gregor.

export interface FreePracticeItem {
  itemId: ULID;
  skillId: ULID;
  dueAt: string; // a próxima revisão, que a prática livre não muda
}

export interface FreePractice {
  available: boolean;
  items: FreePracticeItem[];
  reason: string[];
}

type Eligible = MemoryItem & { card: NonNullable<MemoryItem['card']> };

// Já respondido (nada inédito), sem Explicação, de matéria não arquivada e sem revisão hoje (o
// que vence hoje é da sessão). E "já provado ou de intervalo longo" (ATL-224): a dimensão do
// item já tem prova no Ofício, ou a revisão está a `FREE_PRACTICE_MIN_DAYS` dias ou mais.
function eligible(state: StateSnapshot): Eligible[] {
  const skills = new Map(activeSkills(state).map((skill) => [skill.id, skill]));
  const answered = new Set(state.attempts.map((attempt) => attempt.itemId));
  const dayOf = calendarDays(state.timezone);
  const today = dayOf(state.now);
  const proven = (item: MemoryItem) =>
    item.dimension !== null &&
    (skills.get(item.skillId)?.proofs.some(({ kind }) => kind === item.dimension) ?? false);
  return state.memory.filter((item): item is Eligible => {
    if (item.card === null || item.dimension === 'explicacao') return false;
    if (!skills.has(item.skillId) || !answered.has(item.itemId)) return false;
    const daysAhead = dayOf(item.card.dueAt) - today;
    return daysAhead > 0 && (proven(item) || daysAhead >= params.FREE_PRACTICE_MIN_DAYS);
  });
}

/** O item pode ser respondido como prática livre (a conferência da gravação). */
export function isFreePracticeItem(state: StateSnapshot, itemId: ULID): boolean {
  return eligible(state).some((item) => item.itemId === itemId);
}

/**
 * A lista da prática livre: só quando os 4 blocos de `session` estão pulados (D-118: nunca é
 * barreira nem atalho). O que vence mais cedo primeiro, até `FREE_PRACTICE_ITEMS`.
 */
export function freePractice(state: StateSnapshot, session: DaySession): FreePractice {
  if (!session.blocks.every((block) => block.skipped)) {
    return {
      available: false,
      items: [],
      reason: ['a sessão de hoje ainda tem o que fazer'],
    };
  }
  const items = eligible(state)
    .sort((a, b) => compareText(a.card.dueAt, b.card.dueAt) || compareText(a.itemId, b.itemId))
    .slice(0, params.FREE_PRACTICE_ITEMS)
    .map(({ itemId, skillId, card }) => ({ itemId, skillId, dueAt: card.dueAt }));
  return {
    available: items.length > 0,
    items,
    reason:
      items.length === 0
        ? ['nada respondido antes para praticar']
        : ['a sessão de hoje acabou: a prática conta para a ofensiva e não muda mais nada'],
  };
}

import { calendarDays, touchesDay } from '../calendar';
import { countRecentErrors, isRecentError } from '../mastery/mastery';
import { gradeOf, needsReview } from '../memory/review';
import type { SkillState, StateSnapshot, ULID } from '../types';

// O que cada Ofício tem para revisar ou reforçar hoje (docs/03-gregor.md, seções 3 a 5).

export interface DueItem {
  itemId: ULID;
  daysLate: number; // dias de calendário; 0 = vence hoje
}

export interface SkillQueue {
  skill: SkillState;
  dueExercises: DueItem[]; // do mais atrasado para o menos
  dueCards: DueItem[]; // idem
  wrongItems: ULID[]; // exercícios errados na janela, do erro mais novo para o mais antigo
  recentErrors: number;
  needsReview: boolean;
}

/** Texto se ordena por `<` e `>`: `localeCompare` depende do idioma da máquina. */
export const compareText = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

const byLateness = (a: DueItem, b: DueItem) =>
  b.daysLate - a.daysLate || compareText(a.itemId, b.itemId);

/** Os Ofícios que a sessão pode agendar: os das matérias que não estão arquivadas. */
export function activeSkills(state: StateSnapshot): SkillState[] {
  const archived = new Set(state.subjects.filter((s) => s.archived).map((s) => s.id));
  return state.skills.filter((skill) => !archived.has(skill.subjectId));
}

/**
 * Os itens acertados hoje (D-092). O 1º acerto vence de novo em 10 minutos (passo curto do
 * FSRS); sem esta regra, refazer a sessão no mesmo dia mandaria repetir o que ele acabou de
 * acertar. Vale a última tentativa válida de hoje, até `now`; cartão com nota final Errei (1)
 * não é acerto. É de hoje a tentativa contada hoje ou enviada hoje (`touchesDay`, D-126).
 */
export function settledToday({ attempts, now, timezone }: StateSnapshot): Set<ULID> {
  const today = calendarDays(timezone)(now);
  const isOn = touchesDay(timezone);
  const last = new Map<ULID, { at: number; settled: boolean }>();
  for (const attempt of attempts) {
    const at = Date.parse(attempt.at);
    const grade = gradeOf(attempt);
    if (grade === null || at > Date.parse(now) || !isOn(attempt, today)) continue;
    if (at >= (last.get(attempt.itemId)?.at ?? at)) {
      last.set(attempt.itemId, { at, settled: grade > 1 });
    }
  }
  return new Set([...last].filter(([, { settled }]) => settled).map(([itemId]) => itemId));
}

/** Uma fila por Ofício de matéria ativa. O vencimento é por dia de calendário (D-092). */
export function buildQueues(state: StateSnapshot): SkillQueue[] {
  const dayOf = calendarDays(state.timezone);
  const today = dayOf(state.now);
  const settled = settledToday(state);
  // `memory` não traz item arquivado, mas `attempts` pode citar um.
  const pending = state.memory.filter((item) => !settled.has(item.itemId));

  const lastError = new Map<ULID, number>();
  for (const { itemId, kind, correct, viewedSolution, at } of state.attempts) {
    // `null` é a Explicação: não é erro (D-100).
    const wrong = kind === 'exercicio' && correct === false && !viewedSolution;
    if (!wrong || !isRecentError(at, state.now)) {
      continue;
    }
    lastError.set(itemId, Math.max(Date.parse(at), lastError.get(itemId) ?? 0));
  }

  return activeSkills(state).map((skill) => {
    const items = pending.filter((item) => item.skillId === skill.id);
    const due = items.flatMap(({ itemId, kind, card }) => {
      const daysLate = card === null ? -1 : today - dayOf(card.dueAt);
      return daysLate < 0 ? [] : [{ itemId, kind, daysLate }];
    });
    const dueOf = (wantCards: boolean): DueItem[] =>
      due
        .filter(({ kind }) => (kind === 'cartao') === wantCards)
        .map(({ itemId, daysLate }) => ({ itemId, daysLate }))
        .sort(byLateness);
    return {
      skill,
      dueExercises: dueOf(false),
      dueCards: dueOf(true),
      wrongItems: items
        .flatMap(({ itemId }) => {
          const at = lastError.get(itemId);
          return at === undefined ? [] : [{ itemId, at }];
        })
        .sort((a, b) => b.at - a.at || compareText(a.itemId, b.itemId))
        .map(({ itemId }) => itemId),
      recentErrors: countRecentErrors(skill.errors, state.now),
      needsReview: needsReview(skill, state.memory, state.now, state.timezone),
    };
  });
}

/** Tudo o que vence hoje ou já venceu, de todos os Ofícios ativos, do mais atrasado para o menos. */
export function dueItems(state: StateSnapshot): DueItem[] {
  return buildQueues(state)
    .flatMap(({ dueExercises, dueCards }) => [...dueExercises, ...dueCards])
    .sort(byLateness);
}

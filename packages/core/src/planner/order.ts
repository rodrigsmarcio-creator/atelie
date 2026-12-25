import { unlocksCount } from '../graph/unlock';
import { provenDimensions } from '../mastery/mastery';
import { skillStatus } from '../mastery/status';
import type { SkillState, StateSnapshot, ULID } from '../types';
import { activeSkills, compareText, type DueItem, type SkillQueue } from './queue';

// Ordenação da sessão (docs/03-gregor.md, seção 4). Sem pesos: uma lista curta de
// critérios por bloco, com desempate por `id`, e o valor de cada um em `breakdown`.

export interface RankedSkill {
  skill: SkillState;
  breakdown: Record<string, number>;
  reason: string[];
}

/** Um Ofício com itens a praticar, já na ordem em que entram no bloco. */
export interface RankedPractice extends RankedSkill {
  itemIds: ULID[];
}

export const plural = (n: number, one: string, many: string): string =>
  `${n} ${n === 1 ? one : many}`;

// Compara critério a critério; em `keys`, o menor número vem primeiro.
function rank<T extends RankedSkill>(entries: readonly T[], keys: (entry: T) => number[]): T[] {
  return entries
    .map((entry) => ({ entry, key: keys(entry) }))
    .sort((a, b) => {
      const diff = a.key.map((value, i) => value - (b.key[i] ?? 0)).find((d) => d !== 0);
      return diff ?? compareText(a.entry.skill.id, b.entry.skill.id);
    })
    .map(({ entry }) => entry);
}

/** Sem nenhuma tentativa: a sessão começa por um Ofício de cada matéria. */
export const isNewUser = (state: StateSnapshot): boolean => state.attempts.length === 0;

/** Ofícios com alguma tentativa, de qualquer tipo: certa, errada, cartão ou solução vista. */
export const triedSkillIds = (state: StateSnapshot): ReadonlySet<ULID> =>
  new Set(state.attempts.map((attempt) => attempt.skillId));

function progressReason(started: boolean, tried: boolean): string {
  if (started) return 'Ofício em andamento';
  return tried ? 'Ofício já começado, ainda sem prova' : 'Ofício novo, sem nenhuma tentativa';
}

/**
 * Quem pode entrar no bloco 2: Ofício de matéria ativa, desbloqueado e ainda não
 * Dominado. O pré-requisito vale mesmo quando a matéria dele está arquivada.
 */
export function newMaterialCandidates(state: StateSnapshot): SkillState[] {
  return activeSkills(state).filter((skill) => {
    const { status } = skillStatus(skill, state.skills);
    return status !== 'bloqueado' && status !== 'dominado';
  });
}

/** Só ordena o que recebe: quem filtra é `newMaterialCandidates`. */
export function orderNewMaterial(
  candidates: readonly SkillState[],
  state: StateSnapshot,
): RankedSkill[] {
  const active = activeSkills(state);
  const tried = triedSkillIds(state);
  const entries = candidates.map((skill): RankedSkill => {
    const subject = state.subjects.find((candidate) => candidate.id === skill.subjectId);
    if (subject === undefined) {
      throw new Error(`Matéria ${skill.subjectId} do Ofício "${skill.name}" não está no snapshot`);
    }
    const started = provenDimensions(skill).length > 0;
    const unlocks = unlocksCount(skill, active);
    return {
      skill,
      breakdown: {
        emAndamento: started ? 1 : 0,
        peso: subject.weight,
        unlocks,
        depth: skill.depth,
      },
      reason: [
        progressReason(started, tried.has(skill.id)),
        `peso da matéria: ${subject.weight}`,
        ...(unlocks > 0 ? [`pré-requisito de ${plural(unlocks, 'Ofício', 'Ofícios')}`] : []),
      ],
    };
  });
  const ordered = rank(entries, ({ breakdown: b }) => [
    -(b.emAndamento ?? 0),
    -(b.peso ?? 0),
    -(b.unlocks ?? 0),
    b.depth ?? 0,
  ]);
  if (!isNewUser(state)) return ordered;

  // O melhor Ofício de cada matéria vem antes; os demais mantêm a ordem.
  const seen = new Set<ULID>();
  const first: RankedSkill[] = [];
  const others: RankedSkill[] = [];
  for (const entry of ordered) {
    const isFirst = !seen.has(entry.skill.subjectId);
    seen.add(entry.skill.subjectId);
    const breakdown = { primeiroDaMateria: isFirst ? 1 : 0, ...entry.breakdown };
    if (isFirst) {
      first.push({ ...entry, breakdown, reason: ['primeiro Ofício da matéria', ...entry.reason] });
    } else {
      others.push({ ...entry, breakdown });
    }
  }
  return [...first, ...others];
}

const latest = (due: readonly DueItem[]): number => Math.max(0, ...due.map((d) => d.daysLate));

function dueReason(due: readonly DueItem[], one: string, many: string): string {
  const days = latest(due);
  const late = days === 0 ? 'para hoje' : `há até ${plural(days, 'dia', 'dias')}`;
  return `${plural(due.length, `${one} vencido`, `${many} vencidos`)} ${late}`;
}

/** Bloco 1: pré-requisitos diretos dos Ofícios do bloco 2 antes; depois, o maior atraso. */
export function orderReview(
  queues: readonly SkillQueue[],
  newMaterial: readonly SkillState[],
): RankedPractice[] {
  const entries = queues
    .filter(({ dueExercises }) => dueExercises.length > 0)
    .map(({ skill, dueExercises }): RankedPractice => {
      const opens = newMaterial.filter((next) => next.prereqIds.includes(skill.id));
      return {
        skill,
        itemIds: dueExercises.map(({ itemId }) => itemId),
        breakdown: {
          preRequisito: opens.length > 0 ? 1 : 0,
          diasDeAtraso: latest(dueExercises),
          vencidos: dueExercises.length,
        },
        reason: [
          dueReason(dueExercises, 'exercício', 'exercícios'),
          ...(opens.length > 0
            ? [`pré-requisito de ${opens.map((next) => next.name).join(', ')}`]
            : []),
        ],
      };
    });
  return rank(entries, ({ breakdown: b }) => [-(b.preRequisito ?? 0), -(b.diasDeAtraso ?? 0)]);
}

/** Bloco 4: o maior atraso antes. */
export function orderCards(queues: readonly SkillQueue[]): RankedPractice[] {
  const entries = queues
    .filter(({ dueCards }) => dueCards.length > 0)
    .map(({ skill, dueCards }): RankedPractice => ({
      skill,
      itemIds: dueCards.map(({ itemId }) => itemId),
      breakdown: { diasDeAtraso: latest(dueCards), vencidos: dueCards.length },
      reason: [dueReason(dueCards, 'cartão', 'cartões')],
    }));
  return rank(entries, ({ breakdown: b }) => [-(b.diasDeAtraso ?? 0)]);
}

/**
 * Bloco 3: primeiro os exercícios errados de todos os Ofícios, depois as revisões vencidas
 * (D-107); o mesmo Ofício pode aparecer nas duas partes. Em cada parte, mais erros recentes
 * antes e depois o maior atraso. Entram os Ofícios com erro recente e os "Precisa revisar",
 * sem o que está em `used`, os itens do bloco 1. Item inédito nunca entra: gastaria os
 * problemas da rodada.
 */
export function orderReinforcement(
  queues: readonly SkillQueue[],
  used: ReadonlySet<ULID>,
): RankedPractice[] {
  const errors: RankedPractice[] = [];
  const overdue: RankedPractice[] = [];
  for (const queue of queues) {
    if (queue.recentErrors === 0 && !queue.needsReview) continue;
    const wrong = queue.wrongItems.filter((itemId) => !used.has(itemId));
    const due = queue.dueExercises.filter(
      ({ itemId }) => !used.has(itemId) && !wrong.includes(itemId),
    );
    const breakdown = {
      errosRecentes: queue.recentErrors,
      precisaRevisar: queue.needsReview ? 1 : 0,
      diasDeAtraso: latest(due),
    };
    const mark = queue.needsReview ? ['precisa revisar'] : [];
    const recent =
      queue.recentErrors > 0 ? [plural(queue.recentErrors, 'erro recente', 'erros recentes')] : [];
    if (wrong.length > 0) {
      errors.push({
        skill: queue.skill,
        itemIds: wrong,
        breakdown,
        reason: [...recent, ...mark],
      });
    }
    if (due.length > 0) {
      overdue.push({
        skill: queue.skill,
        itemIds: due.map(({ itemId }) => itemId),
        breakdown,
        reason: [...recent, ...mark, dueReason(due, 'exercício', 'exercícios')],
      });
    }
  }
  const keys = ({ breakdown: b }: RankedPractice) => [
    -(b.errosRecentes ?? 0),
    -(b.diasDeAtraso ?? 0),
  ];
  return [...rank(errors, keys), ...rank(overdue, keys)];
}

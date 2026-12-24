import { applicableDimensions } from '../mastery/mastery';
import { PROBLEM_ROUND } from '../params';
import type { ItemCategory, Rng, SkillState, StateSnapshot, ULID } from '../types';
import { plural } from './order';
import { compareText } from './queue';
import { shuffled } from './shuffle';

export interface ProblemRound {
  roundId: ULID | null; // a rodada começada, ou null se é nova (quem chama dá o ID)
  itemIds: ULID[]; // os problemas que faltam responder, ou vazio
  answered: number; // quantos da rodada já foram respondidos
  reason: string[];
}

const CATEGORY_NAMES: Record<ItemCategory, [one: string, many: string]> = {
  rotineira: ['rotineiro', 'rotineiros'],
  nao_rotineira: ['não rotineiro', 'não rotineiros'],
  transferencia: ['de transferência', 'de transferência'],
};

const ROUND_SIZE = Object.values(PROBLEM_ROUND).reduce((sum, size) => sum + size, 0);

const nothing = (reason: string): ProblemRound => ({
  roundId: null,
  itemIds: [],
  answered: 0,
  reason: [reason],
});

interface OpenRound {
  roundId: ULID;
  answered: Map<ItemCategory, number>; // quantos de cada categoria já foram respondidos
}

/**
 * A rodada que ainda dá para terminar: a mais recente do Ofício, incompleta e sem solução
 * vista. Só conta a primeira tentativa em cada item, como na prova (D-085); item repetido
 * não ocupa lugar. Item respondido que saiu do banco de questões encerra a rodada.
 */
function openRound(skill: SkillState, { attempts, memory }: StateSnapshot): OpenRound | null {
  const roundId = attempts.findLast((a) => a.skillId === skill.id && a.roundId !== null)?.roundId;
  if (roundId === undefined || roundId === null) return null;
  const round = attempts.filter((a) => a.skillId === skill.id && a.roundId === roundId);
  if (round.some((a) => a.viewedSolution)) return null;

  const answered = new Map<ItemCategory, number>();
  for (const attempt of round) {
    if (attempts.find((other) => other.itemId === attempt.itemId) !== attempt) continue;
    const category = memory.find((item) => item.itemId === attempt.itemId)?.category ?? null;
    if (category === null) return null;
    answered.set(category, (answered.get(category) ?? 0) + 1);
  }
  const total = [...answered.values()].reduce((sum, count) => sum + count, 0);
  const fits = [...answered].every(([category, count]) => count <= PROBLEM_ROUND[category]);
  return total < ROUND_SIZE && fits ? { roundId, answered } : null;
}

/**
 * Monta a rodada da Resolução de problemas (docs/03-gregor.md, seção 9; C-08): 5
 * problemas inéditos na composição de `PROBLEM_ROUND`. Se há uma começada, completa só o
 * que falta nela (D-100). A escolha é sempre a do menor ID, então são os mesmos problemas
 * que faltavam, a não ser que um tenha sido respondido fora da rodada ou que tenha entrado
 * conteúdo novo; `rng` só muda a ordem.
 */
export function problemRound(skill: SkillState, state: StateSnapshot, rng?: Rng): ProblemRound {
  if (!applicableDimensions(skill).includes('problemas')) {
    return nothing('Resolução de problemas não se aplica a este Ofício');
  }
  if (skill.proofs.some((proof) => proof.kind === 'problemas')) {
    return nothing('Resolução de problemas já provada');
  }

  // Inédito = nenhuma tentativa, nem com a solução vista.
  const tried = new Set(state.attempts.map((attempt) => attempt.itemId));
  const fresh = state.memory
    .filter(
      (item) =>
        item.skillId === skill.id && item.dimension === 'problemas' && !tried.has(item.itemId),
    )
    .sort((a, b) => compareText(a.itemId, b.itemId));

  const open = openRound(skill, state);
  const picked: ULID[] = [];
  const missing: string[] = [];
  for (const [category, size] of Object.entries(PROBLEM_ROUND) as [ItemCategory, number][]) {
    const needed = size - (open?.answered.get(category) ?? 0);
    const found = fresh.filter((item) => item.category === category).slice(0, needed);
    picked.push(...found.map((item) => item.itemId));
    if (found.length < needed) {
      missing.push(plural(needed - found.length, ...CATEGORY_NAMES[category]));
    }
  }
  if (missing.length > 0) return nothing(`faltam problemas inéditos: ${missing.join(', ')}`);
  return {
    roundId: open?.roundId ?? null,
    itemIds: shuffled(picked, rng),
    answered: ROUND_SIZE - picked.length,
    reason: [
      open === null
        ? `rodada de ${picked.length} problemas inéditos`
        : `rodada começada: ${ROUND_SIZE - picked.length} de ${ROUND_SIZE} respondidos`,
    ],
  };
}

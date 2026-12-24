import { applicableDimensions } from '../mastery/mastery';
import { PROBLEM_ROUND } from '../params';
import type { ItemCategory, Rng, SkillState, StateSnapshot, ULID } from '../types';
import { plural } from './order';
import { compareText } from './queue';
import { shuffled } from './shuffle';

export interface ProblemRound {
  itemIds: ULID[]; // a rodada inteira, ou vazio
  reason: string[];
}

const CATEGORY_NAMES: Record<ItemCategory, [one: string, many: string]> = {
  rotineira: ['rotineiro', 'rotineiros'],
  nao_rotineira: ['não rotineiro', 'não rotineiros'],
  transferencia: ['de transferência', 'de transferência'],
};

/**
 * Monta a rodada da Resolução de problemas (docs/03-gregor.md, seção 9; C-08): 5
 * problemas inéditos na composição de `PROBLEM_ROUND`. Os IDs devolvidos SÃO a rodada:
 * o app gera um `round_id` e o grava nas 5 tentativas. Chamar de novo com a rodada no
 * meio dá outros problemas, então quem grava as respostas precisa guardá-la (ATL-82).
 */
export function problemRound(skill: SkillState, state: StateSnapshot, rng?: Rng): ProblemRound {
  if (!applicableDimensions(skill).includes('problemas')) {
    return { itemIds: [], reason: ['Resolução de problemas não se aplica a este Ofício'] };
  }
  if (skill.proofs.some((proof) => proof.kind === 'problemas')) {
    return { itemIds: [], reason: ['Resolução de problemas já provada'] };
  }

  // Inédito = nenhuma tentativa, nem com a solução vista.
  const tried = new Set(state.attempts.map((attempt) => attempt.itemId));
  const fresh = state.memory
    .filter(
      (item) =>
        item.skillId === skill.id && item.dimension === 'problemas' && !tried.has(item.itemId),
    )
    .sort((a, b) => compareText(a.itemId, b.itemId));

  const picked: ULID[] = [];
  const missing: string[] = [];
  for (const [category, needed] of Object.entries(PROBLEM_ROUND) as [ItemCategory, number][]) {
    const found = fresh.filter((item) => item.category === category).slice(0, needed);
    picked.push(...found.map((item) => item.itemId));
    if (found.length < needed) {
      missing.push(plural(needed - found.length, ...CATEGORY_NAMES[category]));
    }
  }
  if (missing.length > 0) {
    return { itemIds: [], reason: [`faltam problemas inéditos: ${missing.join(', ')}`] };
  }
  return {
    itemIds: shuffled(picked, rng),
    reason: [`rodada de ${picked.length} problemas inéditos`],
  };
}

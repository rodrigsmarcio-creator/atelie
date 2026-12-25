import { createHash } from 'node:crypto';
import { problemRound, type SkillState, type StateSnapshot } from '@atelie/core';
import type { Db } from '../client';
import { getTimezone } from './settings';
import { getStateSnapshot } from './snapshot';

const BASE32 = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';

/**
 * O ID de uma rodada nova, calculado do Ofício e da última tentativa num problema dele:
 * pedir a rodada duas vezes dá o mesmo, sem gravar nada antes da primeira resposta. Tem a
 * forma de um ULID, que é o que a coluna guarda.
 */
function newRoundId(skill: SkillState, state: StateSnapshot): string {
  const problems = new Set(
    state.memory.filter((item) => item.dimension === 'problemas').map((item) => item.itemId),
  );
  const last = state.attempts.findLast(
    (a) => a.skillId === skill.id && (a.roundId !== null || problems.has(a.itemId)),
  );
  const key = `rodada|${skill.id}|${last?.itemId ?? ''}|${last?.at ?? ''}`;
  const bytes = createHash('sha256').update(key).digest().subarray(0, 26);
  // O 1º caractere de um ULID vai só até 7.
  return [...bytes].map((byte, i) => BASE32[i === 0 ? byte % 8 : byte % 32]).join('');
}

/** A rodada atual do Ofício: a que está no meio ou uma nova. Sem itens, não há rodada. */
export function currentRound(skill: SkillState, state: StateSnapshot) {
  const round = problemRound(skill, state);
  return {
    ...round,
    roundId: round.itemIds.length === 0 ? null : (round.roundId ?? newRoundId(skill, state)),
  };
}

/**
 * O item cabe na rodada? Ela tem de ser a atual; o item, inédito; e a categoria dele, ter
 * lugar. Não exige que seja um dos escolhidos: conteúdo novo pode mudar a escolha com a
 * rodada já na tela.
 */
export function fitsRound(
  { roundId, itemId }: { roundId: string; itemId: string },
  skill: SkillState,
  state: StateSnapshot,
): boolean {
  const round = currentRound(skill, state);
  const categoryOf = (id: string) => state.memory.find((item) => item.itemId === id)?.category;
  return (
    round.roundId === roundId &&
    !state.attempts.some((attempt) => attempt.itemId === itemId) &&
    round.itemIds.some((id) => categoryOf(id) === categoryOf(itemId))
  );
}

/** A rodada de problemas do Ofício, ou `undefined` se ele não existe. */
export async function getProblemRound(db: Db, now: string, skillId: string) {
  const state = await getStateSnapshot(db, now, await getTimezone(db));
  const skill = state.skills.find(({ id }) => id === skillId);
  return skill === undefined ? undefined : currentRound(skill, state);
}

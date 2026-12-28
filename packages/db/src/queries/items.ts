import { dueItems, type ItemKind } from '@atelie/core';
import { and, asc, eq, gt, inArray, isNull } from 'drizzle-orm';
import type { Db } from '../client';
import { items } from '../schema';
import { getTimezone } from './settings';
import { getStateSnapshot } from './snapshot';

export type ItemFilter = { skillId?: string | undefined; kind?: ItemKind | undefined };

// A resposta e a explicação vão junto: no cartão e na aberta o Márcio compara com elas
// antes de dar a nota.
const fields = {
  id: items.id,
  skillId: items.skillId,
  kind: items.kind,
  prompt: items.prompt,
  options: items.optionsJson,
  answer: items.answer,
  explanation: items.explanation,
  difficulty: items.difficulty,
  dimension: items.dimension,
  evidence: items.evidence,
  category: items.category,
  expectedSeconds: items.expectedSeconds,
  followup: items.followup,
  rubric: items.rubricJson,
  // Armadilha (D-124): o exercício de origem; null no item comum.
  trapOf: items.trapOf,
};
// O mesmo conteúdo na lista de exercícios do Ofício (ATL-242).
export { fields as itemFields };

/** Uma página de itens não arquivados, por ID. `cursor` é o último ID da página anterior. */
export async function listItems(
  db: Db,
  { skillId, kind, cursor, limit }: ItemFilter & { cursor?: string | undefined; limit: number },
) {
  const rows = await db
    .select(fields)
    .from(items)
    .where(
      and(
        isNull(items.archivedAt),
        skillId === undefined ? undefined : eq(items.skillId, skillId),
        kind === undefined ? undefined : eq(items.kind, kind),
        cursor === undefined ? undefined : gt(items.id, cursor),
      ),
    )
    .orderBy(asc(items.id))
    .limit(limit + 1); // um a mais, só para saber se há outra página
  const page = rows.slice(0, limit);
  return { items: page, nextCursor: rows.length > limit ? (page.at(-1)?.id ?? null) : null };
}

/**
 * Os vencidos, na regra e na ordem do Gregor (D-092): do mais atrasado para o menos. Sem
 * cursor, porque a lista encolhe a cada resposta: pedir de novo traz os próximos.
 */
export async function listDueItems(
  db: Db,
  now: string,
  { skillId, kind, limit }: ItemFilter & { limit: number },
) {
  const state = await getStateSnapshot(db, now, await getTimezone(db));
  const wanted = new Set(
    state.memory
      .filter(
        (item) =>
          (skillId === undefined || item.skillId === skillId) &&
          (kind === undefined || item.kind === kind),
      )
      .map(({ itemId }) => itemId),
  );
  const due = dueItems(state).filter(({ itemId }) => wanted.has(itemId));
  const page = due.slice(0, limit);
  const rows = await db
    .select(fields)
    .from(items)
    .where(
      inArray(
        items.id,
        page.map(({ itemId }) => itemId),
      ),
    );
  const byId = new Map(rows.map((row) => [row.id, row]));
  return {
    items: page.flatMap(({ itemId, daysLate }) => {
      const item = byId.get(itemId);
      return item === undefined ? [] : [{ ...item, daysLate }];
    }),
    total: due.length,
  };
}

/**
 * Os itens de uma lista de IDs, na ordem pedida, para a tela de Cartões (ATL-244). Arquivado e
 * inexistente ficam fora e voltam em `missing`, para a tela saber o que não veio.
 */
export async function listItemsByIds(db: Db, ids: readonly string[]) {
  const rows = await db
    .select(fields)
    .from(items)
    .where(and(isNull(items.archivedAt), inArray(items.id, [...ids])));
  const byId = new Map(rows.map((row) => [row.id, row]));
  return {
    items: ids.flatMap((id) => byId.get(id) ?? []),
    missing: ids.filter((id) => !byId.has(id)),
  };
}

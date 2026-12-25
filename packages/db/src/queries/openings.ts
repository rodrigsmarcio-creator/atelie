import { eq } from 'drizzle-orm';
import type { Db } from '../client';
import { newId } from '../import/ids';
import { itemOpenings, items } from '../schema';

// A abertura de uma questão, registrada pelo servidor (D-116, D-125). Cada pedido é uma
// abertura nova: abrir de novo a mesma questão não é erro, e a que não virou resposta fica
// sem uso. Quem confere a abertura na resposta é o `recordReview`.

export type Opening = { id: string; itemId: string; openedAt: string };

export type OpeningRefusal = 'item_inexistente' | 'item_arquivado';

export type OpeningResult =
  | { status: 'ok'; opening: Opening }
  | { status: 'recusada'; code: OpeningRefusal; message: string };

/** Registra a abertura. `now` é a hora do servidor, e não a do aparelho. */
export async function openItem(db: Db, itemId: string, now: string): Promise<OpeningResult> {
  const [item] = await db
    .select({ archivedAt: items.archivedAt })
    .from(items)
    .where(eq(items.id, itemId));
  if (item === undefined) {
    return { status: 'recusada', code: 'item_inexistente', message: 'esse item não existe' };
  }
  if (item.archivedAt !== null) {
    return { status: 'recusada', code: 'item_arquivado', message: 'esse item foi arquivado' };
  }
  const opening = { id: newId(), itemId, openedAt: now };
  await db.insert(itemOpenings).values({ ...opening, createdAt: now });
  return { status: 'ok', opening };
}

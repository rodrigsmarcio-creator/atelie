import { sqliteTable, text } from 'drizzle-orm/sqlite-core';
import { createdAt } from './columns';
import { items } from './items';

// Quando uma questão foi aberta, pela hora do servidor (D-116, D-125). Só INSERT: "usada" não
// é coluna, é haver tentativa com este `opening_id` (índice UNIQUE em `review_logs`).
export const itemOpenings = sqliteTable('item_openings', {
  id: text('id').primaryKey(), // ULID gerado pelo servidor
  // Nunca apagar item com histórico (D-062).
  itemId: text('item_id')
    .notNull()
    .references(() => items.id, { onDelete: 'restrict' }),
  openedAt: text('opened_at').notNull(),
  createdAt: createdAt(),
});

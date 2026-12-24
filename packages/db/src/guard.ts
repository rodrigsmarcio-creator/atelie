import { sql, type SQL } from 'drizzle-orm';
import type { Db } from './client';

/**
 * A guarda de um lote (`db.batch`): se `condition` for verdadeira na hora da gravação, a
 * linha com `reps` negativo viola o CHECK e o lote inteiro é desfeito. Vem primeiro no
 * lote. Serve para a conta que foi feita sobre uma leitura anterior: quem chama confere o
 * que mudou e decide se refaz.
 */
export const abortIf = (db: Db, condition: SQL) =>
  db.run(sql`
    INSERT INTO memory_states (item_id, algo_version, reps, created_at, updated_at)
    SELECT 'guarda', 'guarda', -1, '', '' WHERE ${condition}`);

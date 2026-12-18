import { eq } from 'drizzle-orm';
import type { Db } from '../client';
import { settings } from '../schema';

// Configurações em chave-valor (docs/04-dados.md). O banco guarda o JSON como veio;
// quem valida a chave e o valor é a borda (Zod na rota), porque as chaves ficam abertas.

// Valor da chave, ou `undefined` se ela ainda não foi gravada (quem chama usa o padrão).
export async function getSetting(db: Db, key: string): Promise<unknown> {
  const rows = await db
    .select({ valueJson: settings.valueJson })
    .from(settings)
    .where(eq(settings.key, key))
    .limit(1);
  return rows[0]?.valueJson;
}

// Grava ou troca o valor da chave. `updated_at` é renovado na troca.
export async function setSetting(db: Db, key: string, value: unknown): Promise<void> {
  const updatedAt = new Date().toISOString();
  await db
    .insert(settings)
    .values({ key, valueJson: value, updatedAt })
    .onConflictDoUpdate({ target: settings.key, set: { valueJson: value, updatedAt } });
}

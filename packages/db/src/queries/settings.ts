import { eq, sql } from 'drizzle-orm';
import type { Db } from '../client';
import { settings } from '../schema';

// Configurações em chave-valor (docs/04-dados.md). O banco guarda o JSON como veio;
// quem valida a chave e o valor é a borda (Zod na rota), porque as chaves ficam abertas.
// A exceção é `plano_do_dia`, validada em `chosen-plan.ts` (D-132).

// Valor da chave, ou `undefined` se ela ainda não foi gravada (quem chama usa o padrão).
export async function getSetting(db: Db, key: string): Promise<unknown> {
  const rows = await db
    .select({ valueJson: settings.valueJson })
    .from(settings)
    .where(eq(settings.key, key))
    .limit(1);
  return rows[0]?.valueJson;
}

export const TIMEZONE_KEY = 'fuso_horario';
export const DEFAULT_TIMEZONE = 'America/Sao_Paulo';

// O fuso do "dia" do usuário, a partir do valor gravado (`undefined` = o padrão).
// Fuso inválido falha: trocar pelo padrão em silêncio mudaria as provas.
export function parseTimezone(value: unknown): string {
  if (value === undefined) return DEFAULT_TIMEZONE;
  try {
    if (typeof value === 'string') {
      return new Intl.DateTimeFormat('en-CA', { timeZone: value }).resolvedOptions().timeZone;
    }
  } catch {
    // Cai na mensagem abaixo.
  }
  throw new Error(`Configuração "${TIMEZONE_KEY}" inválida: ${JSON.stringify(value)}`);
}

export async function getTimezone(db: Db): Promise<string> {
  return parseTimezone(await getSetting(db, TIMEZONE_KEY));
}

// Apaga a chave; apagar a que não existe não faz nada.
export async function deleteSetting(db: Db, key: string): Promise<void> {
  await db.delete(settings).where(eq(settings.key, key));
}

// Grava ou troca o valor da chave. `updated_at` é renovado na troca.
export async function setSetting(db: Db, key: string, value: unknown): Promise<void> {
  await setSettings(db, { [key]: value });
}

// Várias chaves de uma vez: ou todas entram, ou nenhuma.
export async function setSettings(db: Db, values: Record<string, unknown>): Promise<void> {
  const updatedAt = new Date().toISOString();
  const rows = Object.entries(values).map(([key, valueJson]) => ({ key, valueJson, updatedAt }));
  await db
    .insert(settings)
    .values(rows)
    .onConflictDoUpdate({
      target: settings.key,
      set: { valueJson: sql`excluded.value_json`, updatedAt },
    });
}

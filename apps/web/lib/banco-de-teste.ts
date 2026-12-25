import type { Db } from '@atelie/db';
import { openMigratedDrizzle, seedDatabase } from '@atelie/db/testing';

// Ajudante dos testes das rotas: banco em memória com o cenário do seed.
export const AGORA = '2026-12-15T15:00:00.000Z';

export async function bancoComSeed(): Promise<Db> {
  const db = await openMigratedDrizzle();
  await seedDatabase(db, AGORA);
  return db;
}

export const codigo = async (resposta: Response): Promise<string> =>
  ((await resposta.json()) as { error: { code: string } }).error.code;

/** Um POST ou PUT de JSON como o do navegador, na mesma origem. */
export const pedidoJson = (
  rota: string,
  method: string,
  corpo: unknown,
  cabecalhos: Record<string, string> = {},
) =>
  new Request(`http://localhost${rota}`, {
    method,
    headers: { 'Content-Type': 'application/json', Origin: 'http://localhost', ...cabecalhos },
    body: typeof corpo === 'string' ? corpo : JSON.stringify(corpo),
  });

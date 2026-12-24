import { createClient } from '@libsql/client';
import { drizzle } from 'drizzle-orm/libsql';
import * as schema from './schema';

export type Db = Awaited<ReturnType<typeof createDb>>;

// Abre o banco: `file:` no PC, no CI e no Docker; URL do Turso em produção
// (D-036). Quem lê DATABASE_URL é a borda (app ou comando), não este pacote.
export async function createDb(url: string, authToken?: string) {
  const client = createClient(authToken === undefined ? { url } : { url, authToken });
  // O SQLite não liga chave estrangeira por padrão (docs/04-dados.md). O libsql
  // já liga em toda conexão nova do pool; o PRAGMA explícito garante o mesmo
  // se isso mudar. O teste confere numa conexão nova, não só nesta.
  await client.execute('PRAGMA foreign_keys = ON');
  return drizzle(client, { schema });
}

// Códigos de quem não chegou ao banco, no arquivo local e no Turso.
const CONNECTION_CODES = new Set([
  'CLIENT_CLOSED',
  'HRANA_CLOSED_ERROR',
  'HRANA_WEBSOCKET_ERROR',
  'SERVER_ERROR',
  'SQLITE_BUSY',
  'SQLITE_CANTOPEN',
]);

/**
 * O banco está fora do ar? O resto (tabela que falta, regra violada) é defeito nosso. O
 * Drizzle guarda o erro do driver em `cause`; o arquivo que não abre vem sem código.
 */
export function isConnectionError(error: unknown): boolean {
  for (let e = error; e instanceof Error; e = e.cause) {
    if ('code' in e && typeof e.code === 'string' && CONNECTION_CODES.has(e.code)) return true;
    if (e.message.startsWith('ConnectionFailed(')) return true;
    if (e instanceof TypeError && e.message === 'fetch failed') return true;
  }
  return false;
}

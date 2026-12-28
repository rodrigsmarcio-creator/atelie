import { openMigratedDrizzle } from '@atelie/db/testing';
import type { Db } from '@atelie/db';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { codigo } from '../../lib/banco-de-teste';

let db: Db;
const abrirBanco = vi.hoisted(() => vi.fn());
vi.mock('../../lib/banco', () => ({ abrirBanco }));

beforeEach(async () => {
  db = await openMigratedDrizzle();
  abrirBanco.mockReset().mockResolvedValue(db);
});
afterEach(() => {
  db.$client.close();
  vi.unstubAllEnvs();
});

// O segundo argumento é o das rotas com ID no caminho (`skills/[id]`); as outras o ignoram.
type Rota = (request: Request, contexto: { params: Promise<{ id: string }> }) => Promise<Response>;
const contexto = { params: Promise.resolve({ id: 'X'.repeat(26) }) };
// Lidas da pasta, subpastas inclusive: rota nova entra sozinha nesta conferência. O `import()`
// com variável do Vite só desce um nível; o glob desce todos.
const modulos = import.meta.glob<Record<string, unknown>>('./**/route.ts');
const pastas = Object.keys(modulos)
  .map((caminho) => caminho.slice('./'.length, -'/route.ts'.length))
  .sort();
const metodos = async (pasta: string) => {
  const carregar = modulos[`./${pasta}/route.ts`];
  if (carregar === undefined) throw new Error(`rota sem arquivo: ${pasta}`);
  const modulo = await carregar();
  return ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'].flatMap((metodo) =>
    typeof modulo[metodo] === 'function' ? [[metodo, modulo[metodo] as Rota] as const] : [],
  );
};
const pedido = (host: string, method = 'GET') =>
  new Request('http://localhost/api/x', {
    method,
    headers: { Host: host, Origin: `http://${host}` },
  });

test('a pasta tem as rotas esperadas', () => {
  expect(pastas.length).toBeGreaterThanOrEqual(8);
  expect(pastas).toContain('session/plan');
  expect(pastas).toContain('skills/[id]');
});

test.each(pastas)('/api/%s recusa host desconhecido antes de abrir o banco', async (pasta) => {
  const achados = await metodos(pasta);
  expect(achados.length).toBeGreaterThan(0);
  for (const [metodo, rota] of achados) {
    for (const host of ['evil.example', 'evil.example:3000', 'localhost.evil.example']) {
      const resposta = await rota(pedido(host, metodo), contexto);
      expect([resposta.status, await codigo(resposta)]).toEqual([403, 'host_recusado']);
    }
  }
  expect(abrirBanco).not.toHaveBeenCalled();
});

test('atende no PC, em qualquer porta, e nos hosts da variável', async () => {
  const { GET } = await import('./progress/route');
  const status = async (host: string) => (await GET(pedido(host))).status;
  expect(await status('localhost:3000')).toBe(200);
  expect(await status('127.0.0.1:3917')).toBe(200);
  expect(await status('atelie.example')).toBe(403);
  vi.stubEnv('ATELIE_HOSTS', 'outro.example, Atelie.example');
  expect(await status('atelie.example')).toBe(200);
  expect(await status('atelie.example:81')).toBe(403);
  expect(await status('evil.example')).toBe(403);
  expect(await status('localhost:3000')).toBe(200);
});

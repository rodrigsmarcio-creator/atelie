import { isLocalFile } from './seed-cli';

// Roda uma vez, antes de qualquer teste (`globalSetup` do vitest.config.ts): com DATABASE_URL
// apontando para fora do PC, um teste que abrisse o banco do ambiente gravaria em dado real.

export function assertLocalDatabase(env: Record<string, string | undefined>): void {
  const url = env['DATABASE_URL'];
  // Sem a variável está tudo bem: os testes abrem os próprios bancos.
  if (url === undefined || url === '' || isLocalFile(url)) return;
  // Sem repetir o endereço: ele pode trazer credencial.
  throw new Error(
    'Os testes só rodam com DATABASE_URL vazia ou num arquivo local ' +
      '(ex.: file:./data/atelie.db). Nenhum teste rodou.',
  );
}

export default function setup(): void {
  assertLocalDatabase(process.env);
}

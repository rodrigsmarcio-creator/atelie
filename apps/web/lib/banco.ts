import { createDb, type Db } from '@atelie/db';

// Conexão única com o banco, aberta na primeira chamada. Só o servidor usa este arquivo.
// `file:` no PC e no Docker, URL do Turso em produção (D-036). O `next dev` roda com a pasta
// apps/web como base; por isso o padrão de desenvolvimento sobe duas pastas até data/.
const PADRAO_DESENVOLVIMENTO = 'file:../../data/atelie.db';

let conexao: Promise<Db> | undefined;

function lerDestino(): { url: string; authToken?: string } {
  const url = process.env['DATABASE_URL'];
  const authToken = process.env['DATABASE_AUTH_TOKEN'];
  if (url !== undefined && url !== '') {
    return authToken === undefined || authToken === '' ? { url } : { url, authToken };
  }
  if (process.env['NODE_ENV'] === 'production') {
    throw new Error('Defina DATABASE_URL (variável de ambiente do deploy).');
  }
  return { url: PADRAO_DESENVOLVIMENTO };
}

export function abrirBanco(): Promise<Db> {
  if (conexao === undefined) {
    const { url, authToken } = lerDestino();
    conexao = createDb(url, authToken).catch((erro: unknown) => {
      conexao = undefined; // a próxima chamada tenta abrir de novo
      throw erro;
    });
  }
  return conexao;
}

import { ULID_PATTERN } from '@atelie/db';
import { z } from 'zod';
import { PedidoRecusado } from './api-erro';
import { hostDe } from './api-host';

// Leitura e conferência do que chega nas rotas /api.

export const idSchema = z.string().regex(ULID_PATTERN);

// O corpo das rotas de JSON: folga para os textos do Márcio, sem aceitar qualquer tamanho.
const MAX_JSON_BYTES = 256 * 1024;

/**
 * Só mesma origem. O navegador manda `Origin` em toda gravação e a página não consegue
 * mudar. Sem ele (curl, teste), não é outro site.
 */
export function exigirMesmaOrigem(request: Request): void {
  const origem = request.headers.get('origin');
  if (origem === null) return;
  if (!URL.canParse(origem) || new URL(origem).host !== hostDe(request)) {
    throw new PedidoRecusado(403, 'origem_recusada', 'Este pedido veio de outro site.');
  }
}

/** O corpo inteiro, parando assim que passa do teto: `Content-Length` pode faltar ou mentir. */
export async function lerCorpo(request: Request, maximo: number): Promise<Uint8Array<ArrayBuffer>> {
  const partes: Uint8Array[] = [];
  let total = 0;
  const leitor = request.body?.getReader();
  while (leitor !== undefined) {
    const { done, value } = await leitor.read();
    if (done) break;
    total += value.byteLength;
    if (total > maximo) {
      await leitor.cancel();
      throw new PedidoRecusado(413, 'pedido_grande', 'O pedido passou do tamanho aceito.');
    }
    partes.push(value);
  }
  const corpo = new Uint8Array(total);
  let posicao = 0;
  for (const parte of partes) {
    corpo.set(parte, posicao);
    posicao += parte.byteLength;
  }
  return corpo;
}

/** Texto em UTF-8 estrito: byte inválido recusa, em vez de virar "�" no banco. */
export function decodificar(bytes: Uint8Array): string {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    throw new PedidoRecusado(400, 'texto_invalido', 'O texto precisa estar em UTF-8.');
  }
}

export function lerJson(texto: string): unknown {
  try {
    return JSON.parse(texto);
  } catch {
    throw new PedidoRecusado(400, 'json_invalido', 'O conteúdo precisa ser um JSON.');
  }
}

/**
 * Corpo JSON de uma gravação. Exige `application/json`: um formulário de outro site não
 * consegue mandar esse tipo sem o navegador pedir licença antes.
 */
export async function lerCorpoJson(request: Request): Promise<unknown> {
  exigirMesmaOrigem(request);
  const tipo = request.headers.get('content-type')?.split(';')[0]?.trim().toLowerCase();
  if (tipo !== 'application/json') {
    throw new PedidoRecusado(415, 'tipo_invalido', 'Envie o pedido como application/json.');
  }
  return lerJson(decodificar(await lerCorpo(request, MAX_JSON_BYTES)));
}

/** Confere a entrada; `mensagem` diz o que a rota aceita. */
export function conferir<Saida>(schema: z.ZodType<Saida>, entrada: unknown): Saida {
  const lido = schema.safeParse(entrada);
  if (lido.success) return lido.data;
  for (const problema of lido.error.issues) {
    if (problema.code === 'unrecognized_keys') {
      const campos = problema.keys.map((campo) => `"${campo}"`).join(', ');
      throw new PedidoRecusado(400, 'campo_desconhecido', `Campo não aceito: ${campos}.`);
    }
  }
  const campos = [...new Set(lido.error.issues.map((problema) => problema.path.join('.')))];
  const quais = campos.filter((campo) => campo !== '');
  throw new PedidoRecusado(
    400,
    'entrada_invalida',
    quais.length === 0 ? 'Pedido inválido.' : `Confira o valor de: ${quais.join(', ')}.`,
  );
}

/** Os parâmetros da URL. Repetido é recusado, para um valor não sumir em silêncio. */
export function conferirBusca<Saida>(schema: z.ZodType<Saida>, request: Request): Saida {
  const busca = [...new URL(request.url).searchParams];
  if (new Set(busca.map(([nome]) => nome)).size !== busca.length) {
    throw new PedidoRecusado(400, 'entrada_invalida', 'Há um parâmetro repetido na URL.');
  }
  return conferir(schema, Object.fromEntries(busca));
}

const caminhoComId = z.strictObject({ id: idSchema });

/** O ID que vem no caminho da rota (`/api/skills/[id]`); no Next 16, `params` é uma Promise. */
export async function conferirId(params: Promise<{ id: string }>): Promise<string> {
  return conferir(caminhoComId, await params).id;
}

import { isConnectionError } from '@atelie/db';
import { hostPermitido } from './api-host';

// Formato único de erro das rotas /api (skill atelie-web): { error: { code, message } }.
// `extra` acrescenta campos dentro de `error`, como a lista de problemas da importação.
export function respostaErro(
  status: number,
  code: string,
  message: string,
  extra: Record<string, unknown> = {},
): Response {
  return Response.json({ error: { code, message, ...extra } }, { status });
}

/** Recusa do pedido: a rota lança, e `rota` responde. */
export class PedidoRecusado extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly extra: Record<string, unknown> = {},
  ) {
    super(message);
  }
}

/**
 * A borda de toda rota: só atende em endereço conhecido, leitura inclusive; recusa vira a resposta dela; banco fora do ar é 503; o resto é
 * defeito nosso, 500. Só estes dois vão para o registro do servidor.
 */
export async function rota(
  request: Request,
  nome: string,
  responder: () => Promise<Response>,
): Promise<Response> {
  if (!hostPermitido(request)) {
    return respostaErro(403, 'host_recusado', 'O Ateliê não atende neste endereço.');
  }
  try {
    return await responder();
  } catch (erro) {
    if (erro instanceof PedidoRecusado) {
      return respostaErro(erro.status, erro.code, erro.message, erro.extra);
    }
    console.error(`${nome} falhou.`, erro);
    return isConnectionError(erro)
      ? respostaErro(503, 'banco_indisponivel', 'O banco não respondeu. Tente de novo.')
      : respostaErro(500, 'erro_interno', 'Algo deu errado no Ateliê. Confira antes de repetir.');
  }
}

import { openItem, type OpeningRefusal } from '@atelie/db';
import { z } from 'zod';
import { PedidoRecusado, rota } from '../../../lib/api-erro';
import { conferir, idSchema, lerCorpoJson } from '../../../lib/api-pedido';
import { abrirBanco } from '../../../lib/banco';

// Registra que uma questão foi aberta, pela hora do servidor (D-116, D-125). O `id` devolvido
// vai em `opening_id` no `POST /api/review`. É gravação: passa pela regra de mesma origem.
export const dynamic = 'force-dynamic';

const entrada = z.strictObject({ item_id: idSchema }).transform((lido) => lido.item_id);

const STATUS: Record<OpeningRefusal, number> = {
  item_inexistente: 404,
  item_arquivado: 409,
};

export function POST(request: Request): Promise<Response> {
  return rota(request, 'POST /api/openings', async () => {
    const itemId = conferir(entrada, await lerCorpoJson(request));
    const resultado = await openItem(await abrirBanco(), itemId, new Date().toISOString());
    if (resultado.status === 'recusada') {
      const { code, message } = resultado;
      throw new PedidoRecusado(STATUS[code], code, `A abertura não foi registrada: ${message}.`);
    }
    return Response.json(resultado.opening);
  });
}

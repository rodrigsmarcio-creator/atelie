import { getProblemRound } from '@atelie/db';
import { z } from 'zod';
import { PedidoRecusado, rota } from '../../../lib/api-erro';
import { conferirBusca, idSchema } from '../../../lib/api-pedido';
import { abrirBanco } from '../../../lib/banco';

// A rodada de problemas do Ofício: a que ficou no meio ou uma nova. Não grava nada: ela só
// existe no banco a partir da primeira resposta.
export const dynamic = 'force-dynamic';

const busca = z.strictObject({ skill: idSchema });

export function GET(request: Request): Promise<Response> {
  return rota(request, 'GET /api/round', async () => {
    const { skill } = conferirBusca(busca, request);
    const rodada = await getProblemRound(await abrirBanco(), new Date().toISOString(), skill);
    if (rodada === undefined) {
      throw new PedidoRecusado(404, 'oficio_inexistente', 'Esse Ofício não existe.');
    }
    return Response.json(rodada);
  });
}

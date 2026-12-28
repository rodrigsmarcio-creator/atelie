import { getSkillDetail } from '@atelie/db';
import { z } from 'zod';
import { PedidoRecusado, rota } from '../../../../lib/api-erro';
import { conferirBusca, conferirId } from '../../../../lib/api-pedido';
import { abrirBanco } from '../../../../lib/banco';

// O Ofício aberto no Praticar e na Ficha: o texto de estudo, os materiais ligados e o
// progresso de cada dimensão (D-145, D-146). Só lê.
export const dynamic = 'force-dynamic';

export function GET(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
): Promise<Response> {
  return rota(request, 'GET /api/skills/[id]', async () => {
    conferirBusca(z.strictObject({}), request);
    const id = await conferirId(params);
    const oficio = await getSkillDetail(await abrirBanco(), id, new Date().toISOString());
    if (oficio === undefined) {
      throw new PedidoRecusado(404, 'oficio_inexistente', 'Esse Ofício não existe.');
    }
    return Response.json(oficio);
  });
}

import { listSkills } from '@atelie/db';
import { z } from 'zod';
import { PedidoRecusado, rota } from '../../../lib/api-erro';
import { conferirBusca, idSchema } from '../../../lib/api-pedido';
import { abrirBanco } from '../../../lib/banco';

export const dynamic = 'force-dynamic';

const busca = z.strictObject({ subject: idSchema.optional() });

export function GET(request: Request): Promise<Response> {
  return rota(request, 'GET /api/skills', async () => {
    const { subject } = conferirBusca(busca, request);
    const lista = await listSkills(await abrirBanco(), new Date().toISOString(), subject);
    if (lista === undefined) {
      throw new PedidoRecusado(404, 'materia_inexistente', 'Essa matéria não existe.');
    }
    return Response.json(lista);
  });
}

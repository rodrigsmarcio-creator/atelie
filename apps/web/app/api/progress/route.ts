import { getProgress } from '@atelie/db';
import { z } from 'zod';
import { rota } from '../../../lib/api-erro';
import { conferirBusca } from '../../../lib/api-pedido';
import { abrirBanco } from '../../../lib/banco';

export const dynamic = 'force-dynamic';

export function GET(request: Request): Promise<Response> {
  return rota(request, 'GET /api/progress', async () => {
    conferirBusca(z.strictObject({}), request);
    return Response.json(await getProgress(await abrirBanco(), new Date().toISOString()));
  });
}

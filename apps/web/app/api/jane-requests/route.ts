import { getJaneRequests } from '@atelie/db';
import { z } from 'zod';
import { rota } from '../../../lib/api-erro';
import { conferirBusca } from '../../../lib/api-pedido';
import { abrirBanco } from '../../../lib/banco';

export const dynamic = 'force-dynamic';

// O que pedir à Jane pelo Duet (D-134, D-137): `{ requests, prompt }`. Só lê: não grava plano.
// Sem paginação: a lista cabe em um aviso por Ofício candidato mais um.
export function GET(request: Request): Promise<Response> {
  return rota(request, 'GET /api/jane-requests', async () => {
    conferirBusca(z.strictObject({}), request);
    const { requests, prompt } = await getJaneRequests(
      await abrirBanco(),
      new Date().toISOString(),
    );
    return Response.json({ requests, prompt });
  });
}

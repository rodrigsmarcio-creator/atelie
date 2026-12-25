import { getDaySession } from '@atelie/db';
import { z } from 'zod';
import { rota } from '../../../lib/api-erro';
import { conferirBusca } from '../../../lib/api-pedido';
import { abrirBanco } from '../../../lib/banco';

export const dynamic = 'force-dynamic';

const busca = z.strictObject({ mode: z.enum(['completa', 'curta']) });

// O `planId` devolvido é o `session_id` das respostas dadas nesta sessão.
export function GET(request: Request): Promise<Response> {
  return rota(request, 'GET /api/session', async () => {
    const { mode } = conferirBusca(busca, request);
    return Response.json(await getDaySession(await abrirBanco(), new Date().toISOString(), mode));
  });
}

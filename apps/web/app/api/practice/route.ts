import { getFreePractice } from '@atelie/db';
import { z } from 'zod';
import { rota } from '../../../lib/api-erro';
import { conferirBusca } from '../../../lib/api-pedido';
import { abrirBanco } from '../../../lib/banco';

export const dynamic = 'force-dynamic';

// O modo é o da sessão do dia; com o plano escolhido de hoje, vale a escolha (D-132).
const busca = z.strictObject({ mode: z.enum(['completa', 'curta']).default('completa') });

// A prática livre de agora (D-151): só os IDs, quando a sessão do dia não tem mais nada. A
// resposta vai a `POST /api/review` com `free_practice: true`.
export function GET(request: Request): Promise<Response> {
  return rota(request, 'GET /api/practice', async () => {
    const { mode } = conferirBusca(busca, request);
    return Response.json(await getFreePractice(await abrirBanco(), new Date().toISOString(), mode));
  });
}

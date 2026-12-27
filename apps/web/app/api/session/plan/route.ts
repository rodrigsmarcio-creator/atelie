import { clearDayPlan, customPlanSchema, saveChosenPlan } from '@atelie/db';
import { z } from 'zod';
import { rota } from '../../../../lib/api-erro';
import {
  conferir,
  conferirBusca,
  exigirMesmaOrigem,
  lerCorpoJson,
} from '../../../../lib/api-pedido';
import { abrirBanco } from '../../../../lib/banco';

export const dynamic = 'force-dynamic';

const busca = z.strictObject({ mode: z.enum(['completa', 'curta']) });

/**
 * Guarda o plano que o aluno escolheu para hoje e devolve a sessão dele, no formato do
 * `GET /api/session` (D-133). Só o formato é conferido: valor estranho o Gregor ajusta, com
 * motivo (D-118). Só o modo, ou `{}`, não apaga a escolha (D-139): com ela, troca só o modo; o
 * "Começar" pode mandar sempre o PUT.
 */
export function PUT(request: Request): Promise<Response> {
  return rota(request, 'PUT /api/session/plan', async () => {
    const plano = conferir(customPlanSchema, await lerCorpoJson(request));
    return Response.json(await saveChosenPlan(await abrirBanco(), new Date().toISOString(), plano));
  });
}

/**
 * Apaga a escolha de hoje ("Usar o recomendado", D-139) e devolve a sessão no formato do
 * `GET /api/session?mode=`. Idempotente: sem escolha, dá o mesmo.
 */
export function DELETE(request: Request): Promise<Response> {
  return rota(request, 'DELETE /api/session/plan', async () => {
    exigirMesmaOrigem(request);
    const { mode } = conferirBusca(busca, request);
    return Response.json(await clearDayPlan(await abrirBanco(), new Date().toISOString(), mode));
  });
}

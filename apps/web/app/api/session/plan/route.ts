import { customPlanSchema, saveChosenPlan } from '@atelie/db';
import { rota } from '../../../../lib/api-erro';
import { conferir, lerCorpoJson } from '../../../../lib/api-pedido';
import { abrirBanco } from '../../../../lib/banco';

export const dynamic = 'force-dynamic';

/**
 * Guarda o plano que o aluno escolheu para hoje e devolve a sessão dele, no formato do
 * `GET /api/session` (D-133). Só o formato é conferido: valor estranho o Gregor ajusta, com
 * motivo (D-118). Só o modo, ou `{}`, apaga a escolha.
 */
export function PUT(request: Request): Promise<Response> {
  return rota(request, 'PUT /api/session/plan', async () => {
    const plano = conferir(customPlanSchema, await lerCorpoJson(request));
    return Response.json(await saveChosenPlan(await abrirBanco(), new Date().toISOString(), plano));
  });
}

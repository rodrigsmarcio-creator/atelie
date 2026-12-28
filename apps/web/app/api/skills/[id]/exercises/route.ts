import { getSkillExercises } from '@atelie/db';
import { z } from 'zod';
import { PedidoRecusado, rota } from '../../../../../lib/api-erro';
import { conferirBusca, conferirId } from '../../../../../lib/api-pedido';
import { abrirBanco } from '../../../../../lib/banco';

// A lista de exercícios de qualquer Ofício aberto pela Fila de hoje (D-147): no bloco 2, a da
// sessão; fora dele, com o tempo estimado do Ofício (D-142). Só lê: a sessão é refeita na hora
// do plano já gravado, sem gravar plano nem tentativa. A tela pede de novo a cada resposta.
export const dynamic = 'force-dynamic';

const busca = z.strictObject({ mode: z.enum(['completa', 'curta']).default('completa') });

export function GET(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
): Promise<Response> {
  return rota(request, 'GET /api/skills/[id]/exercises', async () => {
    const { mode } = conferirBusca(busca, request);
    const id = await conferirId(params);
    const lista = await getSkillExercises(await abrirBanco(), new Date().toISOString(), id, mode);
    switch (lista.status) {
      case 'inexistente':
        throw new PedidoRecusado(404, 'oficio_inexistente', 'Esse Ofício não existe.');
      case 'materia_arquivada':
        throw new PedidoRecusado(
          409,
          'materia_arquivada',
          'A matéria desse Ofício está arquivada.',
        );
      case 'bloqueado':
        throw new PedidoRecusado(409, 'oficio_bloqueado', 'Esse Ofício ainda está bloqueado.', {
          reason: lista.reason,
        });
      case 'ok':
        return Response.json({
          skillId: lista.skillId,
          skillName: lista.skillName,
          inSession: lista.inSession,
          minutes: lista.minutes,
          learnMinutes: lista.learnMinutes,
          reason: lista.reason,
          exercises: lista.exercises,
        });
    }
  });
}

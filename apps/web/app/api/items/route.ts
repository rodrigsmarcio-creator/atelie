import { listDueItems, listItems, listItemsByIds } from '@atelie/db';
import { z } from 'zod';
import { rota } from '../../../lib/api-erro';
import { conferirBusca, idSchema } from '../../../lib/api-pedido';
import { abrirBanco } from '../../../lib/banco';

export const dynamic = 'force-dynamic';

const busca = z
  .strictObject({
    skill: idSchema.optional(),
    kind: z.enum(['multipla_escolha', 'cartao', 'aberta']).optional(),
    due: z.enum(['true', 'false']).optional(),
    limit: z.coerce.number().int().min(1).max(100).default(50),
    cursor: idSchema.optional(),
  })
  // A lista de vencidos não tem página seguinte: encolhe a cada resposta.
  .refine(({ due, cursor }) => due !== 'true' || cursor === undefined, { path: ['cursor'] });

// Até 100 IDs separados por vírgula, sem repetir, e sem os outros filtros (D-149).
const porIds = z.strictObject({
  ids: z
    .string()
    .transform((texto) => texto.split(','))
    .pipe(z.array(idSchema).min(1).max(100))
    .refine((ids) => new Set(ids).size === ids.length),
});

export function GET(request: Request): Promise<Response> {
  return rota(request, 'GET /api/items', async () => {
    if (new URL(request.url).searchParams.has('ids')) {
      const { ids } = conferirBusca(porIds, request);
      return Response.json(await listItemsByIds(await abrirBanco(), ids));
    }
    const { skill, kind, due, limit, cursor } = conferirBusca(busca, request);
    const db = await abrirBanco();
    return Response.json(
      due === 'true'
        ? await listDueItems(db, new Date().toISOString(), { skillId: skill, kind, limit })
        : await listItems(db, { skillId: skill, kind, limit, cursor }),
    );
  });
}

import { isStorableText, recordReview, type ReviewRefusal } from '@atelie/db';
import { z } from 'zod';
import { PedidoRecusado, rota } from '../../../lib/api-erro';
import { conferir, idSchema, lerCorpoJson } from '../../../lib/api-pedido';
import { abrirBanco } from '../../../lib/banco';

// A única porta de evidência: nenhuma outra rota escreve em `review_logs`.
export const dynamic = 'force-dynamic';

// O ULID da tentativa nasce no app, então aqui vale o formato estrito.
const ulidEstrito = z.string().regex(/^[0-7][0-9A-HJKMNP-TV-Z]{25}$/);
const UM_DIA_MS = 24 * 60 * 60 * 1000;

// Sem o que o banco corta ou troca: senão o reenvio do mesmo texto pareceria outro.
const texto = (maximo: number) => z.string().max(maximo).refine(isStorableText);

// Tetos de texto: hipótese, com folga para uma explicação longa (D-102).
const entrada = z
  .strictObject({
    id: ulidEstrito,
    item_id: idSchema,
    mode: z.enum(['prova', 'retoque', 'sessao', 'simulado']),
    // Acima de um dia é gravado como um dia, que quer dizer "24 h ou mais" (D-105).
    answer_ms: z.int().min(0),
    viewed_solution: z.boolean().default(false),
    timed: z.boolean().default(false),
    choices: z.array(z.int().min(0).max(3)).min(1).max(3).optional(),
    correct: z.boolean().optional(),
    grade: z.literal([1, 2, 3, 4]).optional(),
    response: texto(10_000).optional(),
    followup_answer: texto(5_000).optional(),
    reasoning: texto(5_000).optional(),
    round_id: idSchema.optional(),
    session_id: idSchema.optional(),
    // Abertura devolvida por `POST /api/openings` (D-125); sem ela, vale a hora do envio.
    opening_id: idSchema.optional(),
    // Prática livre (D-151): conta só para a ofensiva; o item vem de `GET /api/practice`.
    free_practice: z.boolean().default(false),
  })
  .transform((lido) => ({
    id: lido.id,
    itemId: lido.item_id,
    mode: lido.mode,
    answerMs: Math.min(lido.answer_ms, UM_DIA_MS),
    viewedSolution: lido.viewed_solution,
    timed: lido.timed,
    choices: lido.choices,
    correct: lido.correct,
    grade: lido.grade,
    response: lido.response,
    followupAnswer: lido.followup_answer,
    reasoning: lido.reasoning,
    roundId: lido.round_id,
    sessionId: lido.session_id,
    openingId: lido.opening_id,
    freePractice: lido.free_practice,
  }));

const STATUS: Record<ReviewRefusal, number> = {
  item_inexistente: 404,
  item_arquivado: 409,
  campos_do_item: 400,
  rodada_invalida: 409,
  tentativa_diferente: 409,
  abertura_invalida: 409,
  fora_da_pratica_livre: 409,
  conflito: 409,
};

export function POST(request: Request): Promise<Response> {
  return rota(request, 'POST /api/review', async () => {
    const resposta = conferir(entrada, await lerCorpoJson(request));
    const resultado = await recordReview(await abrirBanco(), resposta, new Date().toISOString());
    if (resultado.status === 'recusada') {
      const { code, message } = resultado;
      throw new PedidoRecusado(STATUS[code], code, `A resposta não foi gravada: ${message}.`);
    }
    return Response.json(resultado.outcome);
  });
}

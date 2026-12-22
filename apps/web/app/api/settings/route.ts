import { getSetting, setSetting } from '@atelie/db';
import { z } from 'zod';
import { respostaErro } from '../../../lib/api-erro';
import { abrirBanco } from '../../../lib/banco';
import { CHAVE_TEMA } from '../../../lib/tema-servidor';
import { TEMAS, temaOuPadrao } from '../../../lib/temas';

// Só a paleta por enquanto (ATL-78). O ATL-83 acrescenta as outras chaves (fuso horário etc.).
// Mesma origem apenas: não há cabeçalho CORS. O login (ATL-85) protege esta rota depois.
export const dynamic = 'force-dynamic';

const entrada = z.strictObject({
  tema: z.enum(TEMAS.map((t) => t.id) as [string, ...string[]]),
});

export async function GET(): Promise<Response> {
  try {
    const tema = temaOuPadrao(await getSetting(await abrirBanco(), CHAVE_TEMA));
    return Response.json({ tema });
  } catch (erro) {
    console.error('GET /api/settings falhou.', erro);
    return respostaErro(
      500,
      'banco_indisponivel',
      'Não consegui ler a configuração. Tente de novo.',
    );
  }
}

export async function PUT(request: Request): Promise<Response> {
  let corpo: unknown;
  try {
    corpo = await request.json();
  } catch {
    return respostaErro(400, 'json_invalido', 'O corpo do pedido precisa ser um JSON.');
  }
  const lido = entrada.safeParse(corpo);
  if (!lido.success) {
    if (lido.error.issues.some((problema) => problema.code === 'unrecognized_keys')) {
      return respostaErro(400, 'campo_desconhecido', 'O pedido aceita só o campo "tema".');
    }
    const validas = TEMAS.map((t) => t.id).join(', ');
    return respostaErro(400, 'tema_invalido', `Escolha uma paleta válida: ${validas}.`);
  }
  try {
    await setSetting(await abrirBanco(), CHAVE_TEMA, lido.data.tema);
    return Response.json({ tema: lido.data.tema });
  } catch (erro) {
    console.error('PUT /api/settings falhou.', erro);
    return respostaErro(500, 'banco_indisponivel', 'Não consegui salvar a paleta. Tente de novo.');
  }
}

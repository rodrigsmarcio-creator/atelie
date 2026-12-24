import { getSetting, getTimezone, parseTimezone, setSettings, TIMEZONE_KEY } from '@atelie/db';
import { z } from 'zod';
import { PedidoRecusado, rota } from '../../../lib/api-erro';
import { conferir, lerCorpoJson } from '../../../lib/api-pedido';
import { abrirBanco } from '../../../lib/banco';
import { CHAVE_TEMA } from '../../../lib/tema-servidor';
import { ehTema, TEMAS, temaOuPadrao } from '../../../lib/temas';

// O login (ATL-85) protege esta rota depois.
export const dynamic = 'force-dynamic';

const entrada = z
  .strictObject({ [CHAVE_TEMA]: z.unknown(), [TIMEZONE_KEY]: z.unknown() })
  .partial();

async function lerConfiguracao(): Promise<Response> {
  const db = await abrirBanco();
  return Response.json({
    tema: temaOuPadrao(await getSetting(db, CHAVE_TEMA)),
    fuso_horario: await getTimezone(db),
  });
}

function conferirFuso(valor: unknown): string {
  try {
    return parseTimezone(valor);
  } catch {
    throw new PedidoRecusado(
      400,
      'fuso_invalido',
      'Escolha um fuso válido, como America/Sao_Paulo.',
    );
  }
}

export function GET(request: Request): Promise<Response> {
  return rota(request, 'GET /api/settings', lerConfiguracao);
}

// Aceita uma configuração ou as duas; a que não veio fica como está.
export function PUT(request: Request): Promise<Response> {
  return rota(request, 'PUT /api/settings', async () => {
    const { tema, fuso_horario: fuso } = conferir(entrada, await lerCorpoJson(request));
    if (tema === undefined && fuso === undefined) {
      throw new PedidoRecusado(400, 'entrada_invalida', 'Mande "tema", "fuso_horario" ou os dois.');
    }
    if (tema !== undefined && !ehTema(tema)) {
      const validas = TEMAS.map((t) => t.id).join(', ');
      throw new PedidoRecusado(400, 'tema_invalido', `Escolha uma paleta válida: ${validas}.`);
    }
    await setSettings(await abrirBanco(), {
      ...(tema === undefined ? {} : { [CHAVE_TEMA]: tema }),
      ...(fuso === undefined ? {} : { [TIMEZONE_KEY]: conferirFuso(fuso) }),
    });
    return lerConfiguracao();
  });
}

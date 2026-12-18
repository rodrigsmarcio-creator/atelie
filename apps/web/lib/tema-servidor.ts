import { getSetting } from '@atelie/db';
import { abrirBanco } from './banco';
import { TEMA_PADRAO, temaOuPadrao, type TemaId } from './temas';

export const CHAVE_TEMA = 'tema';

// Paleta salva em `settings.tema`. Sem valor gravado (primeiro acesso) ou com valor que
// não é paleta conhecida, vale o padrão. Se o banco não abrir, o app não pode ficar sem
// tela: registra o erro no servidor e usa o padrão, que é o que o usuário já veria.
export async function lerTema(): Promise<TemaId> {
  try {
    return temaOuPadrao(await getSetting(await abrirBanco(), CHAVE_TEMA));
  } catch (erro) {
    console.error('Não foi possível ler settings.tema; usando o padrão.', erro);
    return TEMA_PADRAO;
  }
}

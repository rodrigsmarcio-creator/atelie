import { expect, test, vi } from 'vitest';

vi.mock('../lib/tema-servidor', () => ({ lerTema: () => Promise.resolve('verde') }));

import HomePage from './page';

// Sem jsdom nem Testing Library por enquanto; entram com o ATL-79 (casca e telas).
test('a página inicial renderiza um <main> com a paleta lida do servidor', async () => {
  const pagina = await HomePage();
  expect(pagina.type).toBe('main');
  const seletor = (
    pagina.props as { children: Array<{ props?: { temaInicial?: string } }> }
  ).children
    .map((filho) => filho.props?.temaInicial)
    .find((valor) => valor !== undefined);
  expect(seletor).toBe('verde');
});

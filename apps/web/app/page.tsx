import { Ornamento } from '../components/ornamento';
import { SeletorPaleta } from '../components/configuracao/seletor-paleta';
import { lerTema } from '../lib/tema-servidor';

export const dynamic = 'force-dynamic';

// Página provisória: a casca (rail, menu, abas) chega no ATL-79. Por ora mostra a marca, o
// ornamento da paleta ativa e o botão que abre a Configuração.
export default async function HomePage() {
  const tema = await lerTema();
  return (
    <main className="mx-auto flex min-h-dvh max-w-3xl flex-col items-start justify-center gap-6 px-4 py-10">
      <Ornamento className="w-10" />
      <h1 className="font-title text-4xl font-bold">Ateliê</h1>
      <SeletorPaleta temaInicial={tema} />
    </main>
  );
}

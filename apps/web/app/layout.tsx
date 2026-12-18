import type { Metadata, Viewport } from 'next';
import { Libre_Baskerville, Montserrat } from 'next/font/google';
import type { ReactNode } from 'react';
import { lerTema } from '../lib/tema-servidor';
import './globals.css';

// Fontes atreladas à paleta (D-040): Montserrat no texto de todas; Libre Baskerville só nos
// títulos da G. Baixadas no build e servidas pelo próprio app, sem chamar o Google no navegador.
const montserrat = Montserrat({
  subsets: ['latin'],
  weight: ['400', '500', '600', '700', '800'],
  variable: '--font-montserrat',
  display: 'swap',
});
const baskerville = Libre_Baskerville({
  subsets: ['latin'],
  weight: ['400', '700'],
  variable: '--font-baskerville',
  display: 'swap',
});

export const metadata: Metadata = {
  title: 'Ateliê',
};

export const viewport: Viewport = {
  colorScheme: 'dark',
};

// A paleta vem do banco a cada acesso: sem isto o Next montaria a página no build, sem banco.
export const dynamic = 'force-dynamic';

export default async function RootLayout({ children }: { children: ReactNode }) {
  const tema = await lerTema();
  return (
    <html
      lang="pt-BR"
      data-theme={tema}
      className={`${montserrat.variable} ${baskerville.variable}`}
    >
      <body>{children}</body>
    </html>
  );
}

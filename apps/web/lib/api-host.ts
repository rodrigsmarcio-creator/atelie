// Endereços em que as rotas /api atendem. Sem isto, um site cujo domínio passe a apontar para
// 127.0.0.1 (DNS rebinding) seria "mesma origem" para o navegador e leria e gravaria no banco.
const LOCAL = /^(localhost|127\.0\.0\.1)(:\d{1,5})?$/;

/** Hosts do deploy, separados por vírgula, como `atelie.example` (D-097). */
export const VARIAVEL_HOSTS = 'ATELIE_HOSTS';

export const hostDe = (request: Request): string =>
  (request.headers.get('host') ?? new URL(request.url).host).toLowerCase();

export function hostPermitido(request: Request): boolean {
  const host = hostDe(request);
  const extras = (process.env[VARIAVEL_HOSTS] ?? '')
    .split(',')
    .map((extra) => extra.trim().toLowerCase())
    .filter((extra) => extra !== '');
  return LOCAL.test(host) || extras.includes(host);
}

// Formato único de erro das rotas /api (skill atelie-web): { error: { code, message } }.
export function respostaErro(status: number, code: string, message: string): Response {
  return Response.json({ error: { code, message } }, { status });
}

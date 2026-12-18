// As três paletas escuras do Ateliê (docs/05-atelie.md, D-025). Os valores das cores
// moram em app/globals.css; aqui ficam só os nomes, para o servidor, a API e o seletor
// falarem a mesma língua. `settings.tema` guarda o `id`.
export const TEMAS = [
  { id: 'tokyo', paleta: 'E', nome: 'Tokyo e âmbar', ideia: 'Roxo-noite com acento rosa e âmbar' },
  {
    id: 'borgonha',
    paleta: 'G',
    nome: 'Borgonha e ouro',
    ideia: 'A padrão: vinho, ouro e serifa nos títulos',
  },
  { id: 'verde', paleta: 'H', nome: 'Verde e ouro', ideia: 'Verde escuro com detalhes dourados' },
] as const;

export type TemaId = (typeof TEMAS)[number]['id'];

export const TEMA_PADRAO: TemaId = 'borgonha';

export function ehTema(valor: unknown): valor is TemaId {
  return TEMAS.some((t) => t.id === valor);
}

// Valor vindo do banco (ou de qualquer borda) que não seja uma paleta conhecida cai no padrão.
export function temaOuPadrao(valor: unknown): TemaId {
  return ehTema(valor) ? valor : TEMA_PADRAO;
}

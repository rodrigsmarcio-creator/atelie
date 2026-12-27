import { OPENING_TOLERANCE_MINUTES } from './params';
import type { Attempt, ISODate } from './types';

export const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * O dia de calendário do usuário em `AAAA-MM-DD` (o formato do `en-CA`): a chave do dia nos
 * nomes de arquivo, no plano escolhido e no hash do plano (D-099). O formatador é criado uma
 * vez por fuso; a função devolvida serve a muitas datas.
 */
export function dayKeyOf(timezone: string): (at: ISODate) => string {
  const format = new Intl.DateTimeFormat('en-CA', {
    timeZone: timezone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  });
  return (at) => format.format(new Date(at));
}

/**
 * O dia de calendário do usuário, como número de dias corridos: serve para comparar e
 * subtrair. O dia em UTC viraria às 21h de São Paulo (D-090).
 */
export function calendarDays(timezone: string): (at: ISODate) => number {
  const dayKey = dayKeyOf(timezone);
  return (at) => Date.parse(`${dayKey(at)}T00:00:00.000Z`) / DAY_MS;
}

// O envio (`at`) e a abertura registrada pelo servidor (`openedAt`) de uma tentativa.
export type TimedAttempt = Pick<Attempt, 'at' | 'openedAt'>;

function countedAtWith(dayOf: (at: ISODate) => number) {
  return ({ at, openedAt }: TimedAttempt): ISODate => {
    if (openedAt === undefined || openedAt === null) return at;
    const early = Date.parse(at) - Date.parse(openedAt);
    const fromYesterday = dayOf(openedAt) === dayOf(at) - 1;
    return fromYesterday && early >= 0 && early <= OPENING_TOLERANCE_MINUTES * 60_000
      ? openedAt
      : at;
  };
}

/**
 * O instante que vale para o dia da tentativa (D-116, D-126): a abertura, quando é do dia
 * anterior ao do envio no fuso e veio até `OPENING_TOLERANCE_MINUTES` antes dele; senão o envio.
 * Abertura no mesmo dia, ou de dois dias antes, devolve o envio.
 */
export function countedAt(attempt: TimedAttempt, timezone: string): ISODate {
  return countedAtWith(calendarDays(timezone))(attempt);
}

/** O dia de calendário de `countedAt`, como em `calendarDays`. Serve a toda regra por dia. */
export function attemptDays(timezone: string): (attempt: TimedAttempt) => number {
  const dayOf = calendarDays(timezone);
  const counted = countedAtWith(dayOf);
  return (attempt) => dayOf(counted(attempt));
}

/**
 * A tentativa é de `day` para não repetir o que ele acabou de fazer: o dia contado ou o dia
 * do envio é `day` (D-126). Uma resposta das 00h05 aberta às 23h50 conta ontem, mas também
 * tira o item do plano refeito de hoje.
 */
export function touchesDay(timezone: string): (attempt: TimedAttempt, day: number) => boolean {
  const dayOf = calendarDays(timezone);
  const attemptDay = attemptDays(timezone);
  return (attempt, day) => dayOf(attempt.at) === day || attemptDay(attempt) === day;
}

import type { ISODate } from './types';

export const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * O dia de calendário do usuário, como número de dias corridos: serve para comparar e
 * subtrair. O dia em UTC viraria às 21h de São Paulo (D-090).
 */
export function calendarDays(timezone: string): (at: ISODate) => number {
  const format = new Intl.DateTimeFormat('en-CA', {
    timeZone: timezone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  });
  return (at) => Date.parse(`${format.format(new Date(at))}T00:00:00.000Z`) / DAY_MS;
}

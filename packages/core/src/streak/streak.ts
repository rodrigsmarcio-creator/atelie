import { attemptDays, calendarDays, type TimedAttempt } from '../calendar';
import type { ISODate, Streak } from '../types';

// Ofensiva: dias seguidos com ao menos uma tentativa (docs/03-gregor.md, seção 6; C-16).

/**
 * Qualquer tentativa conta: certa, errada, de cartão ou com solução vista (D-021). O dia é
 * o da tentativa no `timezone` (`attemptDays`: a abertura de ontem perto da meia-noite conta
 * ontem, D-126), e tentativa enviada depois de `now` não conta (D-095). Sem tentativa hoje,
 * `current` é a sequência que terminou ontem: o dia ainda não acabou.
 */
export function streak(attempts: readonly TimedAttempt[], now: ISODate, timezone: string): Streak {
  const today = calendarDays(timezone)(now);
  const dayOf = attemptDays(timezone);
  const past = attempts.filter(({ at }) => Date.parse(at) <= Date.parse(now));
  const days = [...new Set(past.map(dayOf))].sort((a, b) => a - b);

  let last = -Infinity;
  let run = 0;
  let best = 0;
  for (const day of days) {
    run = day === last + 1 ? run + 1 : 1;
    best = Math.max(best, run);
    last = day;
  }
  return { current: last >= today - 1 ? run : 0, best, activeToday: last === today };
}

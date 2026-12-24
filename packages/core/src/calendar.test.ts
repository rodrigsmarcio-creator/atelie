import { expect, test } from 'vitest';
import { calendarDays } from './calendar';

test.each([
  ['23h59 e 00h01 em São Paulo', 'America/Sao_Paulo', '02:59', '03:01', 1],
  ['a virada do dia em UTC não conta em São Paulo', 'America/Sao_Paulo', '00:01', '02:59', 0],
  ['em Tóquio, o dia vira às 15h UTC', 'Asia/Tokyo', '14:59', '15:01', 1],
])('%s', (_name, timezone, before, after, expected) => {
  const dayOf = calendarDays(timezone);
  expect(dayOf(`2026-12-16T${after}:00.000Z`) - dayOf(`2026-12-16T${before}:00.000Z`)).toBe(
    expected,
  );
});

test('atravessa mês e ano', () => {
  const dayOf = calendarDays('America/Sao_Paulo');
  expect(dayOf('2027-01-01T15:00:00.000Z') - dayOf('2026-12-30T15:00:00.000Z')).toBe(2);
});

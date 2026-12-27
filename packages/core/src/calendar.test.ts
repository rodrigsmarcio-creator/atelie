import { describe, expect, test } from 'vitest';
import { attemptDays, calendarDays, countedAt, dayKeyOf, touchesDay } from './calendar';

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

describe('dayKeyOf: o dia do usuário em AAAA-MM-DD', () => {
  test.each([
    [
      '02:30 UTC ainda é o dia anterior em São Paulo',
      'America/Sao_Paulo',
      '2026-12-16T02:30:00.000Z',
      '2026-12-15',
    ],
    [
      '03:00 UTC já é o dia em São Paulo',
      'America/Sao_Paulo',
      '2026-12-16T03:00:00.000Z',
      '2026-12-16',
    ],
    [
      'em Tóquio, 15h UTC já é o dia seguinte',
      'Asia/Tokyo',
      '2026-12-31T15:00:00.000Z',
      '2027-01-01',
    ],
    ['mês e dia com 2 dígitos', 'America/Sao_Paulo', '2027-03-05T15:00:00.000Z', '2027-03-05'],
  ])('%s', (_name, timezone, at, expected) => {
    expect(dayKeyOf(timezone)(at)).toBe(expected);
  });

  test('calendarDays conta os mesmos dias', () => {
    const at = '2026-12-16T02:30:00.000Z';
    expect(calendarDays(TZ)(at)).toBe(Date.parse(`${dayKeyOf(TZ)(at)}T00:00:00.000Z`) / 86_400_000);
  });
});

// Datas fixas em UTC; São Paulo é UTC−3. 02:50Z do dia 16 = 23h50 do dia 15.
const TZ = 'America/Sao_Paulo';
const SENT = '2026-12-16T03:05:00.000Z'; // 00h05 do dia 16

describe('countedAt: o instante que vale para o dia da tentativa (D-126)', () => {
  test.each<[string, string | null | undefined, string]>([
    ['sem abertura', undefined, SENT],
    ['abertura nula', null, SENT],
    [
      'aberta às 23h50 da véspera: conta a abertura',
      '2026-12-16T02:50:00.000Z',
      '2026-12-16T02:50:00.000Z',
    ],
    [
      'aberta 120 min antes, às 22h05: conta a abertura',
      '2026-12-16T01:05:00.000Z',
      '2026-12-16T01:05:00.000Z',
    ],
    ['aberta 121 min antes, às 22h04: conta o envio', '2026-12-16T01:04:00.000Z', SENT],
    ['aberta no mesmo dia, à meia-noite: conta o envio', '2026-12-16T03:00:00.000Z', SENT],
    ['aberta dois dias antes, às 23h59: conta o envio', '2026-12-15T02:59:00.000Z', SENT],
  ])('%s', (_name, openedAt, expected) => {
    const attempt = openedAt === undefined ? { at: SENT } : { at: SENT, openedAt };
    expect(countedAt(attempt, TZ)).toBe(expected);
  });

  test('abertura posterior ao envio não puxa o dia', () => {
    expect(countedAt({ at: '2026-12-16T02:50:00.000Z', openedAt: SENT }, TZ)).toBe(
      '2026-12-16T02:50:00.000Z',
    );
  });

  test('attemptDays dá o dia do instante que vale', () => {
    const dayOf = calendarDays(TZ);
    const attemptDay = attemptDays(TZ);
    expect(attemptDay({ at: SENT, openedAt: '2026-12-16T02:50:00.000Z' })).toBe(dayOf(SENT) - 1);
    expect(attemptDay({ at: SENT })).toBe(dayOf(SENT));
  });

  test('touchesDay vale para o dia contado e para o dia do envio', () => {
    const dayOf = calendarDays(TZ);
    const isOn = touchesDay(TZ);
    const crossed = { at: SENT, openedAt: '2026-12-16T02:50:00.000Z' };
    expect(isOn(crossed, dayOf(SENT))).toBe(true);
    expect(isOn(crossed, dayOf(SENT) - 1)).toBe(true);
    expect(isOn(crossed, dayOf(SENT) + 1)).toBe(false);
    expect(isOn({ at: SENT }, dayOf(SENT) - 1)).toBe(false);
  });
});

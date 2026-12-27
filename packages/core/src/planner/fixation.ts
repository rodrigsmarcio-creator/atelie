import { attemptDays, calendarDays, countedAt, touchesDay } from '../calendar';
import { isRecentError } from '../mastery/mastery';
import { gradeOf } from '../memory/review';
import { FIXATION_HITS } from '../params';
import type { Attempt, ISODate, MemoryCard, MemoryItem, StateSnapshot, ULID } from '../types';
import { plural, type RankedPractice } from './order';
import { compareText } from './queue';

// Reforço e fixação de cada exercício (docs/03-gregor.md, seções 4 e 5; D-113, D-130). O erro
// válido põe o exercício no reforço; o acerto válido nele o leva à fixação, onde ele é provado
// por testes no bloco 4, um por dia, nas datas do FSRS do item de teste (D-023). Com
// `FIXATION_HITS` acertos seguidos ele fixou; um erro o devolve ao reforço. Sem prazo. Tudo sai
// do histórico, repassado em ordem até `now`: não há tabela de fixação (D-091).

export type FixationTest = 'armadilha' | 'substituto' | 'proprio';

export interface FixationState {
  itemId: ULID; // o exercício (X)
  skillId: ULID;
  phase: 'reforco' | 'fixacao';
  // Reforço: o envio do erro que abriu a fase. Fixação: o dia contado do acerto que a abriu.
  since: ISODate;
  hits: number; // acertos seguidos nos testes contados; 0 no reforço
  testItemId: ULID | null; // o item do teste de hoje ou do próximo; null no reforço ou sem item
  test: FixationTest | null;
  daysLate: number | null; // dias de calendário; negativo = ainda não vence; null no reforço
  lastErrorAt: ISODate | null; // o envio do último erro válido em X ou no teste dele
  testError: boolean; // o reforço veio de um erro no teste de fixação
}

export interface Fixation {
  states: FixationState[]; // na ordem de entrada na fase, empate por `itemId`
  fixedToday: ULID[]; // fixados com o último acerto hoje, ainda fixados
}

interface Track {
  item: MemoryItem;
  phase: 'nada' | 'reforco' | 'fixacao';
  since: ISODate;
  sinceAt: number; // envio do acerto que abriu a fixação
  // Dias da entrada e do último teste contado: o contado e o do envio (D-126). Um teste conta
  // só se não tocar nenhum dos dois, e vence no dia seguinte ao maior.
  entryDay: number;
  entrySentDay: number;
  hits: number;
  lastErrorAt: ISODate | null;
  testError: boolean;
  lastTestDay: number | null;
  lastTestSentDay: number;
  lastTestItem: ULID | null;
  fixedBy: Attempt | null;
}

const isValidError = (a: Attempt) =>
  a.kind === 'exercicio' && a.correct === false && !a.viewedSolution;
const isValidHit = (a: Attempt) =>
  a.kind === 'exercicio' && a.correct === true && !a.viewedSolution;

/**
 * O resultado da tentativa como teste: `null` não conta nem gasta o dia (solução vista,
 * Explicação, cartão sem nota). Na armadilha só vale o acerto de primeira, sem nota Errei: o
 * acerto na 2ª ou 3ª tentativa é erro do teste, mas o FSRS dela recebe Difícil.
 */
function testOutcome(a: Attempt): 'acerto' | 'erro' | null {
  const grade = gradeOf(a);
  if (grade === null) return null;
  if (a.kind === 'exercicio') return a.correct === true ? 'acerto' : 'erro';
  return a.cardTry === 1 && grade > 1 ? 'acerto' : 'erro';
}

// Sem cartão (só a solução vista) antes; depois o `dueAt` mais cedo; empate por `itemId`.
const byDue =
  (cardOf: (itemId: ULID) => MemoryCard | null) =>
  (a: ULID, b: ULID): number => {
    const ca = cardOf(a);
    const cb = cardOf(b);
    if (ca === null || cb === null)
      return (ca === null ? 0 : 1) - (cb === null ? 0 : 1) || compareText(a, b);
    return Date.parse(ca.dueAt) - Date.parse(cb.dueAt) || compareText(a, b);
  };

/**
 * O reforço e a fixação de cada exercício ativo, repassando as tentativas até `now`, em ordem
 * (D-130). Os itens de teste de X: as armadilhas dele (as arquivadas contam para o histórico)
 * enquanto alguma está ativa; senão, os exercícios ativos do mesmo Ofício e dimensão tentados
 * antes da entrada, que não sejam outro X em reforço ou fixação, e o próprio X. Uma tentativa
 * num item comum a dois X conta para o que entrou em fixação primeiro, empate por `itemId`.
 * Conta como teste a 1ª tentativa válida do dia num item de teste que não toca o dia contado nem
 * o dia do envio da entrada e do último teste contado (D-126).
 */
export function fixationOf(state: StateSnapshot): Fixation {
  const { timezone } = state;
  const dayOf = calendarDays(timezone);
  const attemptDay = attemptDays(timezone);
  const isOn = touchesDay(timezone);
  const now = Date.parse(state.now);
  const today = dayOf(state.now);
  // Pelo envio, e o resto da tentativa no empate: a mesma entrada em outra ordem dá o mesmo.
  const attempts = state.attempts
    .filter((a) => Date.parse(a.at) <= now)
    .map((a) => ({ a, key: JSON.stringify(a) }))
    .sort((x, y) => Date.parse(x.a.at) - Date.parse(y.a.at) || compareText(x.key, y.key))
    .map(({ a }) => a);

  const exercises = new Map(
    state.memory
      .filter((item) => item.kind !== 'cartao' && item.dimension !== 'explicacao')
      .map((item) => [item.itemId, item]),
  );
  const cards = new Map<ULID, MemoryCard | null>(
    state.memory.map((item) => [item.itemId, item.card]),
  );
  for (const trap of state.traps) cards.set(trap.itemId, trap.card);
  const cardOf = (itemId: ULID) => cards.get(itemId) ?? null;
  const trapOrigin = new Map(state.traps.map((trap) => [trap.itemId, trap.trapOf]));
  const activeTraps = new Map<ULID, ULID[]>();
  for (const trap of state.traps) {
    if (!trap.archived)
      activeTraps.set(trap.trapOf, [...(activeTraps.get(trap.trapOf) ?? []), trap.itemId]);
  }
  const firstTried = new Map<ULID, number>();
  for (const a of attempts) {
    if (!firstTried.has(a.itemId)) firstTried.set(a.itemId, Date.parse(a.at));
  }
  const triedToday = new Set(attempts.filter((a) => isOn(a, today)).map((a) => a.itemId));

  const tracks = new Map<ULID, Track>();
  // Os em reforço ou fixação: o repasse só olha estes a cada tentativa, não todos os exercícios.
  const live = new Set<Track>();
  const trackOf = (item: MemoryItem): Track => {
    const found = tracks.get(item.itemId);
    if (found !== undefined) return found;
    const track: Track = {
      item,
      phase: 'nada',
      since: '',
      sinceAt: 0,
      entryDay: 0,
      entrySentDay: 0,
      hits: 0,
      lastErrorAt: null,
      testError: false,
      lastTestDay: null,
      lastTestSentDay: 0,
      lastTestItem: null,
      fixedBy: null,
    };
    tracks.set(item.itemId, track);
    return track;
  };
  // O reforço acaba quando o último erro deixa de ser recente (D-083): o erro nunca corrigido.
  const expire = (at: ISODate) => {
    for (const track of live) {
      if (track.phase === 'reforco' && !isRecentError(track.lastErrorAt ?? '', at)) {
        track.phase = 'nada';
        live.delete(track);
      }
    }
  };
  const toReinforcement = (track: Track, a: Attempt, byTest: boolean) => {
    track.phase = 'reforco';
    track.since = a.at;
    track.hits = 0;
    track.lastErrorAt = a.at;
    track.testError = byTest;
    live.add(track);
  };
  const busy = (itemId: ULID) => {
    const track = tracks.get(itemId);
    return track !== undefined && track.phase !== 'nada';
  };
  // Substituto de X: exercício ativo do mesmo Ofício e dimensão, tentado antes da entrada, que
  // não é outro X em reforço ou fixação.
  const isSubstitute = (track: Track, itemId: ULID): boolean => {
    const item = exercises.get(itemId);
    return (
      item !== undefined &&
      itemId !== track.item.itemId &&
      item.skillId === track.item.skillId &&
      item.dimension === track.item.dimension &&
      (firstTried.get(itemId) ?? Infinity) < track.sinceAt &&
      !busy(itemId)
    );
  };
  const servesAsTest = (track: Track, itemId: ULID): boolean =>
    (activeTraps.get(track.item.itemId) ?? []).length > 0
      ? trapOrigin.get(itemId) === track.item.itemId
      : itemId === track.item.itemId || isSubstitute(track, itemId);
  const byEntry = (a: Track, b: Track) =>
    a.sinceAt - b.sinceAt || compareText(a.item.itemId, b.item.itemId);
  // O X em fixação para quem a tentativa é teste. O item que é o próprio X em reforço ou fixação
  // só testa ele mesmo.
  const targetOf = (itemId: ULID): Track | undefined => {
    const own = tracks.get(itemId);
    if (own !== undefined && own.phase !== 'nada')
      return own.phase === 'fixacao' && servesAsTest(own, itemId) ? own : undefined;
    return [...live]
      .filter((track) => track.phase === 'fixacao' && servesAsTest(track, itemId))
      .sort(byEntry)[0];
  };

  for (const a of attempts) {
    const exercise = exercises.get(a.itemId);
    const own = exercise === undefined ? undefined : trackOf(exercise);
    expire(a.at);
    const target = targetOf(a.itemId);
    const day = attemptDay(a);
    const sentDay = dayOf(a.at);
    const outcome = testOutcome(a);
    // Depois dos dois dias da entrada e, se houve, dos dois do último teste.
    const after = (countedDay: number, sent: number) =>
      day > Math.max(countedDay, sent) && !isOn(a, countedDay) && !isOn(a, sent);
    const counted =
      target !== undefined &&
      outcome !== null &&
      after(target.entryDay, target.entrySentDay) &&
      (target.lastTestDay === null || after(target.lastTestDay, target.lastTestSentDay));

    if (own !== undefined) {
      if (isValidError(a)) toReinforcement(own, a, counted && target === own);
      else if (isValidHit(a) && own.phase === 'reforco') {
        own.phase = 'fixacao';
        own.since = countedAt(a, timezone);
        own.sinceAt = Date.parse(a.at);
        own.entryDay = day;
        own.entrySentDay = sentDay;
        own.hits = 0;
        own.lastTestDay = null;
        own.lastTestItem = null;
      }
    }
    if (!counted || target.phase !== 'fixacao') continue;
    if (outcome === 'erro') {
      toReinforcement(target, a, true);
      continue;
    }
    target.hits += 1;
    target.lastTestDay = day;
    target.lastTestSentDay = sentDay;
    target.lastTestItem = a.itemId;
    if (target.hits >= FIXATION_HITS) {
      target.phase = 'nada';
      target.fixedBy = a;
      live.delete(target);
    }
  }
  expire(state.now);

  // O item mostrado: o do último teste, se ainda serve; senão a armadilha nunca tentada, a
  // tentada que o FSRS pede antes, o substituto que o FSRS pede antes e, por último, o próprio
  // X. Nunca um item tentado hoje nem o já escolhido para outro X.
  const shownTaken = new Set<ULID>();
  const ordered = [...tracks.values()].filter((track) => track.phase !== 'nada').sort(byEntry);
  const states = ordered.map((track): FixationState => {
    const base = {
      itemId: track.item.itemId,
      skillId: track.item.skillId,
      since: track.since,
      lastErrorAt: track.lastErrorAt,
      testError: track.testError,
    };
    if (track.phase === 'reforco') {
      return { ...base, phase: 'reforco', hits: 0, testItemId: null, test: null, daysLate: null };
    }
    const traps = activeTraps.get(track.item.itemId) ?? [];
    const candidates =
      traps.length > 0
        ? [
            ...traps.filter((id) => !firstTried.has(id)).sort(compareText),
            ...traps.filter((id) => firstTried.has(id)).sort(byDue(cardOf)),
          ]
        : [
            ...[...exercises.keys()].filter((id) => isSubstitute(track, id)).sort(byDue(cardOf)),
            track.item.itemId,
          ];
    const last = track.lastTestItem;
    const serves = last !== null && candidates.includes(last);
    const preferred = serves ? [last, ...candidates.filter((id) => id !== last)] : candidates;
    const shown = preferred.find((id) => !triedToday.has(id) && !shownTaken.has(id)) ?? null;
    if (shown !== null) shownTaken.add(shown);
    // O 1º teste vence no dia seguinte à entrada; os outros, na data do FSRS do item, nunca no
    // mesmo dia do último teste. Entrada e teste valem pelo maior dos dois dias (contado e envio).
    // Se o item do último teste deixou de servir, vale o cartão do item novo (D-130).
    const dueItem = serves ? last : shown;
    const card = dueItem === null ? null : cardOf(dueItem);
    const dueDay =
      track.lastTestDay === null
        ? Math.max(track.entryDay, track.entrySentDay) + 1
        : Math.max(
            Math.max(track.lastTestDay, track.lastTestSentDay) + 1,
            card === null ? 0 : dayOf(card.dueAt),
          );
    const test: FixationTest | null =
      shown === null
        ? null
        : traps.length > 0
          ? 'armadilha'
          : shown === track.item.itemId
            ? 'proprio'
            : 'substituto';
    return {
      ...base,
      phase: 'fixacao',
      hits: track.hits,
      testItemId: shown,
      test,
      daysLate: today - dueDay,
    };
  });
  const fixedToday = [...tracks.values()]
    .filter(
      (track) => track.phase === 'nada' && track.fixedBy !== null && isOn(track.fixedBy, today),
    )
    .map((track) => track.item.itemId)
    .sort(compareText);
  return { states, fixedToday };
}

/** Os exercícios em reforço ou fixação hoje (D-130). */
export function fixationStates(state: StateSnapshot): FixationState[] {
  return fixationOf(state).states;
}

/** X em fixação e o item do teste dele: fora dos blocos 1 a 3, salvo na prova que falta (D-144). */
export function fixationHeld(states: readonly FixationState[]): Set<ULID> {
  return new Set(
    states
      .filter((entry) => entry.phase === 'fixacao')
      .flatMap((entry) =>
        entry.testItemId === null ? [entry.itemId] : [entry.itemId, entry.testItemId],
      ),
  );
}

const TEST_NAMES: Record<FixationTest, string> = {
  armadilha: 'com armadilha',
  substituto: 'com outro exercício do mesmo Ofício e dimensão, sem armadilha',
  proprio: 'com o próprio exercício, sem armadilha nem outro exercício',
};

/**
 * Os testes de fixação que vencem hoje, para o bloco 4, antes dos cartões vencidos e dos novos
 * (D-130): uma entrada por Ofício, Ofícios pelo maior atraso, empate por `id`. `fixation` vem
 * já filtrado pelas matérias da sessão; o que está em `used` (outros blocos, teto de Fluência)
 * fica para amanhã.
 */
export function orderFixation(
  state: StateSnapshot,
  fixation: readonly FixationState[],
  used: ReadonlySet<ULID>,
): RankedPractice[] {
  const due = fixation.filter(
    (entry) =>
      entry.phase === 'fixacao' &&
      entry.testItemId !== null &&
      (entry.daysLate ?? -1) >= 0 &&
      !used.has(entry.testItemId),
  );
  return state.skills
    .flatMap((skill): RankedPractice[] => {
      const tests = due
        .filter((entry) => entry.skillId === skill.id)
        .sort((a, b) => (b.daysLate ?? 0) - (a.daysLate ?? 0) || compareText(a.itemId, b.itemId));
      if (tests.length === 0) return [];
      const late = Math.max(...tests.map((entry) => entry.daysLate ?? 0));
      const kinds = (['armadilha', 'substituto', 'proprio'] as const).flatMap((kind) => {
        const count = tests.filter((entry) => entry.test === kind).length;
        return count === 0 ? [] : [`${count} ${TEST_NAMES[kind]}`];
      });
      return [
        {
          skill,
          itemIds: tests.flatMap((entry) => (entry.testItemId === null ? [] : [entry.testItemId])),
          breakdown: { fixacao: tests.length, diasDeAtraso: late },
          reason: [
            `${plural(tests.length, 'teste de fixação', 'testes de fixação')} ${late === 0 ? 'para hoje' : `há até ${plural(late, 'dia', 'dias')}`}`,
            ...kinds,
          ],
        },
      ];
    })
    .sort(
      (a, b) =>
        (b.breakdown.diasDeAtraso ?? 0) - (a.breakdown.diasDeAtraso ?? 0) ||
        compareText(a.skill.id, b.skill.id),
    );
}

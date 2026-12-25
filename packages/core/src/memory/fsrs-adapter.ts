import { createEmptyCard, fsrs, FSRSVersion } from 'ts-fsrs';
import { calendarDays, DAY_MS } from '../calendar';
import { RETENTION_TARGET } from '../params';
import type { Grade, ISODate, MemoryCard } from '../types';

// O FSRS atrás de um adaptador (docs/03-gregor.md, seção 3; C-02, C-03, C-17). Só
// este arquivo importa `ts-fsrs`: pesos e passos curtos são os padrões da versão.

/** Vai para `memory_states.algo_version`: diz com qual versão o cartão foi calculado. */
export const MEMORY_ALGO_VERSION = `fsrs-${FSRSVersion.replace(/^v(\S+).*$/, '$1')}`;

// Sem o sorteio de intervalo (`enable_fuzz`): a mesma entrada dá sempre a mesma saída.
const scheduler = fsrs({ request_retention: RETENTION_TARGET, enable_fuzz: false });

/**
 * O cartão depois da revisão feita em `now`. `null` é a primeira revisão do item. `now` é o
 * instante que vale para o dia da tentativa (`countedAt`, D-126): dele saem o dia, o
 * `lastReviewAt` e o intervalo de um dia ou mais. `sentAt`, o envio, é de onde conta o
 * intervalo menor que um dia (o passo curto), para o item não vencer antes de respondido.
 */
export function schedule(
  card: MemoryCard | null,
  grade: Grade,
  now: ISODate,
  timezone: string,
  sentAt: ISODate = now,
): MemoryCard {
  // No mesmo dia a biblioteca não perceberia: ela só compara os dias.
  if (card !== null && Date.parse(now) < Date.parse(card.lastReviewAt)) {
    throw new Error(`Revisão em ${now}, anterior à última (${card.lastReviewAt}).`);
  }
  // A biblioteca conta os dias em UTC, que vira às 21h de São Paulo. Aqui ela recebe
  // o dia de calendário do usuário, escrito como meia-noite UTC (D-090).
  const dayOf = calendarDays(timezone);
  const calendarDay = (at: ISODate) => new Date(dayOf(at) * DAY_MS);
  const today = calendarDay(now);
  const current =
    card === null
      ? createEmptyCard(today)
      : {
          due: today, // a biblioteca não usa o vencimento antigo
          stability: card.stability,
          difficulty: card.difficulty,
          elapsed_days: 0, // recalculado por ela, pelas datas
          scheduled_days: card.scheduledDays,
          learning_steps: card.learningSteps,
          reps: card.reps,
          lapses: card.lapses,
          state: card.state,
          last_review: calendarDay(card.lastReviewAt),
        };
  const next = scheduler.next(current, today, grade).card;
  // O intervalo sai da biblioteca e conta a partir da hora de verdade.
  const interval = next.due.getTime() - today.getTime();
  const from = interval < DAY_MS ? sentAt : now;
  return {
    dueAt: new Date(Date.parse(from) + interval).toISOString(),
    stability: next.stability,
    difficulty: next.difficulty,
    scheduledDays: next.scheduled_days,
    learningSteps: next.learning_steps,
    reps: next.reps,
    lapses: next.lapses,
    state: next.state,
    lastReviewAt: now,
  };
}

/**
 * A chance de lembrar em `now`, de 0 a 1. Nunca gravar: depende do tempo decorrido, contado
 * em dias de calendário do usuário, como no agendamento (D-108).
 */
export function retrievability(card: MemoryCard, now: ISODate, timezone: string): number {
  const dayOf = calendarDays(timezone);
  const calendarDay = (at: ISODate) => new Date(dayOf(at) * DAY_MS);
  return scheduler.get_retrievability(
    {
      due: card.dueAt,
      stability: card.stability,
      difficulty: card.difficulty,
      elapsed_days: 0,
      scheduled_days: card.scheduledDays,
      learning_steps: card.learningSteps,
      reps: card.reps,
      lapses: card.lapses,
      state: card.state,
      last_review: calendarDay(card.lastReviewAt),
    },
    calendarDay(now),
    false,
  );
}

import type { ParsedImportFile } from './import';
import type { explanationGrades, imports, memoryStates, proofs, reviewLogs } from './schema';

// O histórico fictício do seed (planos/ATL-25-seed-fixture.md, seções 3 e 5):
// funções puras, que recebem a data de referência e devolvem as linhas. Os
// valores são escritos à mão, sem FSRS e sem Gregor, que ainda não calculam.

export const SEED_TIMEZONE = 'America/Sao_Paulo';

type ContentFile = Extract<ParsedImportFile, { type: 'conteudo' }>['data'];
export type SeedItem = ContentFile['items'][number];

type ReviewLogRow = typeof reviewLogs.$inferInsert;
type ProofRow = typeof proofs.$inferInsert;

export type SeedHistory = {
  reviewLogs: ReviewLogRow[];
  proofs: ProofRow[];
  memoryStates: (typeof memoryStates.$inferInsert)[];
  gradesImport: typeof imports.$inferInsert;
  explanationGrades: (typeof explanationGrades.$inferInsert)[];
};

// "SEEDLOG" e "001" -> 26 caracteres, completados com zeros no meio.
export const seedId = (start: string, end = '') => start + end.padStart(26 - start.length, '0');

const MINUTE_MS = 60_000;
const DAY_MS = 24 * 60 * MINUTE_MS;
const ALGO_VERSION = 'fsrs-5.4.2';

const plusDays = (iso: string, days: number) =>
  new Date(Date.parse(iso) + days * DAY_MS).toISOString();

// Meio-dia de São Paulo, `daysAgo` dias de calendário antes da referência. O
// UTC-3 é fixo de propósito: ao meio-dia, uma hora de diferença (horário de
// verão) não muda o dia.
export function localNoon(reference: string, daysAgo: number, minutes = 0): string {
  const day = new Intl.DateTimeFormat('en-CA', {
    timeZone: SEED_TIMEZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date(reference));
  const noon = Date.parse(`${day}T12:00:00.000-03:00`);
  return new Date(noon - daysAgo * DAY_MS + minutes * MINUTE_MS).toISOString();
}

// O conteúdo entra um dia antes da primeira tentativa.
export const contentImportedAt = (reference: string) => localNoon(reference, 22);

type Entry = {
  // Dias antes da referência; 0 é a última tentativa, minutos antes dela.
  day: number;
  skill: string;
  item: number;
  wrong?: true;
  // Tentativa que completa o critério da prova (docs/03-gregor.md, seção 9).
  proof?: ProofRow['kind'];
  reasoning?: string;
  round?: true;
};

const range = (from: number, to: number) =>
  Array.from({ length: to - from + 1 }, (_, i) => from + i);

const on = (day: number, skill: string, ...items: number[]): Entry[] =>
  items.map((item) => ({ day, skill, item }));

// O primeiro acerto de cada Ofício é o que dá a Autonomia. Leva o raciocínio
// escrito, que vale mesmo se a resposta for mais rápida que FAST_ANSWER_MS (C-06).
const autonomy = (day: number, skill: string, item: number, reasoning: string): Entry => ({
  day,
  skill,
  item,
  proof: 'autonomia',
  reasoning,
});

const [C1, C2, C3, C4, R1] = ['SEEDCAL01', 'SEEDCAL02', 'SEEDCAL03', 'SEEDCAL04', 'SEEDRED01'];

// Em ordem. Ofensiva: dias -21 a -8 (14 seguidos), falha no -7, e -6 até hoje.
const ENTRIES: Entry[] = [
  // Cálculo 1: a Fluência pede 4 ou mais por dia, em 2 dias; são 6 e 6.
  autonomy(21, C1, 1, 'Reconheci a taxa de variação no enunciado.'),
  ...on(21, C1, 2, ...range(5, 10)),
  ...on(20, C1, 3),
  { day: 20, skill: C1, item: 4, proof: 'conceitual' },
  ...on(20, C1, 11, 12, 13),
  { day: 20, skill: C1, item: 14, proof: 'fluencia' },
  ...on(20, C1, 15, 16),
  // A rodada de 5 problemas: 4 acertos, com a transferência certa.
  { day: 20, skill: C1, item: 17, round: true },
  { day: 20, skill: C1, item: 18, round: true },
  { day: 20, skill: C1, item: 19, round: true, wrong: true },
  { day: 20, skill: C1, item: 20, round: true },
  { day: 20, skill: C1, item: 21, round: true, proof: 'problemas' },
  { day: 20, skill: C1, item: 22, proof: 'explicacao' },
  ...on(20, C1, 23, 24, 25),

  // Cálculo 2 e 3, abertos pelo Cálculo 1 no dia -20.
  autonomy(19, C2, 1, 'Reconheci o produto de duas funções.'),
  ...on(19, C2, 2, 5),
  autonomy(19, C3, 1, 'Reconheci uma função dentro da outra.'),
  ...on(19, C3, 2, 5),
  ...on(18, C2, 3),
  { day: 18, skill: C2, item: 4, proof: 'conceitual' },
  ...on(18, C3, 3),
  { day: 18, skill: C3, item: 4, proof: 'conceitual' },
  ...on(17, C2, 8, 9),
  ...on(17, C3, 8, 9),

  // Redes 1: visto uma vez e abandonado, por isso tudo vencido.
  autonomy(17, R1, 1, 'Converti a máscara para binário primeiro.'),
  ...on(17, R1, 2, 8),
  ...on(16, R1, 3, 9),

  // Cálculo 4, aberto pelo 2 e pelo 3 no dia -18.
  autonomy(16, C4, 1, 'Procurei onde a derivada se anula.'),
  ...on(16, C4, 2),
  ...on(15, C4, 3),
  ...on(14, C4, 8),

  // Segunda passada. Os problemas voltam só aqui, fora da rodada.
  ...on(13, C1, ...range(1, 5)),
  ...on(12, C1, ...range(6, 10)),
  ...on(11, C1, ...range(11, 15)),
  ...on(10, C1, ...range(16, 20)),
  ...on(9, C1, ...range(21, 25)),
  ...on(9, C2, 1, 2, 5),
  ...on(8, C2, 3, 4),
  ...on(8, C3, 1, 2, 5),
  ...on(8, C4, 2),
  ...on(6, C3, 3, 4, 8),
  ...on(6, C4, 1),
  ...on(5, C1, 19),
  ...on(5, C3, 9),
  ...on(5, C4, 3),
  { day: 4, skill: C4, item: 2, wrong: true },
  ...on(4, C2, 8),
  ...on(3, C4, 8),
  ...on(2, C2, 9),
  ...on(1, C4, 2),
  // Cartão, para a última tentativa não mexer em prova nenhuma.
  ...on(0, C1, 23),
];

// Intervalo em dias depois da última revisão. Só o do Redes 1 já passou.
const INTERVAL_DAYS: Record<string, number> = { [C1]: 21, [C2]: 14, [C3]: 14, [C4]: 14, [R1]: 5 };
// O item que o Cálculo 4 errou há 4 dias volta antes.
const RELEARNED = { itemId: seedId(C4, 'I02'), days: 3 };

const ROUND_ID = seedId('SEEDROUND', '1');
const GRADES_IMPORT_ID = seedId('SEEDIMPORT', 'NOTAS');

const LAST_ATTEMPT_MINUTES = 10;
const MINUTES_BETWEEN = 3;

// Tempo de resposta plausível. A Fluência fica dentro do tempo esperado.
function answerMs(item: SeedItem): number {
  if (item.kind === 'cartao') return 12_000;
  return item.expected_seconds === undefined ? 45_000 : item.expected_seconds * 800;
}

function toLog(entry: Entry, index: number, item: SeedItem, reviewedAt: string, seen: boolean) {
  const correct = entry.wrong !== true;
  const isCard = item.kind === 'cartao';
  const written = item.options === undefined;
  return {
    id: seedId('SEEDLOG', String(index + 1).padStart(3, '0')),
    itemId: item.id,
    skillId: item.skill_id,
    reviewedAt,
    mode: seen ? 'retoque' : 'prova',
    correct,
    grade: isCard ? 3 : null,
    answerMs: answerMs(item),
    viewedSolution: false,
    reasoning: entry.reasoning ?? null,
    response: written ? (correct ? String(item.answer) : 'Não consegui terminar a conta.') : null,
    followupAnswer:
      item.followup === undefined ? null : 'Resposta fictícia à pergunta complementar.',
    attempt: isCard && !written ? 1 : null,
    roundId: entry.round === true ? ROUND_ID : null,
    timed: false,
    sessionId: null,
    createdAt: reviewedAt,
  } satisfies ReviewLogRow;
}

function buildMemory(logs: readonly ReviewLogRow[]): SeedHistory['memoryStates'] {
  const byItem = new Map<string, ReviewLogRow[]>();
  for (const log of logs) byItem.set(log.itemId, [...(byItem.get(log.itemId) ?? []), log]);
  return [...byItem].map(([itemId, itemLogs]) => {
    const first = itemLogs[0];
    const last = itemLogs.at(-1);
    const days =
      itemId === RELEARNED.itemId ? RELEARNED.days : INTERVAL_DAYS[itemId.slice(0, C1.length)];
    if (first === undefined || last === undefined || days === undefined) {
      throw new Error(`seed: item ${itemId} sem intervalo definido`);
    }
    return {
      itemId,
      dueAt: plusDays(last.reviewedAt, days),
      stability: days,
      difficulty: 5,
      scheduledDays: days,
      learningSteps: 0,
      reps: itemLogs.length,
      // Lapso é esquecer o que já tinha sido aprendido: erro depois do primeiro contato.
      lapses: itemLogs.slice(1).filter((log) => !log.correct).length,
      state: 2,
      lastReviewAt: last.reviewedAt,
      algoVersion: ALGO_VERSION,
      createdAt: first.reviewedAt,
      updatedAt: last.reviewedAt,
    };
  });
}

export function buildSeedHistory(reference: string, items: readonly SeedItem[]): SeedHistory {
  const itemById = new Map(items.map((item) => [item.id, item]));
  const seen = new Set<string>();
  const perDay = new Map<number, number>();
  const proofRows: ProofRow[] = [];
  // As notas chegam num arquivo só, depois da segunda Explicação (dia -9).
  const gradesAt = localNoon(reference, 9, 120);

  const logs = ENTRIES.map((entry, index) => {
    const itemId = seedId(entry.skill, `I${String(entry.item).padStart(2, '0')}`);
    const item = itemById.get(itemId);
    if (item === undefined) throw new Error(`seed: item ${itemId} não está no conteúdo`);

    const order = perDay.get(entry.day) ?? 0;
    perDay.set(entry.day, order + 1);
    const reviewedAt =
      entry.day === 0
        ? new Date(Date.parse(reference) - LAST_ATTEMPT_MINUTES * MINUTE_MS).toISOString()
        : localNoon(reference, entry.day, order * MINUTES_BETWEEN);

    const log = toLog(entry, index, item, reviewedAt, seen.has(itemId));
    seen.add(itemId);
    if (entry.proof !== undefined) {
      proofRows.push({
        skillId: item.skill_id,
        kind: entry.proof,
        reviewLogId: log.id,
        // A Explicação só é conquistada quando a nota chega (docs/04-dados.md).
        earnedAt: entry.proof === 'explicacao' ? gradesAt : reviewedAt,
      });
    }
    return log;
  });

  const explanations = logs.filter((log) => itemById.get(log.itemId)?.dimension === 'explicacao');
  return {
    reviewLogs: logs,
    proofs: proofRows,
    memoryStates: buildMemory(logs),
    gradesImport: {
      id: GRADES_IMPORT_ID,
      kind: 'notas_explicacao',
      fileName: 'notas-explicacao-seed.json',
      // Não existe arquivo de verdade: as notas nascem aqui.
      fileHash: 'seed',
      ranAt: gradesAt,
      gradesInserted: explanations.length,
    },
    explanationGrades: explanations.map((log, i) => ({
      id: seedId('SEEDNOTA', String(i + 1)),
      reviewLogId: log.id,
      skillId: log.skillId,
      correcao: 2,
      justificativa: 2,
      coerencia: 2,
      aplicacao: 1,
      limitacoes: i === 0 ? 1 : 2,
      feedback: 'Nota fictícia do seed.',
      gradedAt: gradesAt,
      importId: GRADES_IMPORT_ID,
      createdAt: gradesAt,
    })),
  };
}

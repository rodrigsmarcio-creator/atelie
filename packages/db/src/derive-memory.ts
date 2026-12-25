import {
  evaluateProofs,
  gradeOf,
  MEMORY_ALGO_VERSION,
  schedule,
  type Attempt,
  type Grade,
  type MemoryCard,
  type ProofKind,
  type ReviewHistoryEntry,
  type RubricScores,
  type SkillState,
} from '@atelie/core';
import type { explanationGrades, items, memoryStates, proofs, reviewLogs } from './schema';

// `memory_states` e `proofs` calculados do histórico (docs/04-dados.md). Conta pura,
// usada pelo `memory:rebuild` e pelo seed: a mesma entrada dá as mesmas linhas, sem
// relógio. As datas saem das tentativas e das importações de notas (D-091).

type ExamFields = Pick<
  typeof items.$inferSelect,
  'kind' | 'dimension' | 'evidence' | 'category' | 'expectedSeconds'
>;

export type HistoryLog = Pick<
  typeof reviewLogs.$inferSelect,
  | 'id'
  | 'itemId'
  | 'skillId'
  | 'reviewedAt'
  | 'correct'
  | 'grade'
  | 'answerMs'
  | 'viewedSolution'
  | 'reasoning'
  | 'attempt'
  | 'roundId'
  | 'openedAt'
> & { item: ExamFields };

export type HistoryGrade = Pick<
  typeof explanationGrades.$inferSelect,
  'reviewLogId' | 'correcao' | 'justificativa' | 'coerencia' | 'aplicacao' | 'limitacoes'
> & { importedAt: string }; // `imports.ran_at`: quando a nota passou a existir no app

export type HistorySkill = Pick<SkillState, 'id' | 'notApplicable'> & {
  provenKinds: readonly ProofKind[]; // provas já gravadas, que não são recalculadas
};

export type History = {
  logs: readonly HistoryLog[];
  grades: readonly HistoryGrade[];
  skills: readonly HistorySkill[];
  timezone: string;
};

type MemoryRow = typeof memoryStates.$inferInsert;
type ProofRow = typeof proofs.$inferInsert;

/**
 * O acerto que o Gregor vê. Na Explicação é sempre `null`: o app não corrige, e quem diz se
 * ela vale é a nota da Jane (D-100). O banco guarda 0, porque a coluna é obrigatória.
 */
export const correctOf = (
  dimension: (typeof items.$inferSelect)['dimension'],
  stored: boolean,
): boolean | null => (dimension === 'explicacao' ? null : stored);

const isUpTo = (at: string, moment: string) => Date.parse(at) <= Date.parse(moment);

// Por data e, no empate, por ID: a ordem que o Gregor espera.
function chronological(logs: readonly HistoryLog[]): HistoryLog[] {
  return [...logs].sort(
    (a, b) => Date.parse(a.reviewedAt) - Date.parse(b.reviewedAt) || (a.id < b.id ? -1 : 1),
  );
}

function toAttempt(log: HistoryLog) {
  return {
    kind: log.item.kind === 'cartao' ? 'cartao' : 'exercicio',
    correct: correctOf(log.item.dimension, log.correct),
    viewedSolution: log.viewedSolution,
    grade: log.grade as Grade | null, // CHECK review_logs_grade_range
    cardTry: log.attempt as Attempt['cardTry'], // CHECK review_logs_attempt_range
  } as const;
}

function toEntry(log: HistoryLog, grade: HistoryGrade | undefined): ReviewHistoryEntry {
  const { kind, dimension, evidence, category, expectedSeconds } = log.item;
  let rubric: RubricScores | null = null;
  if (grade !== undefined) {
    const { correcao, justificativa, coerencia, aplicacao, limitacoes } = grade;
    // Os CHECKs de explanation_grades garantem 0 a 2.
    rubric = { correcao, justificativa, coerencia, aplicacao, limitacoes } as RubricScores;
  }
  return {
    reviewLogId: log.id,
    itemId: log.itemId,
    at: log.reviewedAt,
    correct: correctOf(log.item.dimension, log.correct),
    viewedSolution: log.viewedSolution,
    answerMs: log.answerMs,
    reasoningChars: (log.reasoning ?? '').trim().length,
    roundId: log.roundId,
    kind,
    dimension,
    evidence,
    category,
    expectedSeconds,
    rubric,
  };
}

function deriveMemoryStates(logs: readonly HistoryLog[], timezone: string): MemoryRow[] {
  const byItem = new Map<string, { card: MemoryCard; createdAt: string }>();
  for (const log of logs) {
    const grade = gradeOf(toAttempt(log));
    if (grade === null) continue;
    const previous = byItem.get(log.itemId);
    byItem.set(log.itemId, {
      card: schedule(previous?.card ?? null, grade, log.reviewedAt, timezone),
      createdAt: previous?.createdAt ?? log.reviewedAt,
    });
  }
  return [...byItem].map(([itemId, { card, createdAt }]) => ({
    itemId,
    ...card,
    algoVersion: MEMORY_ALGO_VERSION,
    createdAt,
    updatedAt: card.lastReviewAt,
  }));
}

function deriveSkillProofs(
  skill: HistorySkill,
  logs: readonly HistoryLog[],
  gradeByLog: ReadonlyMap<string, HistoryGrade>,
  timezone: string,
): ProofRow[] {
  const importDates = logs.flatMap((log) => gradeByLog.get(log.id)?.importedAt ?? []);
  const lastLog = logs.at(-1);
  if (lastLog === undefined) return [];
  // Um cálculo a cada importação de notas, vendo só as que já tinham chegado, e um
  // depois de tudo: a Explicação avaliada primeiro ganha a prova, como no uso real.
  const moments = [...new Set([...importDates, lastLog.reviewedAt])].sort(
    (a, b) => Date.parse(a) - Date.parse(b),
  );

  const kinds = new Set(skill.provenKinds);
  const rows: ProofRow[] = [];
  for (const moment of moments) {
    const history = logs.map((log) => {
      const grade = gradeByLog.get(log.id);
      return toEntry(
        log,
        grade !== undefined && isUpTo(grade.importedAt, moment) ? grade : undefined,
      );
    });
    const known = {
      notApplicable: skill.notApplicable,
      proofs: [...kinds].map((kind) => ({ kind })),
    };
    for (const { kind, reviewLogId } of evaluateProofs(known, history, moment, timezone)) {
      const log = logs.find((other) => other.id === reviewLogId);
      if (log === undefined) throw new Error(`prova com tentativa desconhecida: ${reviewLogId}`);
      const importedAt =
        kind === 'explicacao' ? gradeByLog.get(reviewLogId)?.importedAt : undefined;
      kinds.add(kind);
      rows.push({ skillId: skill.id, kind, reviewLogId, earnedAt: importedAt ?? log.reviewedAt });
    }
  }
  return rows;
}

/** A memória inteira e só as provas que ainda não estão gravadas. */
export function deriveMemory({ logs, grades, skills, timezone }: History): {
  memoryStates: MemoryRow[];
  proofs: ProofRow[];
} {
  const ordered = chronological(logs);
  const gradeByLog = new Map(grades.map((grade) => [grade.reviewLogId, grade]));
  const logsBySkill = new Map<string, HistoryLog[]>();
  for (const log of ordered) {
    const own = logsBySkill.get(log.skillId);
    if (own === undefined) logsBySkill.set(log.skillId, [log]);
    else own.push(log);
  }
  return {
    memoryStates: deriveMemoryStates(ordered, timezone),
    proofs: skills.flatMap((skill) =>
      deriveSkillProofs(skill, logsBySkill.get(skill.id) ?? [], gradeByLog, timezone),
    ),
  };
}

import {
  CARD_MAX_TRIES,
  isFreePracticeItem,
  isRepeatedHit,
  isUnlocked,
  skillStatus,
  streak,
  xpOf,
  type Attempt,
  type Grade,
  type ProofKind,
  type SkillState,
} from '@atelie/core';
import { eq, sql } from 'drizzle-orm';
import type { Db } from '../client';
import { correctOf, deriveMemory } from '../derive-memory';
import { abortIf } from '../guard';
import { itemOpenings, items, memoryStates, proofs, reviewLogs, skills } from '../schema';
import { selectFreePractice, selectGrades, selectLogs } from './history';
import { fitsRound } from './round';
import { getTimezone } from './settings';
import { getStateSnapshot } from './snapshot';

// A única porta de evidência (docs/03-gregor.md, seção 8; D-101): grava a tentativa, a
// revisão e as provas num lote só, sem duplicar no reenvio.

type Item = typeof items.$inferSelect;
type LogRow = typeof reviewLogs.$inferSelect;

export type ReviewInput = {
  id: string; // ULID criado pelo app: é ele que reconhece o reenvio
  itemId: string;
  mode: LogRow['mode'];
  answerMs: number;
  viewedSolution: boolean;
  timed: boolean;
  choices?: readonly number[] | undefined; // alternativas marcadas, na ordem
  correct?: boolean | undefined; // só na aberta, que o Márcio confere
  grade?: Grade | undefined; // só no cartão
  response?: string | undefined;
  followupAnswer?: string | undefined; // só na Explicação
  reasoning?: string | undefined;
  roundId?: string | undefined; // só em item de problemas
  sessionId?: string | undefined;
  openingId?: string | undefined; // abertura registrada em `POST /api/openings` (D-125)
  // Prática livre (D-140, D-151): conta só para a ofensiva; sem prova, XP nem revisão nova.
  freePractice?: boolean | undefined;
};

export type ReviewOutcome = {
  id: string;
  correct: boolean | null; // null = aguardando a nota da Jane
  awaitingGrade: boolean;
  proofsEarned: ProofKind[];
  unlocked: { id: string; name: string }[]; // Ofícios que esta tentativa abriu
  dominated: boolean;
  xpGained: number;
  nextDueAt: string | null;
  streak: ReturnType<typeof streak>;
};

export type ReviewRefusal =
  | 'item_inexistente'
  | 'item_arquivado'
  | 'campos_do_item' // o que veio não serve ao tipo do item
  | 'rodada_invalida'
  | 'tentativa_diferente' // mesmo ID, outros dados
  | 'abertura_invalida' // abertura que não existe, de outro item, já usada ou futura
  | 'fora_da_pratica_livre' // item inédito, Explicação, que vence hoje ou de matéria arquivada
  | 'conflito'; // o banco não parou de mudar

export type ReviewResult =
  | { status: 'ok'; replayed: boolean; outcome: ReviewOutcome }
  | { status: 'recusada'; code: ReviewRefusal; message: string };

const refuse = (code: ReviewRefusal, message: string): ReviewResult => ({
  status: 'recusada',
  code,
  message,
});

// As escolhas ficam em `response`: sem elas, o reenvio com outra alternativa passaria por igual.
const storedResponse = ({ choices, response }: ReviewInput): string | null =>
  choices === undefined ? (response ?? null) : JSON.stringify(choices);

// Quem dá o acerto da aberta é o Márcio; nos outros tipos, `correct` não vem no pedido.
const isSelfChecked = ({ kind, dimension }: Pick<Item, 'kind' | 'dimension'>) =>
  kind === 'aberta' && dimension !== 'explicacao';

/** Compara o que foi enviado, e não o resultado: dois erros diferentes não são o mesmo envio. */
function isSameInput(
  log: LogRow,
  item: Pick<Item, 'kind' | 'dimension'>,
  input: ReviewInput,
): boolean {
  const sentCorrect = isSelfChecked(item) && !log.viewedSolution ? log.correct : undefined;
  return (
    log.itemId === input.itemId &&
    log.mode === input.mode &&
    log.answerMs === input.answerMs &&
    log.viewedSolution === input.viewedSolution &&
    log.timed === input.timed &&
    log.response === storedResponse(input) &&
    log.grade === (input.grade ?? null) &&
    log.followupAnswer === (input.followupAnswer ?? null) &&
    log.reasoning === (input.reasoning ?? null) &&
    log.roundId === (input.roundId ?? null) &&
    log.sessionId === (input.sessionId ?? null) &&
    log.openingId === (input.openingId ?? null) &&
    log.freePractice === (input.freePractice ?? false) &&
    input.correct === sentCorrect
  );
}

type OpeningRow = { itemId: string; openedAt: string; usedBy: string | null };

/** O que impede a abertura de valer para esta resposta, se houver. */
function openingProblem(opening: OpeningRow | undefined, itemId: string, now: string) {
  if (opening === undefined) return 'essa abertura não existe';
  if (opening.itemId !== itemId) return 'essa abertura é de outro item';
  if (opening.usedBy !== null) return 'essa abertura já está em outra resposta';
  // Só se o relógio do servidor voltou: a abertura nunca fica depois do envio.
  if (opening.openedAt > now) return 'essa abertura está depois do envio';
  return undefined;
}

const isBlank = (text: string | undefined) => text === undefined || text.trim() === '';

// `right` é o índice da alternativa certa. Devolve o problema, se houver.
function choicesProblem(item: Item, choices: readonly number[], right: number): string | undefined {
  if (item.kind === 'multipla_escolha') {
    return choices.length === 1 ? undefined : 'múltipla escolha leva uma alternativa só';
  }
  if (new Set(choices).size !== choices.length) return 'alternativa repetida no cartão';
  const hit = choices.indexOf(right);
  if (hit >= 0) {
    return hit === choices.length - 1 ? undefined : 'o cartão termina na alternativa certa';
  }
  return choices.length === CARD_MAX_TRIES
    ? undefined
    : `sem acertar, o cartão leva ${CARD_MAX_TRIES} tentativas`;
}

type Judged = { correct: boolean; attempt: number | null };

/** Confere os campos contra o tipo do item e corrige o que o app sabe corrigir. */
function judge(item: Item, input: ReviewInput): Judged | string {
  const { viewedSolution: viewed, choices, grade } = input;
  const isCard = item.kind === 'cartao';
  const isExplanation = item.dimension === 'explicacao';
  const hasOptions = item.optionsJson !== null;

  const extra: [sent: boolean, accepted: boolean, name: string][] = [
    [choices !== undefined, hasOptions, 'choices'],
    [input.response !== undefined, !hasOptions, 'response'],
    [input.correct !== undefined, isSelfChecked(item) && !viewed, 'correct'],
    [grade !== undefined, isCard, 'grade'],
    [input.reasoning !== undefined, !isCard, 'reasoning'],
    [input.followupAnswer !== undefined, isExplanation, 'followup_answer'],
    [input.roundId !== undefined, item.dimension === 'problemas', 'round_id'],
  ];
  const wrong = extra.find(([sent, accepted]) => sent && !accepted);
  if (wrong !== undefined) return `"${wrong[2]}" não serve para este item`;

  // Com a solução vista a tentativa não vale: guarda o que veio, sem exigir o resto.
  if (viewed) return { correct: false, attempt: null };
  if (isCard && grade === undefined) return 'falta a nota do cartão ("grade")';
  if (hasOptions) {
    if (choices === undefined) return 'faltam as alternativas marcadas ("choices")';
    const right = Number(item.answer);
    const problem = choicesProblem(item, choices, right);
    if (problem !== undefined) return problem;
    return { correct: choices.at(-1) === right, attempt: isCard ? choices.length : null };
  }
  // Cartão dissertativo: Errei não é acerto.
  if (grade !== undefined) return { correct: grade > 1, attempt: null };
  if (isExplanation) {
    return isBlank(input.response) || isBlank(input.followupAnswer)
      ? 'a Explicação pede o texto e a resposta à pergunta complementar'
      : { correct: false, attempt: null }; // 0 no banco, `null` para o Gregor (D-100)
  }
  if (input.correct === undefined) return 'diga se a resposta estava certa ("correct")';
  return { correct: input.correct, attempt: null };
}

/**
 * O resultado da tentativa, olhando o histórico até ela: serve ao envio e ao reenvio, e o
 * que foi respondido depois não muda a resposta. "Até ela" é pelo envio; o dia de cada
 * tentativa, na ofensiva, no XP e no FSRS, é o da abertura quando o Gregor a aceita (D-126).
 */
async function outcomeOf(
  db: Db,
  log: LogRow,
  item: Pick<Item, 'kind' | 'dimension' | 'optionsJson'>,
) {
  const at = log.reviewedAt;
  const timezone = await getTimezone(db);
  const state = await getStateSnapshot(db, at, timezone);
  const [logs, earned, free] = await db.batch([
    selectLogs(db, log.skillId),
    db
      .select({ kind: proofs.kind, earnedAt: proofs.earnedAt })
      .from(proofs)
      .where(eq(proofs.reviewLogId, log.id))
      .orderBy(proofs.kind),
    selectFreePractice(db),
  ]);
  // A ofensiva soma a prática livre até esta tentativa; o resto não a conta (D-151).
  const dayStreak = streak(
    [...state.attempts, ...free].filter((attempt) => attempt.at <= at),
    at,
    timezone,
  );
  // A revisão pelo histórico até a tentativa; a prática livre não está em `logs` e não a muda.
  const until = logs.filter(
    (other) => other.reviewedAt < at || (other.reviewedAt === at && other.id <= log.id),
  );
  const card = deriveMemory({ logs: until, grades: [], skills: [], timezone }).memoryStates.find(
    ({ itemId }) => itemId === log.itemId,
  );
  const correct = correctOf(item.dimension, log.correct);
  if (log.freePractice) {
    return {
      id: log.id,
      correct: log.viewedSolution ? false : correct,
      awaitingGrade: false, // a prática livre não aceita Explicação
      proofsEarned: [],
      unlocked: [],
      dominated: false,
      xpGained: 0,
      nextDueAt: card?.dueAt ?? null,
      streak: dayStreak,
    } satisfies ReviewOutcome;
  }
  // A prova da Explicação chega depois, com a nota da Jane.
  const proofsEarned = earned.filter(({ earnedAt }) => earnedAt <= at).map(({ kind }) => kind);

  const after: SkillState[] = state.skills.map((skill) => ({
    ...skill,
    proofs: skill.proofs.filter((proof) => proof.at <= at),
  }));
  const before = after.map((skill) =>
    skill.id === log.skillId
      ? { ...skill, proofs: skill.proofs.filter(({ kind }) => !proofsEarned.includes(kind)) }
      : skill,
  );
  const isDominated = (all: SkillState[]) =>
    all.some((skill) => skill.id === log.skillId && skillStatus(skill, all).status === 'dominado');

  const outcome: ReviewOutcome = {
    id: log.id,
    correct: log.viewedSolution ? false : correct,
    awaitingGrade: correct === null && !log.viewedSolution,
    proofsEarned,
    unlocked: after
      .filter((skill, i) => {
        const old = before[i];
        return old !== undefined && isUnlocked(skill, after) && !isUnlocked(old, before);
      })
      .map(({ id, name }) => ({ id, name })),
    dominated: isDominated(after) && !isDominated(before),
    xpGained: xpOf(
      {
        kind: item.kind === 'cartao' ? 'cartao' : 'exercicio',
        correct,
        viewedSolution: log.viewedSolution,
        cardTry: log.attempt as Attempt['cardTry'], // CHECK review_logs_attempt_range
        writtenChars: item.optionsJson === null ? (log.response ?? '').trim().length : 0,
        proofsEarned,
      },
      isRepeatedHit({ itemId: log.itemId, at, openedAt: log.openedAt }, state.attempts, timezone),
    ),
    nextDueAt: card?.dueAt ?? null,
    streak: dayStreak,
  };
  return outcome;
}

async function findReplay(db: Db, input: ReviewInput): Promise<ReviewResult | undefined> {
  const [found] = await db
    .select({
      log: reviewLogs,
      item: { kind: items.kind, dimension: items.dimension, optionsJson: items.optionsJson },
    })
    .from(reviewLogs)
    .innerJoin(items, eq(items.id, reviewLogs.itemId))
    .where(eq(reviewLogs.id, input.id));
  if (found === undefined) return undefined;
  if (!isSameInput(found.log, found.item, input)) {
    return refuse('tentativa_diferente', 'essa tentativa já foi gravada com outros dados');
  }
  return { status: 'ok', replayed: true, outcome: await outcomeOf(db, found.log, found.item) };
}

const MAX_TRIES = 3;
// HIPÓTESE: até quanto uma hora já gravada pode estar à frente e ainda puxar a nova.
// Data errada no futuro, além disso, não puxa as seguintes.
const CLOCK_SKEW_MS = 60_000;

/** Grava a tentativa. `now` é a hora do servidor, e não a do aparelho. */
export async function recordReview(db: Db, input: ReviewInput, now: string): Promise<ReviewResult> {
  for (let i = 0; i < MAX_TRIES; i++) {
    // Antes de qualquer recusa: o item pode ter sido arquivado depois do primeiro envio.
    const replay = await findReplay(db, input);
    if (replay !== undefined) return replay;

    // As contagens vêm na primeira leitura: o que mudar daqui em diante derruba o lote. A
    // abertura vem junto: a que outra resposta usar depois muda a contagem. Sem abertura, a
    // busca dela não acha nada.
    const [[item], [counts], [opening]] = await db.batch([
      db.select().from(items).where(eq(items.id, input.itemId)),
      db
        .select({
          logs: sql<number>`(SELECT count(*) FROM review_logs)`,
          grades: sql<number>`(SELECT count(*) FROM explanation_grades)`,
        })
        .from(sql`(SELECT 1)`),
      db
        .select({
          itemId: itemOpenings.itemId,
          openedAt: itemOpenings.openedAt,
          // A tentativa que já usa a abertura. A coluna escrita por extenso: o drizzle a poria
          // sem a tabela, e no subselect ela seria `review_logs.id`.
          usedBy: sql<
            string | null
          >`(SELECT r.id FROM review_logs r WHERE r.opening_id = item_openings.id)`,
        })
        .from(itemOpenings)
        .where(eq(itemOpenings.id, input.openingId ?? '')),
    ]);
    // O mesmo envio gravou entre o `findReplay` e esta leitura: a volta seguinte o devolve.
    if (opening?.usedBy === input.id) continue;
    if (item === undefined) return refuse('item_inexistente', 'esse item não existe');
    if (item.archivedAt !== null) return refuse('item_arquivado', 'esse item foi arquivado');
    const judged = judge(item, input);
    if (typeof judged === 'string') return refuse('campos_do_item', judged);
    if (input.openingId !== undefined) {
      const problem = openingProblem(opening, item.id, now);
      if (problem !== undefined) {
        return refuse(
          'abertura_invalida',
          `${problem}; envie a resposta sem a abertura ou abra a questão de novo`,
        );
      }
    }

    const timezone = await getTimezone(db);
    if (input.freePractice === true) {
      if (input.roundId !== undefined) {
        return refuse('campos_do_item', 'a prática livre não tem rodada ("round_id")');
      }
      const state = await getStateSnapshot(db, now, timezone);
      if (!isFreePracticeItem(state, item.id)) {
        return refuse(
          'fora_da_pratica_livre',
          'a prática livre só aceita item já respondido, que não vence hoje, sem Explicação e de matéria ativa',
        );
      }
    }
    if (input.roundId !== undefined) {
      const state = await getStateSnapshot(db, now, timezone);
      const skill = state.skills.find(({ id }) => id === item.skillId);
      const target = { roundId: input.roundId, itemId: item.id };
      if (skill === undefined || !fitsRound(target, skill, state)) {
        return refuse(
          'rodada_invalida',
          'esse item não cabe na rodada atual; peça a rodada de novo',
        );
      }
    }

    const [logs, grades, [skill], provenRows] = await db.batch([
      selectLogs(db, item.skillId),
      selectGrades(db, item.skillId),
      db
        .select({ notApplicable: skills.notApplicableJson })
        .from(skills)
        .where(eq(skills.id, item.skillId)),
      db.select({ kind: proofs.kind }).from(proofs).where(eq(proofs.skillId, item.skillId)),
    ]);
    if (skill === undefined) throw new Error(`item ${item.id} sem Ofício`);

    // `logs` vem sem a prática livre (D-151): uma tentativa pode cair no mesmo milissegundo de
    // uma livre, que nenhuma regra ordena junto com ela.
    // Entra depois das que já estão gravadas: quem perdeu a corrida e refez chega com a
    // hora velha, e a prova cairia na tentativa alheia, que não a grava mais. Também evita
    // duas no mesmo milissegundo, que se ordenariam pelo ID.
    const limit = new Date(Date.parse(now) + CLOCK_SKEW_MS).toISOString();
    const latest = logs
      .map((other) => other.reviewedAt)
      .filter((at) => at <= limit)
      .sort()
      .at(-1);
    const reviewedAt =
      latest === undefined || latest < now ? now : new Date(Date.parse(latest) + 1).toISOString();
    const log = {
      id: input.id,
      itemId: item.id,
      skillId: item.skillId,
      reviewedAt,
      mode: input.mode,
      correct: judged.correct,
      grade: input.grade ?? null,
      answerMs: input.answerMs,
      viewedSolution: input.viewedSolution,
      reasoning: input.reasoning ?? null,
      response: storedResponse(input),
      followupAnswer: input.followupAnswer ?? null,
      attempt: judged.attempt,
      roundId: input.roundId ?? null,
      timed: input.timed,
      sessionId: input.sessionId ?? null,
      openingId: input.openingId ?? null,
      // Cópia da abertura: o gatilho `review_logs_opening_match` confere que é a mesma hora.
      openedAt: opening?.openedAt ?? null,
      freePractice: input.freePractice ?? false,
      createdAt: reviewedAt,
    } satisfies LogRow;

    // A mesma conta do `memory:rebuild`: rodá-lo depois não muda nada. A prática livre fica
    // de fora, como lá (D-140, D-151): não muda a revisão nem dá prova.
    const derived = deriveMemory({
      logs: log.freePractice ? logs : [...logs, { ...log, item }],
      grades,
      skills: [
        {
          id: item.skillId,
          notApplicable: skill.notApplicable,
          provenKinds: provenRows.map(({ kind }) => kind),
        },
      ],
      timezone,
    });
    const memory = derived.memoryStates.find(({ itemId }) => itemId === item.id);
    // Só as provas desta tentativa: a que faltava de antes, o Márcio confere no
    // `memory:rebuild` antes de gravar (D-091).
    const newProofs = derived.proofs.filter(({ reviewLogId }) => reviewLogId === log.id);

    // Conta todas, prática livre inclusive, como a leitura do começo: só serve para ver mudança.
    const changed = sql`(SELECT count(*) FROM review_logs) <> ${counts?.logs ?? 0}
      OR (SELECT count(*) FROM explanation_grades) <> ${counts?.grades ?? 0}
      OR NOT EXISTS (SELECT 1 FROM items WHERE id = ${item.id}
        AND archived_at IS NULL AND updated_at = ${item.updatedAt})`;
    try {
      await db.batch([
        abortIf(db, changed),
        db.insert(reviewLogs).values(log),
        ...(memory === undefined || input.viewedSolution || log.freePractice
          ? []
          : [
              db
                .insert(memoryStates)
                .values(memory)
                .onConflictDoUpdate({ target: memoryStates.itemId, set: memory }),
            ]),
        ...newProofs.map((proof) => db.insert(proofs).values(proof).onConflictDoNothing()),
      ]);
    } catch (error) {
      const [check] = await db
        .select({ changed: sql`${changed}`.mapWith(Boolean) })
        .from(sql`(SELECT 1)`);
      if (check?.changed !== true) throw error; // defeito, e não corrida
      continue;
    }
    return { status: 'ok', replayed: false, outcome: await outcomeOf(db, log, item) };
  }
  return (
    (await findReplay(db, input)) ??
    refuse('conflito', 'outras respostas entraram ao mesmo tempo; tente de novo')
  );
}

import { createHash } from 'node:crypto';
import {
  dayKeyOf,
  PLAN_MAX_MINUTES,
  planSession,
  recommendPlan,
  skillExercises,
  skillStatus,
  type CustomPlan,
  type DaySession,
  type SessionBlock,
  type SessionItem,
  type SessionMode,
  type StateSnapshot,
  type StudyMethod,
  type StudyPlan,
} from '@atelie/core';
import { asc, eq, inArray, sql, type SQL } from 'drizzle-orm';
import type { Db } from '../client';
import { newId } from '../import/ids';
import { items, plans, subjects } from '../schema';
import {
  clearChosenPlan,
  PLAN_METHODS,
  readChosenPlan,
  writeChosenPlan,
  type ChosenPlanInput,
} from './chosen-plan';
import { itemFields } from './items';
import { getTimezone } from './settings';
import { getStateSnapshot } from './snapshot';

/**
 * O plano vale para o dia (D-099): o hash leva o dia de calendário no lugar da hora. O
 * mesmo estado, no mesmo dia e com os mesmos parâmetros, é o mesmo plano. A escolha do aluno,
 * em forma canônica, entra como `plan`; sem escolha a chave não entra, e os hashes já gravados
 * não mudam (D-128, D-132).
 */
function hashOf(
  { now, ...state }: StateSnapshot,
  { mode, params }: DaySession,
  plan: CustomPlan | null,
): string {
  const day = dayKeyOf(state.timezone)(now);
  const key = plan === null ? { day, mode, params, state } : { day, mode, params, state, plan };
  return createHash('sha256').update(JSON.stringify(key)).digest('hex');
}

// Uma linha por item da sessão; o bloco pulado é uma linha sem Ofício (D-063).
function rowsOf(block: SessionBlock) {
  const row = (position: number, item: SessionItem | null) => ({
    block: block.block,
    kind: block.kind,
    position,
    skillId: item?.skillId ?? null,
    itemIds: item?.itemIds ?? [],
    minutes: item?.minutes ?? 0,
    reason: item?.reason ?? block.reason,
    breakdown: item?.breakdown ?? null,
  });
  return block.skipped ? [row(0, null)] : block.items.map((item, i) => row(i, item));
}

function insertPlan(db: Db, planId: string, hash: string, session: DaySession) {
  const { generatedAt: at, mode, params, blocks } = session;
  const insertItem = (row: ReturnType<typeof rowsOf>[number]): SQL => sql`
    INSERT INTO plan_items (id, plan_id, block, position, kind, skill_id, item_ids_json, minutes,
      skipped, reason_json, breakdown_json, created_at, updated_at)
    SELECT ${newId()}, ${planId}, ${row.block}, ${row.position}, ${row.kind}, ${row.skillId},
      ${JSON.stringify(row.itemIds)}, ${row.minutes}, ${row.skillId === null ? 1 : 0},
      ${JSON.stringify(row.reason)},
      ${row.breakdown === null ? null : JSON.stringify(row.breakdown)}, ${at}, ${at}
    WHERE EXISTS (SELECT 1 FROM plans WHERE id = ${planId})`;
  return [
    db.run(sql`
      INSERT INTO plans (id, generated_at, mode, params_json, state_hash)
      SELECT ${planId}, ${at}, ${mode}, ${JSON.stringify(params)}, ${hash}
      WHERE NOT EXISTS (SELECT 1 FROM plans WHERE state_hash = ${hash})`),
    // Só entram se o plano desta chamada entrou.
    ...blocks.flatMap(rowsOf).map((row) => db.run(insertItem(row))),
  ] as const;
}

// O plano já gravado deste estado, se houver: o primeiro, se dois pedidos o gravaram juntos.
async function savedPlan(db: Db, hash: string) {
  const [plan] = await db
    .select({ id: plans.id, generatedAt: plans.generatedAt })
    .from(plans)
    .where(eq(plans.stateHash, hash))
    .orderBy(asc(plans.generatedAt), asc(plans.id))
    .limit(1);
  return plan;
}

export type PlannedSession = DaySession & { planId: string };

// Uma matéria que a janela do plano mostra; a arquivada só vem se está na escolha (D-132).
export interface PlanOptionSubject {
  subjectId: string;
  name: string;
  archived: boolean;
}

// O que a janela do plano oferece (D-117, D-133).
export interface PlanOptions {
  subjects: PlanOptionSubject[]; // as ativas em ordem de nome, depois as arquivadas da escolha
  minutes: { completa: number; curta: number; max: number }; // os totais recomendados e o teto
  methods: StudyMethod[];
}

// A sessão do dia, com o recomendado do modo, a escolha de hoje e as opções da janela.
export type DaySessionView = PlannedSession & {
  recommended: StudyPlan;
  chosen: CustomPlan | null;
  options: PlanOptions;
};

// As matérias da janela, com o nome, que o Gregor não tem (D-123).
async function subjectOptions(
  db: Db,
  state: StateSnapshot,
  chosen: CustomPlan | null,
): Promise<PlanOptionSubject[]> {
  const names = new Map(
    (await db.select({ id: subjects.id, name: subjects.name }).from(subjects)).map((row) => [
      row.id,
      row.name,
    ]),
  );
  const cited = new Set(chosen?.subjects?.map((subject) => subject.subjectId));
  const byName = (a: PlanOptionSubject, b: PlanOptionSubject) =>
    a.name.localeCompare(b.name, 'pt-BR');
  const listed = state.subjects.flatMap((subject) => {
    const name = names.get(subject.id);
    if (name === undefined || (subject.archived && !cited.has(subject.id))) return [];
    return [{ subjectId: subject.id, name, archived: subject.archived }];
  });
  return [
    ...listed.filter((subject) => !subject.archived).sort(byName),
    ...listed.filter((subject) => subject.archived).sort(byName),
  ];
}

/**
 * A sessão do dia, gravada em `plans` e `plan_items`. Se o plano deste estado já existe,
 * nada é gravado, e a sessão é refeita com a hora dele: sai igual à primeira, com
 * `learnMinutes` e os motivos dos blocos, que as tabelas não guardam. Com escolha de hoje,
 * ela manda na sessão; `mode` só escolhe o `recommended` mostrado (D-132).
 */
async function daySession(
  db: Db,
  now: string,
  timezone: string,
  mode: SessionMode,
): Promise<DaySessionView> {
  // Fora do lote do snapshot: a escolha não é estado do Gregor.
  const chosen = await readChosenPlan(db, now, timezone);
  const state = await getStateSnapshot(db, now, timezone);
  const session = planSession(state, chosen ?? mode);
  const hash = hashOf(state, session, chosen);

  let plan = await savedPlan(db, hash);
  if (plan === undefined) {
    await db.batch([...insertPlan(db, newId(), hash, session)]);
    plan = await savedPlan(db, hash);
  }
  if (plan === undefined) throw new Error('o plano não foi gravado');
  // Tudo do mesmo estado, na hora do plano: a sessão, o recomendado e as opções. Com a hora do
  // plano igual à de agora, a sessão já está pronta.
  const at = { ...state, now: plan.generatedAt };
  const shown = plan.generatedAt === state.now ? session : planSession(at, chosen ?? mode);
  return {
    planId: plan.id,
    ...shown,
    ...(await planChoices(db, at, chosen, mode)),
  };
}

/** O recomendado do `mode` e as opções da janela do plano (D-127, D-132, D-133). */
async function planChoices(
  db: Db,
  state: StateSnapshot,
  chosen: CustomPlan | null,
  mode: SessionMode,
): Promise<Pick<DaySessionView, 'recommended' | 'chosen' | 'options'>> {
  const recommended = {
    completa: recommendPlan(state, 'completa'),
    curta: recommendPlan(state, 'curta'),
  };
  return {
    recommended: recommended[mode],
    chosen,
    options: {
      subjects: await subjectOptions(db, state, chosen),
      minutes: {
        completa: recommended.completa.minutes,
        curta: recommended.curta.minutes,
        max: PLAN_MAX_MINUTES,
      },
      methods: PLAN_METHODS,
    },
  };
}

export async function getDaySession(
  db: Db,
  now: string,
  mode: SessionMode,
): Promise<DaySessionView> {
  return daySession(db, now, await getTimezone(db), mode);
}

/**
 * Guarda a escolha de hoje e devolve a sessão dela, com o `recommended` do modo da escolha
 * (padrão `completa`). Só o modo, ou nada, não apaga a escolha (D-139): com ela, `{ mode }`
 * troca só o modo; sem ela, vale a sessão do modo pedido.
 */
export async function saveChosenPlan(
  db: Db,
  now: string,
  plan: ChosenPlanInput,
): Promise<DaySessionView> {
  const timezone = await getTimezone(db);
  const chosen = await writeChosenPlan(db, now, timezone, plan);
  return daySession(db, now, timezone, chosen?.mode ?? plan.mode ?? 'completa');
}

/**
 * Apaga a escolha de hoje e devolve a sessão recomendada do modo (D-139): o "Usar o
 * recomendado" da janela. Sem escolha, não muda nada (repetir dá o mesmo).
 */
export async function clearDayPlan(
  db: Db,
  now: string,
  mode: SessionMode,
): Promise<DaySessionView> {
  await clearChosenPlan(db);
  return daySession(db, now, await getTimezone(db), mode);
}

/**
 * A lista de exercícios de um Ofício aberto pela Fila de hoje (ATL-242), sem gravar nada. A
 * sessão é a mesma do `GET /api/session` (com a escolha de hoje, se houver): refeita na hora
 * do plano já gravado deste estado, ou em `now` se ainda não há plano (D-099). Assim a lista do
 * Ofício no bloco 2 é a do Painel.
 */
export async function getSkillExercises(db: Db, now: string, skillId: string, mode: SessionMode) {
  const timezone = await getTimezone(db);
  const chosen = await readChosenPlan(db, now, timezone);
  const state = await getStateSnapshot(db, now, timezone);
  const skill = state.skills.find(({ id }) => id === skillId);
  if (skill === undefined) return { status: 'inexistente' } as const;
  if (state.subjects.some(({ id, archived }) => archived && id === skill.subjectId)) {
    return { status: 'materia_arquivada' } as const;
  }
  const status = skillStatus(skill, state.skills);
  if (status.status === 'bloqueado') {
    return { status: 'bloqueado', reason: status.reason } as const;
  }

  const draft = planSession(state, chosen ?? mode);
  const plan = await savedPlan(db, hashOf(state, draft, chosen));
  const at = plan === undefined ? state : { ...state, now: plan.generatedAt };
  const session = plan === undefined ? draft : planSession(at, chosen ?? mode);
  const list = skillExercises(at, skill, session);
  // O que a tela precisa para mostrar a questão, na ordem da lista.
  const rows = await db
    .select(itemFields)
    .from(items)
    .where(
      inArray(
        items.id,
        list.exercises.map(({ itemId }) => itemId),
      ),
    );
  const byId = new Map(rows.map((row) => [row.id, row]));
  return {
    status: 'ok' as const,
    skillName: skill.name,
    ...list,
    exercises: list.exercises.flatMap((exercise) => {
      const item = byId.get(exercise.itemId);
      return item === undefined ? [] : [{ ...exercise, item }];
    }),
  };
}

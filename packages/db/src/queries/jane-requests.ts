import {
  activeFluencyItems,
  FLUENCY_MIN_DISTINCT_ITEMS,
  planSession,
  problemRound,
  type ISODate,
  type SkillState,
  type StateSnapshot,
} from '@atelie/core';
import { and, asc, eq, isNull } from 'drizzle-orm';
import type { Db } from '../client';
import { explanationGrades, items, reviewLogs, skills, subjects } from '../schema';
import { getTimezone } from './settings';
import { getStateSnapshot } from './snapshot';

// Avisos do que pedir à Jane (D-134): pela D-109 ela só gera ou corrige quando o Márcio pede
// pelo Duet. Fonte única da rota `GET /api/jane-requests` e do `pnpm jane:pending`. Só lê.

/** As tentativas de Explicação sem nota e sem solução vista, da mais antiga à mais nova. */
export const pendingExplanations = (db: Db) =>
  db
    .select({
      review_log_id: reviewLogs.id,
      reviewed_at: reviewLogs.reviewedAt,
      skill_id: reviewLogs.skillId,
      skill_name: skills.name,
      item_id: items.id,
      prompt: items.prompt,
      answer: items.answer,
      rubric: items.rubricJson,
      followup: items.followup,
      response: reviewLogs.response,
      followup_answer: reviewLogs.followupAnswer,
    })
    .from(reviewLogs)
    .innerJoin(items, eq(items.id, reviewLogs.itemId))
    .innerJoin(skills, eq(skills.id, reviewLogs.skillId))
    .leftJoin(explanationGrades, eq(explanationGrades.reviewLogId, reviewLogs.id))
    .where(
      and(
        eq(items.dimension, 'explicacao'),
        eq(reviewLogs.viewedSolution, false),
        isNull(explanationGrades.id),
      ),
    )
    .orderBy(asc(reviewLogs.reviewedAt), asc(reviewLogs.id));

export type JaneRequestKind = 'explicacoes' | 'problemas' | 'fluencia';

export interface JaneRequest {
  kind: JaneRequestKind;
  skillId: string | null; // null no aviso das Explicações, que junta todas
  skillName: string | null;
  subjectName: string | null;
  count: number | null; // só nas Explicações: quantas esperam a nota
  text: string; // para o Painel
  prompt: string; // para colar no Duet; nomes, não IDs (o comando dá os IDs na hora)
}

const PC_STEPS =
  'Rode `pnpm jane:pending` na pasta do Ateliê no PC, gere o arquivo pela skill atelie-conteudo, confira com `pnpm import:validate` e importe com `pnpm import:run`.';

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

function explanationsRequest(count: number): JaneRequest {
  const what = plural(count, 'Explicação esperando avaliação', 'Explicações esperando avaliação');
  return {
    kind: 'explicacoes',
    skillId: null,
    skillName: null,
    subjectName: null,
    count,
    text: what,
    prompt: `Jane, avalie no Ateliê ${count === 1 ? 'a Explicação' : `as ${count} Explicações`} esperando nota. Rode \`pnpm jane:pending\` na pasta do Ateliê no PC, dê as notas pelo arquivo de Explicações pendentes, confira com \`pnpm import:validate\` e importe com \`pnpm import:run\`.`,
  };
}

/** O que falta, nas palavras do Gregor: a categoria dos problemas ou quantos de Fluência. */
function lackingOf(kind: 'problemas' | 'fluencia', skill: SkillState, state: StateSnapshot) {
  if (kind === 'problemas') return problemRound(skill, state).reason.join('; ');
  const lacking = FLUENCY_MIN_DISTINCT_ITEMS - activeFluencyItems(skill, state).length;
  return `${lacking === 1 ? 'falta' : 'faltam'} ${plural(lacking, 'exercício diferente', 'exercícios diferentes')} de Fluência procedimental`;
}

function skillRequest(
  kind: 'problemas' | 'fluencia',
  skill: SkillState,
  subjectName: string,
  state: StateSnapshot,
): JaneRequest {
  const what = kind === 'problemas' ? 'problemas novos' : 'exercícios de Fluência procedimental';
  return {
    kind,
    skillId: skill.id,
    skillName: skill.name,
    subjectName,
    count: null,
    text: `${subjectName} · ${skill.name}: ${lackingOf(kind, skill, state)}`,
    prompt: `Jane, gere ${what} para o Ofício "${skill.name}", da matéria "${subjectName}", no Ateliê. ${PC_STEPS}`,
  };
}

/**
 * Os avisos de hoje: as Explicações primeiro (corrigir é rápido e destrava logo), depois um
 * por Ofício aguardando **e por causa**, na ordem de `waiting` (D-119). A Explicação que espera
 * a nota entra no primeiro aviso, contada pelo critério do `grades:export`, com as de matéria
 * arquivada. A lista não é filtrada pelo plano escolhido do dia: falta conteúdo de qualquer
 * jeito. Ofício a que falta só Compreensão conceitual ou Autonomia sem item nunca aguarda e
 * não gera aviso (limite aceito na D-134).
 */
export async function getJaneRequests(db: Db, now: ISODate): Promise<JaneRequest[]> {
  const state = await getStateSnapshot(db, now, await getTimezone(db));
  const [explanations, subjectRows] = await Promise.all([
    pendingExplanations(db),
    db.select({ id: subjects.id, name: subjects.name }).from(subjects),
  ]);
  const subjectNames = new Map(subjectRows.map(({ id, name }) => [id, name]));
  // O teto do modo não muda a lista; `planSession` não grava plano (só `getDaySession` grava).
  const { waiting } = planSession(state, 'completa');
  const requests = explanations.length > 0 ? [explanationsRequest(explanations.length)] : [];
  for (const { skillId, causes } of waiting) {
    const skill = state.skills.find(({ id }) => id === skillId);
    if (skill === undefined) continue;
    const subjectName = subjectNames.get(skill.subjectId) ?? '';
    for (const cause of causes) {
      if (cause === 'sem_problemas') {
        requests.push(skillRequest('problemas', skill, subjectName, state));
      }
      if (cause === 'sem_exercicios') {
        requests.push(skillRequest('fluencia', skill, subjectName, state));
      }
    }
  }
  return requests;
}

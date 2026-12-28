import {
  contentNeeds,
  DIMENSION_NAMES,
  plural,
  type ContentNeed,
  type ISODate,
  type ProofKind,
  type StateSnapshot,
} from '@atelie/core';
import { and, asc, eq, isNull } from 'drizzle-orm';
import type { Db } from '../client';
import { explanationGrades, items, reviewLogs, skills, subjects } from '../schema';
import { getTimezone } from './settings';
import { getStateSnapshot } from './snapshot';

// Avisos do que pedir à Jane (D-134, D-136, D-137): pela D-109 ela só gera ou corrige quando o
// Márcio pede pelo Duet. Fonte única da rota `GET /api/jane-requests` e do `pnpm jane:pending`.
// O que falta vem do Gregor (`contentNeeds`); aqui só entram os nomes e os textos. Só lê.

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

/** Até 3 Ofícios da mesma matéria por arquivo de conteúdo (D-131): um pedido por grupo. */
export const SKILLS_PER_FILE = 3;

// As Explicações esperando a nota: um aviso só, que junta todas.
export interface ExplanationsRequest {
  kind: 'explicacoes';
  count: number;
  text: string; // para o Painel
  prompt: string; // para colar no Duet
}

// Um Ofício com dimensão sem conteúdo, aguardando ou não (D-136): um aviso por Ofício.
export interface ContentRequest {
  kind: 'conteudo';
  skillId: string;
  skillName: string;
  subjectId: string;
  subjectName: string;
  waiting: boolean; // fora do bloco 2: o mais urgente
  needs: ContentNeed['needs'];
  text: string; // para o Painel
  prompt: string; // para colar no Duet; nomes, não IDs (o comando dá os IDs na hora)
}

export type JaneRequest = ExplanationsRequest | ContentRequest;

export interface JaneRequests {
  requests: JaneRequest[];
  // Todos os pedidos num texto só, com os passos do PC uma vez, para o "copiar tudo"; `null`
  // sem pedido. Os Ofícios vão em grupos de até `SKILLS_PER_FILE` da mesma matéria.
  prompt: string | null;
}

const listed = (parts: readonly string[]) =>
  parts.length <= 1 ? parts.join('') : `${parts.slice(0, -1).join(', ')} e ${parts.at(-1)}`;

const VALIDATE_AND_IMPORT = 'confira com `pnpm import:validate` e importe com `pnpm import:run`.';
const RUN_PENDING = 'Rode `pnpm jane:pending` na pasta do Ateliê no PC';
const GRADE_STEP = 'dê as notas pelo arquivo de Explicações pendentes';
const CONTENT_STEP = 'gere o arquivo pela skill atelie-conteudo';

// O que gerar para cada dimensão, nas palavras do pedido; os nomes vêm do Gregor.
const WHAT: Record<ProofKind, string> = {
  conceitual: `exercícios de ${DIMENSION_NAMES.conceitual}`,
  fluencia: `exercícios de ${DIMENSION_NAMES.fluencia}`,
  problemas: 'problemas novos',
  autonomia: `exercícios gerais (para a ${DIMENSION_NAMES.autonomia})`,
  explicacao: `exercícios de ${DIMENSION_NAMES.explicacao}`,
};

const whatOf = (needs: ContentNeed['needs']) =>
  listed(needs.map(({ dimension }) => WHAT[dimension]));
const explanationsOf = (count: number) =>
  count === 1 ? 'a Explicação' : `as ${count} Explicações`;

function explanationsRequest(count: number): ExplanationsRequest {
  return {
    kind: 'explicacoes',
    count,
    text: plural(count, 'Explicação esperando avaliação', 'Explicações esperando avaliação'),
    prompt: `Jane, avalie no Ateliê ${explanationsOf(count)} esperando nota. ${RUN_PENDING}, ${GRADE_STEP}, ${VALIDATE_AND_IMPORT}`,
  };
}

function contentRequest(
  { skillId, waiting, needs }: ContentNeed,
  skill: { name: string; subjectId: string },
  subjectName: string,
): ContentRequest {
  const reasons = needs.map(({ reason }) => reason).join('; ');
  return {
    kind: 'conteudo',
    skillId,
    skillName: skill.name,
    subjectId: skill.subjectId,
    subjectName,
    waiting,
    needs,
    text: `${subjectName} · ${skill.name}${waiting ? ' (aguardando)' : ''}: ${reasons}`,
    prompt: `Jane, gere ${whatOf(needs)} para o Ofício "${skill.name}", da matéria "${subjectName}", no Ateliê. ${RUN_PENDING}, ${CONTENT_STEP}, ${VALIDATE_AND_IMPORT}`,
  };
}

/**
 * Os Ofícios em grupos de até `SKILLS_PER_FILE` da mesma matéria, um por arquivo de conteúdo
 * (D-131). Os grupos ficam na ordem do primeiro Ofício de cada um; dentro, na ordem recebida.
 */
export function groupBySubject<T extends { subjectId: string }>(
  requests: readonly T[],
): [T, ...T[]][] {
  const groups: [T, ...T[]][] = [];
  const open = new Map<string, [T, ...T[]]>();
  for (const request of requests) {
    const group = open.get(request.subjectId);
    if (group !== undefined && group.length < SKILLS_PER_FILE) {
      group.push(request);
    } else {
      const fresh: [T, ...T[]] = [request];
      groups.push(fresh);
      open.set(request.subjectId, fresh);
    }
  }
  return groups;
}

function allInOne(requests: readonly JaneRequest[]): string | null {
  if (requests.length === 0) return null;
  const content = requests.filter((request) => request.kind === 'conteudo');
  const grading = requests.filter((request) => request.kind === 'explicacoes');
  const lines = grading.map(({ count }) => `- avalie ${explanationsOf(count)} esperando nota;`);
  for (const group of groupBySubject(content)) {
    const skills = group.map((request) => `para "${request.skillName}", ${whatOf(request.needs)}`);
    lines.push(`- num arquivo da matéria "${group[0].subjectName}", gere ${skills.join('; ')};`);
  }
  const steps = [
    ...(grading.length > 0 ? [GRADE_STEP] : []),
    ...(content.length > 0 ? ['gere cada arquivo pela skill atelie-conteudo'] : []),
  ];
  return [
    'Jane, no Ateliê:',
    ...lines,
    `${RUN_PENDING}, ${steps.join(', ')}, ${VALIDATE_AND_IMPORT}`,
  ].join('\n');
}

/**
 * Os avisos de hoje, sem banco: as Explicações primeiro (corrigir é rápido e destrava logo),
 * depois um por Ofício com dimensão sem conteúdo, na ordem de `contentNeeds`: os aguardando
 * primeiro (D-136). `pendingCount` são as Explicações que esperam a nota, contadas pelo
 * critério do `grades:export`, com as de matéria arquivada. A lista não é filtrada pelo plano
 * escolhido do dia: falta conteúdo de qualquer jeito.
 */
export function janeRequestsOf(
  state: StateSnapshot,
  pendingCount: number,
  subjectNames: ReadonlyMap<string, string>,
): JaneRequests {
  const skillsById = new Map(state.skills.map((skill) => [skill.id, skill]));
  const requests: JaneRequest[] = pendingCount > 0 ? [explanationsRequest(pendingCount)] : [];
  for (const need of contentNeeds(state)) {
    const skill = skillsById.get(need.skillId);
    const subjectName = skill === undefined ? undefined : subjectNames.get(skill.subjectId);
    // O Gregor só devolve Ofícios do snapshot, de matéria que existe: não acontece.
    if (skill === undefined || subjectName === undefined) continue;
    requests.push(contentRequest(need, skill, subjectName));
  }
  return { requests, prompt: allInOne(requests) };
}

/** Os avisos de agora (`janeRequestsOf`), lidos do banco. */
export async function getJaneRequests(db: Db, now: ISODate): Promise<JaneRequests> {
  const state = await getStateSnapshot(db, now, await getTimezone(db));
  const [explanations, subjectRows] = await Promise.all([
    pendingExplanations(db),
    db.select({ id: subjects.id, name: subjects.name }).from(subjects),
  ]);
  return janeRequestsOf(
    state,
    explanations.length,
    new Map(subjectRows.map(({ id, name }) => [id, name])),
  );
}

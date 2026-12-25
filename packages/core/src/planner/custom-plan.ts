import * as params from '../params';
import type {
  CustomPlan,
  DaySession,
  PlanChoice,
  PlanSubject,
  SessionBlock,
  SessionMode,
  StateSnapshot,
  StudyMethod,
  StudyPlan,
  ULID,
} from '../types';
import { plural } from './order';
import { blockOf, METHODS, MODE_NAMES, planSubjects } from './plan';
import { byWeight, type SubjectSlice } from './split';

// O plano personalizado (docs/03-gregor.md, seção 5; D-117, D-118, D-128): o que o aluno monta
// na janela, ajustado com motivo, nunca recusado.

const METHOD_NAMES = {
  leitura: 'leitura',
  exercicios: 'exercícios',
  revisoes: 'revisões',
  cartoes: 'cartões',
} as const satisfies Record<StudyMethod, string>;

/** O plano personalizado já ajustado: o que a sessão usa e os motivos de cada ajuste. */
export interface NormalizedPlan {
  minutes: number;
  methods: Record<StudyMethod, PlanChoice>;
  // As matérias escolhidas, na ordem recebida; `null` = nenhuma escolhida, valem as do recomendado.
  scope: { subjectId: ULID; minutes?: number }[] | null;
  // Os minutos escolhidos por matéria, quando todas as escolhidas têm; são o peso da divisão.
  subjectMinutes: ReadonlyMap<ULID, number> | null;
  subjectNotes: ReadonlyMap<ULID, string[]>;
  reason: string[];
  notices: string[];
  sameAsRecommended: boolean;
}

const sum = (values: readonly number[]): number => values.reduce((total, n) => total + n, 0);

/**
 * Minutos válidos: número finito, inteiro (para baixo), de 0 a `PLAN_MAX_MINUTES`. O que não é
 * vira o mais próximo válido, com o motivo.
 */
function clean(value: unknown, what: string): PlanChoice {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) {
    return { minutes: 0, reason: [`${what}: valor inválido, vira 0 min`] };
  }
  const whole = Math.floor(value);
  const minutes = Math.min(whole, params.PLAN_MAX_MINUTES);
  return {
    minutes,
    reason: [
      ...(whole !== value ? [`${what}: ${value} min arredondados para ${whole}`] : []),
      ...(minutes < whole
        ? [`${what}: ${whole} min acima de ${params.PLAN_MAX_MINUTES}, cortados no teto`]
        : []),
    ],
  };
}

/** A matéria pelo primeiro Ofício dela: o Gregor não recebe o nome da matéria. */
export function subjectLabel(state: StateSnapshot, subjectId: ULID): string {
  const skill = state.skills.find((candidate) => candidate.subjectId === subjectId);
  return skill === undefined ? `matéria ${subjectId}` : `matéria de "${skill.name}"`;
}

// Reparte `target` pelos minutos de `from`, com a linha do ajuste em quem mudou.
function scaled(
  from: Record<StudyMethod, PlanChoice>,
  target: number,
  why: (before: number, after: number) => string,
): Record<StudyMethod, PlanChoice> {
  const parts = byWeight(
    METHODS.map((method) => from[method].minutes),
    target,
  );
  return Object.fromEntries(
    METHODS.map((method, i) => {
      const before = from[method].minutes;
      const after = parts[i] ?? 0;
      const reason =
        before === after ? from[method].reason : [...from[method].reason, why(before, after)];
      return [method, { minutes: after, reason }];
    }),
  ) as Record<StudyMethod, PlanChoice>;
}

function normalizeMethods(
  custom: CustomPlan,
  base: StudyPlan,
  reason: string[],
): Record<StudyMethod, PlanChoice> {
  const given = METHODS.filter((method) => custom.methods?.[method] !== undefined);
  const total =
    custom.minutes === undefined
      ? { minutes: 0, reason: [] }
      : clean(custom.minutes, 'tempo total');
  reason.push(...total.reason);
  const chosen = Object.fromEntries(
    METHODS.map((method) => {
      if (!given.includes(method)) {
        return [method, { minutes: 0, reason: ['0 min: método não escolhido'] }];
      }
      const value = clean(custom.methods?.[method], METHOD_NAMES[method]);
      return [
        method,
        { minutes: value.minutes, reason: [`${value.minutes} min escolhidos`, ...value.reason] },
      ];
    }),
  ) as Record<StudyMethod, PlanChoice>;
  const chosenSum = sum(METHODS.map((method) => chosen[method].minutes));

  let methods: Record<StudyMethod, PlanChoice>;
  if (given.length > 0 && chosenSum > 0) {
    methods = chosen;
    if (total.minutes > 0 && total.minutes !== chosenSum) {
      reason.push(
        `métodos ajustados de ${chosenSum} para ${total.minutes} min, o tempo total escolhido`,
      );
      methods = scaled(
        chosen,
        total.minutes,
        (b, a) => `ajustado de ${b} para ${a} min, pelo tempo total`,
      );
    }
  } else {
    // Nenhum método, ou todos com 0: a divisão do recomendado, no tempo escolhido.
    if (given.length > 0)
      reason.push('os métodos escolhidos somam 0 min: vale a divisão do recomendado');
    const recommended = Object.fromEntries(
      METHODS.map((method) => [
        method,
        {
          minutes: base.methods[method].minutes,
          reason: [`${base.methods[method].minutes} min, como no recomendado`],
        },
      ]),
    ) as Record<StudyMethod, PlanChoice>;
    if (total.minutes === 0) {
      if (custom.minutes !== undefined) reason.push('tempo total 0: vale o do recomendado');
      methods = recommended;
    } else {
      methods = scaled(
        recommended,
        total.minutes,
        (b, a) => `${a} min: os ${b} do recomendado, na proporção do tempo escolhido`,
      );
    }
  }

  const methodSum = sum(METHODS.map((method) => methods[method].minutes));
  if (methodSum > params.PLAN_MAX_MINUTES) {
    reason.push(
      `tempo total de ${methodSum} min acima de ${params.PLAN_MAX_MINUTES}: cortado no teto`,
    );
    methods = scaled(
      methods,
      params.PLAN_MAX_MINUTES,
      (b, a) => `cortado de ${b} para ${a} min, pelo teto do tempo total`,
    );
  }
  return methods;
}

function normalizeSubjects(
  state: StateSnapshot,
  custom: CustomPlan,
  reason: string[],
  notes: Map<ULID, string[]>,
): NormalizedPlan['scope'] {
  const given = custom.subjects ?? [];
  if (given.length === 0) return null;
  const scope: { subjectId: ULID; minutes?: number }[] = [];
  for (const entry of given) {
    const label = subjectLabel(state, entry.subjectId);
    const subject = state.subjects.find((candidate) => candidate.id === entry.subjectId);
    if (scope.some((chosen) => chosen.subjectId === entry.subjectId)) {
      reason.push(`${label}: repetida, vale a primeira`);
    } else if (subject === undefined) {
      reason.push(`${label}: não existe, sai do plano`);
    } else if (subject.archived) {
      reason.push(`${label}: arquivada, sai do plano`);
    } else if (entry.minutes === undefined) {
      scope.push({ subjectId: entry.subjectId });
    } else {
      const value = clean(entry.minutes, label);
      if (value.minutes === 0) {
        // 0 min é a matéria desmarcada (a do rodízio no recomendado vem assim).
        reason.push(...value.reason, `${label}: 0 min escolhidos, sai do plano`);
      } else {
        scope.push({ subjectId: entry.subjectId, minutes: value.minutes });
        if (value.reason.length > 0) notes.set(entry.subjectId, value.reason);
      }
    }
  }
  if (scope.length === 0) {
    reason.push('nenhuma matéria válida escolhida: valem as do recomendado');
    return null;
  }
  return scope;
}

// Igual ao recomendado: mesmo total, mesmos métodos, mesmas matérias (sem as de 0 min) e, onde o
// aluno deu minutos, os mesmos. Comparado antes de os minutos virarem peso.
function sameAs(
  base: StudyPlan,
  methods: Record<StudyMethod, PlanChoice>,
  scope: NormalizedPlan['scope'],
): boolean {
  const subjects = base.subjects.filter((subject) => subject.minutes > 0);
  const sameSubjects =
    scope === null ||
    (scope.length === subjects.length &&
      scope.every((entry) => {
        const recommended = subjects.find((subject) => subject.subjectId === entry.subjectId);
        return (
          recommended !== undefined &&
          (entry.minutes ?? recommended.minutes) === recommended.minutes
        );
      }));
  return (
    sameSubjects &&
    METHODS.every((method) => methods[method].minutes === base.methods[method].minutes)
  );
}

/**
 * Ajusta o plano do aluno (D-118, D-128). Minutos inválidos viram 0, frações vão para baixo e o
 * que passa de `PLAN_MAX_MINUTES` é cortado. Método ausente com algum dado = 0; nenhum dado (ou
 * todos 0) = os do recomendado, no tempo escolhido. Total ausente ou 0 = a soma dos métodos; os
 * métodos que não somam o total são escalados a ele; o total é cortado no teto depois da soma.
 * Matéria repetida, inexistente, arquivada ou com 0 min sai; sem nenhuma, valem as do
 * recomendado. Minutos por matéria só valem se todas as escolhidas têm.
 */
export function normalizePlan(
  state: StateSnapshot,
  custom: CustomPlan,
  mode: SessionMode,
  base: StudyPlan,
): NormalizedPlan {
  const reason: string[] = [];
  const notices: string[] = [];
  const notes = new Map<ULID, string[]>();
  if (custom.mode !== undefined && custom.mode !== mode) {
    reason.push('modo inválido: vale a sessão Completa');
  }
  const methods = normalizeMethods(custom, base, reason);
  const scope = normalizeSubjects(state, custom, reason, notes);
  let subjectMinutes: Map<ULID, number> | null = null;
  if (scope !== null) {
    const withMinutes = scope.flatMap((entry) =>
      entry.minutes === undefined ? [] : [[entry.subjectId, entry.minutes] as const],
    );
    if (withMinutes.length === scope.length) subjectMinutes = new Map(withMinutes);
    else if (withMinutes.length > 0) {
      reason.push(
        'minutos por matéria só valem com minutos em todas as escolhidas: divisão pelo peso',
      );
    }
  }
  const study = methods.leitura.minutes + methods.exercicios.minutes;
  const chosenStudy = subjectMinutes === null ? study : sum([...subjectMinutes.values()]);
  if (chosenStudy !== study) {
    notices.push(
      `as matérias somam ${chosenStudy} min e leitura + exercícios, ${study}: as matérias ficam na proporção dos minutos escolhidos`,
    );
  }
  return {
    minutes: sum(METHODS.map((method) => methods[method].minutes)),
    methods,
    scope,
    subjectMinutes,
    subjectNotes: notes,
    reason: [`plano personalizado a partir da sessão ${MODE_NAMES[mode]}`, ...reason],
    notices,
    sameAsRecommended: sameAs(base, methods, scope),
  };
}

/**
 * O plano aplicado, em `DaySession.plan`: os métodos como ficaram depois dos ajustes; as matérias
 * com os minutos que cada uma tem no bloco 2, como no recomendado. A matéria escolhida sem
 * nenhum Ofício candidato vem com 0 min e o motivo.
 */
export function customPlanOf(
  state: StateSnapshot,
  plan: NormalizedPlan,
  { blocks, slices }: { blocks: readonly SessionBlock[]; slices: readonly SubjectSlice[] },
): StudyPlan {
  const inBlock = planSubjects(state, blockOf(blocks, 'materia_nova'), slices);
  const missing: PlanSubject[] = (plan.scope ?? [])
    .filter((entry) => !inBlock.some((subject) => subject.subjectId === entry.subjectId))
    .map((entry) => ({
      subjectId: entry.subjectId,
      minutes: 0,
      reason: ['nenhum Ofício disponível nesta matéria hoje'],
    }));
  const subjects = [...inBlock, ...missing].map((subject) => ({
    ...subject,
    reason: [...subject.reason, ...(plan.subjectNotes.get(subject.subjectId) ?? [])],
  }));
  return {
    source: 'personalizado',
    minutes: plan.minutes,
    subjects,
    methods: plan.methods,
    reason: [`${plan.reason[0] ?? ''}: ${plan.minutes} min`, ...plan.reason.slice(1)],
  };
}

const itemsOf = (blocks: readonly SessionBlock[]) => blocks.flatMap((block) => block.items);

/**
 * O que o recomendado do mesmo modo traria e o plano deixou de fora, separado por causa (D-128):
 * matéria não escolhida ("inclua a matéria") ou falta de minutos ("com N min ... entram").
 */
function leftOut(
  state: StateSnapshot,
  plan: NormalizedPlan,
  recommended: readonly SessionBlock[],
  session: readonly SessionBlock[],
  [one, many]: [string, string],
  method: 'revisoes' | 'cartoes',
  cost: number,
): string[] {
  const taken = new Set(itemsOf(session).flatMap((item) => item.itemIds));
  const subjectOf = new Map(state.skills.map((skill) => [skill.id, skill.subjectId]));
  const chosen = (skillId: ULID) =>
    plan.scope === null || plan.scope.some((entry) => entry.subjectId === subjectOf.get(skillId));
  let outside = 0;
  let short = 0;
  for (const item of itemsOf(recommended)) {
    const missing = item.itemIds.filter((itemId) => !taken.has(itemId)).length;
    if (chosen(item.skillId)) short += missing;
    else outside += missing;
  }
  const left = (n: number) => `${plural(n, one, many)} ${n === 1 ? 'ficou' : 'ficaram'} de fora`;
  return [
    ...(outside > 0
      ? [
          `${left(outside)}, de matéria fora do plano: inclua a matéria para revê-${outside === 1 ? 'lo' : 'los'}`,
        ]
      : []),
    ...(short > 0
      ? [
          `${left(short)}: com ${plan.methods[method].minutes + Math.ceil(short * cost)} min de ${METHOD_NAMES[method]} ${short === 1 ? 'ele entra' : 'eles entram'}`,
        ]
      : []),
  ];
}

/**
 * Os avisos do plano personalizado: curtos, com o motivo e a sugestão, sem bloquear nada (D-118).
 * Matéria escolhida sem Ofício para hoje; leitura que não coube; revisões e cartões que o
 * recomendado traria; sessão menor que o tempo escolhido.
 */
export function customNotices(
  state: StateSnapshot,
  plan: NormalizedPlan,
  base: DaySession,
  session: DaySession,
  slices: readonly SubjectSlice[],
): string[] {
  const study = blockOf(session.blocks, 'materia_nova');
  const noSkill = (plan.scope ?? []).flatMap((entry) => {
    const slice = slices.find((candidate) => candidate.subjectId === entry.subjectId);
    const inBlock = study.items.some(
      (item) =>
        state.skills.find((skill) => skill.id === item.skillId)?.subjectId === entry.subjectId,
    );
    if (inBlock || plan.methods.leitura.minutes + plan.methods.exercicios.minutes === 0) return [];
    if (slice === undefined)
      return [`${subjectLabel(state, entry.subjectId)}: nenhum Ofício disponível hoje`];
    return slice.minutes === 0
      ? [`${subjectLabel(state, entry.subjectId)}: ${slice.reason.join('; ')}`]
      : [];
  });

  const chosenReading = plan.methods.leitura.minutes;
  const reading = sum(study.items.map((item) => item.learnMinutes));
  const readingNotice =
    study.items.length === 0 || reading >= chosenReading
      ? []
      : study.items.some(
            (item) => state.skills.find((skill) => skill.id === item.skillId)?.hasStudy,
          )
        ? [
            `a leitura coube em ${reading} dos ${chosenReading} min escolhidos: o resto fica nos exercícios`,
          ]
        : [
            `nenhum Ofício de hoje tem texto de estudo: os ${chosenReading} min de leitura ficam nos exercícios`,
          ];

  const pick = (blocks: readonly SessionBlock[], kinds: readonly string[]) =>
    blocks.filter((block) => kinds.includes(block.kind));
  const reviews = leftOut(
    state,
    plan,
    pick(base.blocks, ['revisao_previa', 'reforco']),
    pick(session.blocks, ['revisao_previa', 'materia_nova', 'reforco']),
    ['exercício de revisão', 'exercícios de revisão'],
    'revisoes',
    params.MIN_PER_MINI,
  );
  const cards = leftOut(
    state,
    plan,
    pick(base.blocks, ['cartoes']),
    pick(session.blocks, ['cartoes']),
    ['cartão', 'cartões'],
    'cartoes',
    params.MIN_PER_CARD,
  );

  const minutes = sum(session.blocks.map((block) => block.minutes));
  const spare =
    minutes < plan.minutes
      ? [
          `a sessão tem ${minutes} dos ${plan.minutes} min escolhidos: sobram ${plan.minutes - minutes} min`,
        ]
      : [];
  return [...plan.notices, ...noSkill, ...readingNotice, ...reviews, ...cards, ...spare];
}

import type { CustomPlan, StudyMethod } from '@atelie/core';
import { eq } from 'drizzle-orm';
import { z } from 'zod';
import type { Db } from '../client';
import { settings } from '../schema';
import { getSetting, setSetting } from './settings';

// O plano que o aluno escolheu para o dia (D-117, D-132), na chave `plano_do_dia` de `settings`.
// Diferente das outras chaves, esta é validada aqui, na leitura e na escrita: o valor entra no
// hash do plano (D-128) e precisa sair sempre na mesma forma.

export const CHOSEN_PLAN_KEY = 'plano_do_dia';

// Teto da lista de matérias: o corpo já tem limite, mas lista que cresce tem o seu (docs/12).
const MAX_PLAN_SUBJECTS = 100;
const MAX_SUBJECT_ID = 100;

// Os quatro métodos, todos e só eles (`satisfies` falha se o Gregor ganhar ou perder um).
const methodShape = {
  leitura: z.number().optional(),
  exercicios: z.number().optional(),
  revisoes: z.number().optional(),
  cartoes: z.number().optional(),
} satisfies Record<StudyMethod, z.ZodType>;

export const PLAN_METHODS = Object.keys(methodShape) as StudyMethod[];

/**
 * O formato do `CustomPlan`. Só o formato: minuto negativo, fracionado ou enorme e matéria que
 * não existe passam, e o Gregor ajusta com motivo (D-118). `z.number()` recusa `Infinity`
 * (`1e999` no `JSON.parse`) e `NaN`.
 */
export const customPlanSchema = z.strictObject({
  mode: z.enum(['completa', 'curta']).optional(),
  minutes: z.number().optional(),
  subjects: z
    .array(
      z.strictObject({
        subjectId: z.string().max(MAX_SUBJECT_ID),
        minutes: z.number().optional(),
      }),
    )
    .max(MAX_PLAN_SUBJECTS)
    .optional(),
  methods: z.strictObject(methodShape).optional(),
});

// O que chega da borda, já no formato; `CustomPlan` também serve.
export type ChosenPlanInput = z.infer<typeof customPlanSchema>;

const storedSchema = z.strictObject({ dia: z.string(), plano: customPlanSchema });

/**
 * Forma canônica: chaves em ordem fixa, matérias na ordem recebida, sem chave vazia (lista de
 * matérias vazia e métodos sem nenhum valem o mesmo que ausentes para o Gregor). Duas escolhas
 * iguais com as chaves em outra ordem dão o mesmo JSON, e o mesmo hash.
 */
export function canonicalPlan(plan: ChosenPlanInput): CustomPlan {
  const methods = PLAN_METHODS.flatMap((method) => {
    const minutes = plan.methods?.[method];
    return minutes === undefined ? [] : [[method, minutes] as const];
  });
  return {
    ...(plan.mode === undefined ? {} : { mode: plan.mode }),
    ...(plan.minutes === undefined ? {} : { minutes: plan.minutes }),
    ...(plan.subjects === undefined || plan.subjects.length === 0
      ? {}
      : {
          subjects: plan.subjects.map(({ subjectId, minutes }) =>
            minutes === undefined ? { subjectId } : { subjectId, minutes },
          ),
        }),
    ...(methods.length === 0 ? {} : { methods: Object.fromEntries(methods) }),
  };
}

// Só o modo (ou nada) não é escolha: é o recomendado daquele modo (D-128).
export const isChoice = (plan: CustomPlan): boolean =>
  plan.minutes !== undefined || plan.subjects !== undefined || plan.methods !== undefined;

// O dia de calendário de `now` no fuso (D-099), em `AAAA-MM-DD`.
export const dayOf = (now: string, timezone: string): string =>
  new Intl.DateTimeFormat('en-CA', { timeZone: timezone }).format(new Date(now));

/**
 * A escolha de hoje, ou `null`. Valor de outro dia ou ilegível também é `null`, sem erro: uma
 * escolha estragada não pode travar a sessão (D-118).
 */
export async function readChosenPlan(
  db: Db,
  now: string,
  timezone: string,
): Promise<CustomPlan | null> {
  const stored = storedSchema.safeParse(await getSetting(db, CHOSEN_PLAN_KEY));
  if (!stored.success || stored.data.dia !== dayOf(now, timezone)) return null;
  const plan = canonicalPlan(stored.data.plano);
  return isChoice(plan) ? plan : null;
}

/** Grava a escolha de hoje (troca a anterior) ou, se não é escolha, apaga a chave. */
export async function writeChosenPlan(
  db: Db,
  now: string,
  timezone: string,
  plan: ChosenPlanInput,
): Promise<void> {
  const canonical = canonicalPlan(customPlanSchema.parse(plan));
  if (!isChoice(canonical)) {
    await db.delete(settings).where(eq(settings.key, CHOSEN_PLAN_KEY));
    return;
  }
  await setSetting(db, CHOSEN_PLAN_KEY, { dia: dayOf(now, timezone), plano: canonical });
}

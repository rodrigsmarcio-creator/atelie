import { dayKeyOf, type CustomPlan, type StudyMethod } from '@atelie/core';
import { z } from 'zod';
import type { Db } from '../client';
import { deleteSetting, getSetting, setSetting } from './settings';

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

// Só o modo (ou nada) não é escolha: é o recomendado daquele modo (D-128, D-139).
export const isChoice = (plan: CustomPlan): boolean =>
  plan.minutes !== undefined || plan.subjects !== undefined || plan.methods !== undefined;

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
  if (!stored.success || stored.data.dia !== dayKeyOf(timezone)(now)) return null;
  const plan = canonicalPlan(stored.data.plano);
  return isChoice(plan) ? plan : null;
}

/**
 * Grava a escolha de hoje (troca a anterior) e devolve a que vale depois, ou `null`. Só o modo,
 * ou nada, não é escolha e nunca apaga a de hoje (D-139): com escolha gravada, `{ mode }` troca
 * só o modo dela e `{}` não muda nada; sem escolha, nada é gravado e vale a sessão do modo.
 * A escolha só sai com `clearChosenPlan`.
 */
export async function writeChosenPlan(
  db: Db,
  now: string,
  timezone: string,
  plan: ChosenPlanInput,
): Promise<CustomPlan | null> {
  const save = (chosen: CustomPlan) =>
    setSetting(db, CHOSEN_PLAN_KEY, { dia: dayKeyOf(timezone)(now), plano: chosen });
  const canonical = canonicalPlan(customPlanSchema.parse(plan));
  if (isChoice(canonical)) {
    await save(canonical);
    return canonical;
  }
  const current = await readChosenPlan(db, now, timezone);
  // `{}`, ou o mesmo modo (mesmo o implícito, `completa`), não regrava: o `planId` fica.
  if (
    current === null ||
    canonical.mode === undefined ||
    canonical.mode === (current.mode ?? 'completa')
  ) {
    return current;
  }
  const chosen = canonicalPlan({ ...current, mode: canonical.mode });
  await save(chosen);
  return chosen;
}

/** Apaga a escolha (D-139): vale o recomendado. Sem escolha, não faz nada. */
export async function clearChosenPlan(db: Db): Promise<void> {
  await deleteSetting(db, CHOSEN_PLAN_KEY);
}

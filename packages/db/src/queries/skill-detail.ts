import { proofProgress } from '@atelie/core';
import { asc, eq, inArray } from 'drizzle-orm';
import type { Db } from '../client';
import { skillHistoryAt } from '../derive-memory';
import { materials, materialSkills, proofs, skills } from '../schema';
import { selectGrades, selectLogs } from './history';
import { getTimezone } from './settings';

// O Ofício aberto no Praticar e na Ficha: o texto de estudo e os materiais ligados
// (ATL-232, D-052, D-056) e o progresso de cada dimensão (D-146). Só lê.

// O que a tela mostra de um material; o texto (`body`) fica de fora, porque é grande.
const materialFields = {
  id: materials.id,
  kind: materials.kind,
  title: materials.title,
  author: materials.author,
  path: materials.path,
  url: materials.url,
  pages: materials.pages,
};

type MaterialRow = Pick<typeof materials.$inferSelect, keyof typeof materialFields>;

/**
 * O Ofício com o estudo, os materiais e o progresso em `now`, ou `undefined` se ele não
 * existe. A recomendação guarda o `material_id` dentro do JSON, sem FK: material apagado sai
 * como `material: null`.
 */
export async function getSkillDetail(db: Db, skillId: string, now: string) {
  const [skill] = await db
    .select({
      id: skills.id,
      subjectId: skills.subjectId,
      name: skills.name,
      label: skills.label,
      description: skills.description,
      estimatedMinutes: skills.estimatedMinutes,
      explanation: skills.studyExplanation,
      recommendations: skills.studyRecommendationsJson,
      guidance: skills.studyGuidance,
      faq: skills.studyFaqJson,
      notApplicable: skills.notApplicableJson,
    })
    .from(skills)
    .where(eq(skills.id, skillId));
  if (skill === undefined) return undefined;

  const recommended = (skill.recommendations ?? []).map(({ material_id }) => material_id);
  const [linked, cited, logs, grades, proven] = await db.batch([
    db
      .select({
        ...materialFields,
        pageFrom: materialSkills.pageFrom,
        pageTo: materialSkills.pageTo,
      })
      .from(materialSkills)
      .innerJoin(materials, eq(materials.id, materialSkills.materialId))
      .where(eq(materialSkills.skillId, skillId))
      .orderBy(asc(materials.title), asc(materials.id)),
    db.select(materialFields).from(materials).where(inArray(materials.id, recommended)),
    selectLogs(db, skillId),
    selectGrades(db, skillId),
    db.select({ kind: proofs.kind }).from(proofs).where(eq(proofs.skillId, skillId)),
  ]);
  const progress = proofProgress(
    { notApplicable: skill.notApplicable, proofs: proven },
    skillHistoryAt(logs, grades, now),
    now,
    await getTimezone(db),
  );
  const byId = new Map<string, MaterialRow>(cited.map((row) => [row.id, row]));

  return {
    id: skill.id,
    subjectId: skill.subjectId,
    name: skill.name,
    label: skill.label,
    description: skill.description,
    estimatedMinutes: skill.estimatedMinutes,
    study: {
      explanation: skill.explanation,
      recommendations: (skill.recommendations ?? []).map((entry) => ({
        materialId: entry.material_id,
        material: byId.get(entry.material_id) ?? null,
        pageFrom: entry.page_from ?? null,
        pageTo: entry.page_to ?? null,
        note: entry.note ?? null,
      })),
      guidance: skill.guidance,
      faq: (skill.faq ?? []).map(({ question, answer }) => ({ question, answer })),
    },
    materials: linked,
    progress,
  };
}

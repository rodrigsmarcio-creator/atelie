import { mastery, needsReview, skillStatus } from '@atelie/core';
import { asc } from 'drizzle-orm';
import type { Db } from '../client';
import { skills, subjects } from '../schema';
import { getTimezone } from './settings';
import { getStateSnapshot } from './snapshot';

/**
 * Matérias e Ofícios com o domínio calculado pelo Gregor. Com `subjectId`, só os daquela
 * matéria; `undefined` se ela não existe. Sem paginação: a Árvore desenha todos, e o
 * Gregor precisa de todos para dizer quem está bloqueado.
 */
export async function listSkills(db: Db, now: string, subjectId?: string) {
  const state = await getStateSnapshot(db, now, await getTimezone(db));
  const [subjectRows, skillRows] = await db.batch([
    db
      .select({
        id: subjects.id,
        name: subjects.name,
        shortName: subjects.shortName,
        color: subjects.color,
        icon: subjects.icon,
        weight: subjects.weight,
        archivedAt: subjects.archivedAt,
      })
      .from(subjects)
      .orderBy(asc(subjects.id)),
    db
      .select({
        id: skills.id,
        label: skills.label,
        description: skills.description,
        icon: skills.icon,
        lane: skills.lane,
      })
      .from(skills),
  ]);
  if (subjectId !== undefined && !subjectRows.some(({ id }) => id === subjectId)) return undefined;

  const wanted = (id: string) => subjectId === undefined || id === subjectId;
  const looks = new Map(skillRows.map((row) => [row.id, row]));
  return {
    subjects: subjectRows
      .filter(({ id }) => wanted(id))
      .map(({ archivedAt, ...subject }) => ({ ...subject, archived: archivedAt !== null })),
    skills: state.skills
      .filter((skill) => wanted(skill.subjectId))
      .map((skill) => {
        const { dimensions, applicable, confidence, missing, reason } = mastery(skill, now);
        const status = skillStatus(skill, state.skills);
        const look = looks.get(skill.id);
        return {
          id: skill.id,
          subjectId: skill.subjectId,
          name: skill.name,
          label: look?.label ?? null,
          description: look?.description ?? null,
          icon: look?.icon ?? '',
          depth: skill.depth,
          lane: look?.lane ?? 0,
          estimatedMinutes: skill.estimatedMinutes,
          prereqIds: skill.prereqIds,
          notApplicable: skill.notApplicable,
          hasStudy: skill.hasStudy,
          proofs: skill.proofs.map(({ kind, at }) => ({ kind, at })),
          mastery: { dimensions, applicable, missing, reason },
          confidence,
          status: status.status,
          statusReason: status.reason,
          needsReview: needsReview(skill, state.memory, now, state.timezone),
        };
      }),
  };
}

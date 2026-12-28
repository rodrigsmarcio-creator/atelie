// Estado do Ateliê: schema Drizzle, migrations, consultas e importação.
// Regras em docs/04-dados.md.
export { createDb, isConnectionError, type Db } from './client';
export * from './schema';
export * from './import';
export { ULID_PATTERN } from './import/schema';
export { isStorableText } from './guard';
export { getFreePractice } from './queries/free-practice';
export * from './queries/items';
export {
  getJaneRequests,
  type ContentRequest,
  type ExplanationsRequest,
  type JaneRequest,
  type JaneRequests,
} from './queries/jane-requests';
export * from './queries/materials';
export * from './queries/openings';
export { customPlanSchema, type ChosenPlanInput } from './queries/chosen-plan';
export * from './queries/plans';
export * from './queries/progress';
export * from './queries/record-review';
export { getProblemRound } from './queries/round';
export * from './queries/settings';
export * from './queries/skill-detail';
export * from './queries/skills';
export * from './queries/snapshot';

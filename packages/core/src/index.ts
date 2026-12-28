// Gregor: motor determinístico do Ateliê. Puro: sem I/O, sem Date.now(),
// sem Math.random(). Regras em docs/03-gregor.md.
export { countedAt, dayKeyOf } from './calendar';
export { isUnlocked, unlocksCount } from './graph/unlock';
export { findCycles } from './graph/validate';
export { DIMENSION_NAMES, mastery } from './mastery/mastery';
export {
  evaluateProofs,
  proofProgress,
  type DimensionProgress,
  type ProofPart,
  type ProofPartKey,
} from './mastery/proof';
export { skillStatus } from './mastery/status';
export { masterySummary, type MasteryGroup, type MasterySummary } from './mastery/summary';
export { MEMORY_ALGO_VERSION, retrievability, schedule } from './memory/fsrs-adapter';
export { gradeOf, needsReview } from './memory/review';
export * from './params';
export { contentNeeds } from './planner/content-needs';
export {
  freePractice,
  isFreePracticeItem,
  type FreePractice,
  type FreePracticeItem,
} from './planner/free-practice';
export { newCardsTriedToday } from './planner/new-cards';
export { plural } from './planner/order';
export { dueItems, type DueItem } from './planner/queue';
export { problemRound, type ProblemRound } from './planner/round';
export { planSession, recommendPlan, skillExercises, type SkillExercises } from './planner/session';
export { studyList, type StudyList } from './planner/study-list';
export { streak } from './streak/streak';
export type * from './types';
export { isRepeatedHit, level, totalXp, xpOf } from './xp/xp';

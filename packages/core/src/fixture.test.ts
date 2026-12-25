import { expect, test } from 'vitest';
import fixture from '../test/fixtures/seed.json';
import type {
  Attempt,
  ItemKind,
  MemoryCard,
  MemoryItem,
  Proof,
  ProofKind,
  SkillState,
  StateSnapshot,
  SubjectState,
  TrapItem,
} from './types';

// O fixture vem do db (`pnpm db:export-fixture`). O JSON não carrega os tipos do
// core, então a forma é conferida em execução, campo a campo. As tabelas abaixo
// usam `keyof`: campo novo em types.ts não compila até entrar aqui.

type Check = (value: unknown) => boolean;
type Shape<T> = Record<keyof T, Check>;

const text: Check = (v) => typeof v === 'string' && v !== '';
const bool: Check = (v) => typeof v === 'boolean';
const count: Check = (v) => Number.isInteger(v) && (v as number) >= 0;
const positive: Check = (v) => typeof v === 'number' && v > 0;
const iso: Check = (v) => typeof v === 'string' && new Date(v).toISOString() === v;
const oneOf =
  (...values: unknown[]): Check =>
  (v) =>
    values.includes(v);
const listOf =
  (check: Check): Check =>
  (v) =>
    Array.isArray(v) && v.every(check);
const nullOr =
  (check: Check): Check =>
  (v) =>
    v === null || check(v);
// Campo opcional do tipo: pode faltar na linha.
const optional =
  (check: Check): Check =>
  (v) =>
    v === undefined || check(v);
// Exatamente os campos do tipo: nem a mais, nem a menos (salvo os opcionais), e cada um com
// valor válido. Campo que falta chega como `undefined`, que só `optional` aceita.
const shaped =
  <T>(shape: Shape<T>): Check =>
  (v) => {
    if (typeof v !== 'object' || v === null) return false;
    const row = v as Record<string, unknown>;
    return (
      Object.keys(row).every((key) => key in shape) &&
      Object.entries<Check>(shape).every(([key, check]) => check(row[key]))
    );
  };

const proofKind = oneOf(
  ...(['conceitual', 'fluencia', 'problemas', 'autonomia', 'explicacao'] satisfies ProofKind[]),
);
const itemKind = oneOf(...(['multipla_escolha', 'cartao', 'aberta'] satisfies ItemKind[]));

const proof = shaped<Proof>({ kind: proofKind, at: iso, itemId: text });
const skill = shaped<SkillState>({
  id: text,
  subjectId: text,
  name: text,
  depth: positive,
  prereqIds: listOf(text),
  notApplicable: listOf(oneOf('fluencia', 'problemas', 'explicacao')),
  proofs: listOf(proof),
  errors: listOf(iso),
  estimatedMinutes: positive,
  hasStudy: bool,
});
const card = shaped<MemoryCard>({
  dueAt: iso,
  stability: positive,
  difficulty: positive,
  scheduledDays: count,
  learningSteps: count,
  reps: count,
  lapses: count,
  state: oneOf(0, 1, 2, 3),
  lastReviewAt: iso,
});
const memoryItem = shaped<MemoryItem>({
  itemId: text,
  skillId: text,
  kind: itemKind,
  dimension: nullOr(oneOf('conceitual', 'fluencia', 'problemas', 'explicacao')),
  category: nullOr(oneOf('rotineira', 'nao_rotineira', 'transferencia')),
  card: nullOr(card),
});
const trap = shaped<TrapItem>({
  itemId: text,
  skillId: text,
  trapOf: text,
  archived: bool,
  card: nullOr(card),
});
const subject = shaped<SubjectState>({ id: text, weight: count, archived: bool });
const attempt = shaped<Attempt>({
  skillId: text,
  itemId: text,
  at: iso,
  correct: nullOr(bool),
  viewedSolution: bool,
  kind: oneOf('exercicio', 'cartao'),
  grade: nullOr(oneOf(1, 2, 3, 4)),
  cardTry: nullOr(oneOf(1, 2, 3)),
  writtenChars: count,
  roundId: nullOr(text),
  proofsEarned: listOf(proofKind),
  awaitingGrade: bool,
  openedAt: optional(nullOr(iso)),
});
const snapshotShape: Shape<StateSnapshot> = {
  now: iso,
  timezone: oneOf('America/Sao_Paulo'),
  skills: listOf(skill),
  memory: listOf(memoryItem),
  traps: listOf(trap),
  subjects: listOf(subject),
  attempts: listOf(attempt),
};

test.each(Object.entries(snapshotShape))(
  'o campo %s tem a forma do StateSnapshot',
  (key, check) => {
    expect(check((fixture as Record<string, unknown>)[key])).toBe(true);
  },
);

test('não há campo fora do StateSnapshot', () => {
  expect(Object.keys(fixture).sort()).toEqual(Object.keys(snapshotShape).sort());
});

test('o conferidor recusa campo a mais, campo a menos e valor inválido', () => {
  const valid = { id: 'a', weight: 60, archived: false };
  expect(subject(valid)).toBe(true);
  expect(subject({ ...valid, extra: 1 })).toBe(false);
  expect(subject({ id: 'a', weight: 60 })).toBe(false);
  expect(subject({ ...valid, weight: 'muito' })).toBe(false);
});

test('são 2 matérias e 8 Ofícios, e toda referência existe', () => {
  const subjectIds = fixture.subjects.map((s) => s.id);
  const skillIds = fixture.skills.map((s) => s.id);
  expect(subjectIds).toHaveLength(2);
  expect(skillIds).toHaveLength(8);
  for (const s of fixture.skills) {
    expect(subjectIds).toContain(s.subjectId);
    for (const id of s.prereqIds) expect(skillIds).toContain(id);
  }
  const itemIds = new Set(fixture.memory.map((m) => m.itemId));
  for (const m of fixture.memory) expect(skillIds).toContain(m.skillId);
  for (const a of fixture.attempts) {
    expect(skillIds).toContain(a.skillId);
    expect(itemIds).toContain(a.itemId);
  }
});

test('um Ofício tem as 5 provas, e cada prova aparece na tentativa que a conquistou', () => {
  expect(Math.max(...fixture.skills.map((s) => s.proofs.length))).toBe(5);
  const proofs = fixture.skills.flatMap((s) => s.proofs.map((p) => `${s.id} ${p.kind}`));
  const earned = fixture.attempts.flatMap((a) => a.proofsEarned.map((k) => `${a.skillId} ${k}`));
  expect(earned.sort()).toEqual(proofs.sort());
});

test('nada aconteceu depois de `now`, e as tentativas estão em ordem', () => {
  const dates = [
    ...fixture.attempts.map((a) => a.at),
    ...fixture.skills.flatMap((s) => [...s.errors, ...s.proofs.map((p) => p.at)]),
    ...fixture.memory.flatMap((m) => (m.card === null ? [] : [m.card.lastReviewAt])),
  ];
  for (const at of dates) expect(at <= fixture.now, at).toBe(true);
  const attemptDates = fixture.attempts.map((a) => a.at);
  expect(attemptDates).toEqual([...attemptDates].sort());
});

import { describe, expect, test } from 'vitest';
import { makeAttempt, makeSkill, makeState, NOW } from '../testing/builders';
import type { Attempt, SessionMode, SkillState, StateSnapshot } from '../types';
import { planSession } from './session';

// A fase Aprender no bloco 2 (docs/03-gregor.md, seção 5; D-052, D-094).

const NO_TEXT = 'sem fase Aprender: o Ofício não tem texto de estudo';
const other = makeAttempt('x', NOW, { skillId: 'outro' }); // já não é usuário novo

const newSkill = (overrides: Partial<Omit<SkillState, 'proofs'>> = {}) =>
  makeSkill({ hasStudy: true, estimatedMinutes: 25, ...overrides });
const studyBlock = (state: StateSnapshot, mode: SessionMode = 'completa') =>
  planSession(state, mode).blocks[1];
const first = (skill: SkillState, attempts: Attempt[] = [other]) =>
  studyBlock(makeState({ skills: [skill], attempts }))?.items[0];

describe('quando aparece', () => {
  test('Ofício sem tentativa e com texto: a leitura sai de dentro dos minutos dele', () => {
    const item = first(newSkill());
    expect(item).toMatchObject({ minutes: 25, learnMinutes: 10 });
    expect(item?.reason).toContain('Ofício novo, sem nenhuma tentativa');
    expect(item?.reason).toContain('fase Aprender: 10 min de leitura antes da prova');
  });

  test('sem texto de estudo: sem a fase, com o motivo', () => {
    const item = first(newSkill({ hasStudy: false }));
    expect(item).toMatchObject({ minutes: 25, learnMinutes: 0 });
    expect(item?.reason).toContain(NO_TEXT);
  });

  test.each<[string, Partial<Attempt>]>([
    ['certa', {}],
    ['errada', { correct: false }],
    ['com solução vista', { viewedSolution: true }],
    ['de cartão', { kind: 'cartao', grade: 3 }],
  ])('uma tentativa %s já tira a fase, sem frase sobre ela', (_name, overrides) => {
    const item = first(newSkill(), [makeAttempt('a', NOW, overrides)]);
    expect(item).toMatchObject({ minutes: 25, learnMinutes: 0 });
    expect(item?.reason.join()).not.toContain('Aprender');
  });

  test('Ofício em andamento, com prova e a tentativa dela: sem a fase', () => {
    const skill = makeSkill({ hasStudy: true, proofs: ['autonomia'] });
    const item = first(skill, [makeAttempt('item', NOW, { proofsEarned: ['autonomia'] })]);
    expect(item?.learnMinutes).toBe(0);
    expect(item?.reason).toContain('Ofício em andamento');
    expect(item?.reason.join()).not.toContain('Aprender');
  });
});

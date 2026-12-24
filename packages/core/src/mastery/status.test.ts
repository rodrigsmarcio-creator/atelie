import { describe, expect, test } from 'vitest';
import fixture from '../../test/fixtures/seed.json';
import { ALL_PROOFS, makeSkill } from '../testing/builders';
import { expectDeterministic } from '../testing/expect-deterministic';
import type { ProofKind, SkillState, SkillStatus } from '../types';
import { skillStatus } from './status';

describe('estado pelas provas', () => {
  test.each<[string, ProofKind[], SkillStatus]>([
    ['nenhuma', [], 'disponivel'],
    ['só a Autonomia', ['autonomia'], 'em_pratica'],
    ['só a conceitual', ['conceitual'], 'em_pratica'],
    ['quatro sem a conceitual', ['fluencia', 'problemas', 'autonomia', 'explicacao'], 'em_pratica'],
    ['duas com a conceitual', ['conceitual', 'autonomia'], 'liberado'],
    ['quatro com a conceitual', ALL_PROOFS.slice(0, 4), 'liberado'],
    ['as cinco', ALL_PROOFS, 'dominado'],
  ])('%s', (_name, proofs, expected) => {
    const skill = makeSkill({ proofs });
    expect(skillStatus(skill, [skill]).status).toBe(expected);
  });

  test('Dominado pede só as dimensões que se aplicam', () => {
    const skill = makeSkill({
      proofs: ['conceitual', 'autonomia'],
      notApplicable: ['fluencia', 'problemas', 'explicacao'],
    });
    expect(skillStatus(skill, [skill]).status).toBe('dominado');
  });

  test('pré-requisito não cumprido bloqueia mesmo quem já tem as cinco provas', () => {
    const a = makeSkill({ id: 'A' });
    const b = makeSkill({ id: 'B', prereqIds: ['A'], proofs: ALL_PROOFS });
    expect(skillStatus(b, [a, b]).status).toBe('bloqueado');
  });
});

describe('motivo', () => {
  const ready = makeSkill({ id: 'A', proofs: ['conceitual', 'autonomia'] });

  test('Bloqueado diz só os pré-requisitos que faltam', () => {
    const b = makeSkill({ id: 'B' });
    const c = makeSkill({ id: 'C' });
    const d = makeSkill({ id: 'D', prereqIds: ['A', 'B', 'C'] });
    expect(skillStatus(d, [ready, b, c, d]).reason).toEqual([
      'falta liberar o pré-requisito: Ofício B, Ofício C',
    ]);
  });

  test('Disponível separa a raiz de quem teve o pré-requisito cumprido', () => {
    const root = makeSkill({ id: 'R' });
    const b = makeSkill({ id: 'B', prereqIds: ['A'] });
    expect(skillStatus(root, [root]).reason[0]).toBe('sem pré-requisitos');
    expect(skillStatus(b, [ready, b]).reason[0]).toBe('pré-requisitos cumpridos');
  });

  test('com só 2 dimensões que se aplicam, o próximo passo é dominar', () => {
    const skill = makeSkill({
      proofs: ['conceitual'],
      notApplicable: ['fluencia', 'problemas', 'explicacao'],
    });
    expect(skillStatus(skill, []).reason).toEqual([
      '1 de 2 dimensões provadas',
      'para dominar, falta chegar a 2 dimensões',
    ]);
  });

  test('com 3 dimensões que se aplicam, liberar ainda pede só 2', () => {
    const skill = makeSkill({ proofs: ['conceitual'], notApplicable: ['fluencia', 'problemas'] });
    expect(skillStatus(skill, []).reason[1]).toBe('para liberar, falta chegar a 2 dimensões');
  });

  test('Em prática diz o que falta para liberar', () => {
    const withConcept = makeSkill({ proofs: ['conceitual'] });
    const without = makeSkill({ proofs: ['autonomia'] });
    expect(skillStatus(withConcept, []).reason).toEqual([
      '1 de 5 dimensões provadas',
      'para liberar, falta chegar a 2 dimensões',
    ]);
    expect(skillStatus(without, []).reason[1]).toBe('para liberar, falta a Compreensão conceitual');
  });
});

test('os 8 Ofícios do seed', () => {
  const skills = fixture.skills as SkillState[];
  const status = Object.fromEntries(
    skills.map((skill) => [skill.id.slice(4, 9), skillStatus(skill, skills).status]),
  );
  expect(status).toEqual({
    CAL01: 'dominado',
    CAL02: 'liberado',
    CAL03: 'liberado',
    CAL04: 'em_pratica',
    CAL05: 'bloqueado',
    RED01: 'em_pratica',
    RED02: 'disponivel',
    RED03: 'bloqueado',
  });
});

test('mesma entrada, mesma saída', () => {
  const skills = fixture.skills as SkillState[];
  expectDeterministic((all) => all.map((skill) => skillStatus(skill, all)), skills);
});

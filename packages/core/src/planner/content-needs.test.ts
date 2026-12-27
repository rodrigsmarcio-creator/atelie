import { describe, expect, test } from 'vitest';
import fixture from '../../test/fixtures/seed.json';
import { makeAttempt, makeItem, makeSkill, makeState } from '../testing/builders';
import { expectDeterministic } from '../testing/expect-deterministic';
import type { MemoryItem, StateSnapshot } from '../types';
import { contentNeeds } from './content-needs';
import { planSession } from './session';
import { checkWaiting } from './waiting';

// O que pedir à Jane (docs/03-gregor.md, seção 5; D-136).

const YESTERDAY = '2026-12-14T15:00:00.000Z';

const fluencyItems = (skillId: string, count: number): MemoryItem[] =>
  Array.from({ length: count }, (_, i) =>
    makeItem(`${skillId}-f${i + 1}`, { skillId, dimension: 'fluencia' }),
  );
const item = (id: string, skillId: string, dimension: MemoryItem['dimension']) =>
  makeItem(id, { skillId, dimension });
// Um Ofício com tudo para praticar, fora a Fluência: Compreensão conceitual, problemas da
// rodada, Explicação e exercícios para a Autonomia.
const stocked = (skillId: string): MemoryItem[] => [
  item(`${skillId}-c1`, skillId, 'conceitual'),
  item(`${skillId}-e1`, skillId, 'explicacao'),
  ...(['rotineira', 'rotineira', 'nao_rotineira', 'nao_rotineira', 'transferencia'] as const).map(
    (category, i) =>
      makeItem(`${skillId}-p${i + 1}`, { skillId, dimension: 'problemas', category }),
  ),
];

const studied = (state: StateSnapshot) =>
  planSession(state, 'completa').blocks[1]?.items.map((entry) => entry.skillId);

describe('o aviso sai antes de o Ofício aguardar', () => {
  test('no bloco 2 com a Fluência parada: avisa com quantos faltam, sem aguardar', () => {
    const skill = makeSkill({ id: 'W' });
    const state = makeState({
      skills: [skill],
      memory: [...stocked('W'), ...fluencyItems('W', 2)],
    });
    expect(contentNeeds(state)).toEqual([
      {
        skillId: 'W',
        waiting: false,
        needs: [
          {
            dimension: 'fluencia',
            cause: 'sem_exercicios',
            lacking: 4,
            reason: 'faltam 4 exercícios diferentes de Fluência procedimental',
          },
        ],
      },
    ]);
    expect(studied(state)).toEqual(['W']);
  });

  test('falta 1: no singular', () => {
    const state = makeState({
      skills: [makeSkill({ id: 'W' })],
      memory: [...stocked('W'), ...fluencyItems('W', 5)],
    });
    expect(contentNeeds(state)[0]?.needs[0]?.reason).toBe(
      'falta 1 exercício diferente de Fluência procedimental',
    );
  });

  test('sem problemas para a rodada: o que falta, por categoria', () => {
    const skill = makeSkill({ id: 'W', notApplicable: ['fluencia', 'explicacao'] });
    const state = makeState({
      skills: [skill],
      memory: [
        item('W-c1', 'W', 'conceitual'),
        makeItem('W-p1', { skillId: 'W', dimension: 'problemas', category: 'rotineira' }),
      ],
    });
    expect(contentNeeds(state)[0]?.needs).toEqual([
      {
        dimension: 'problemas',
        cause: 'sem_problemas',
        lacking: null,
        reason: 'faltam problemas inéditos: 1 rotineiro, 2 não rotineiros, 1 de transferência',
      },
    ]);
  });
});

describe('dimensão sem nenhum item (sem_itens)', () => {
  test('Ofício vazio: uma necessidade por dimensão que falta, na ordem das dimensões', () => {
    const state = makeState({ skills: [makeSkill({ id: 'W' })] });
    const [need] = contentNeeds(state);
    expect(need?.waiting).toBe(false);
    expect(need?.needs.map(({ dimension, cause }) => [dimension, cause])).toEqual([
      ['conceitual', 'sem_itens'],
      ['fluencia', 'sem_exercicios'],
      ['problemas', 'sem_problemas'],
      ['autonomia', 'sem_itens'],
      ['explicacao', 'sem_itens'],
    ]);
    expect(need?.needs.filter(({ cause }) => cause === 'sem_itens')).toEqual([
      {
        dimension: 'conceitual',
        cause: 'sem_itens',
        lacking: null,
        reason: 'sem exercícios de Compreensão conceitual',
      },
      {
        dimension: 'autonomia',
        cause: 'sem_itens',
        lacking: null,
        reason: 'sem exercícios para a Autonomia (fora da Explicação)',
      },
      {
        dimension: 'explicacao',
        cause: 'sem_itens',
        lacking: null,
        reason: 'sem exercícios de Explicação',
      },
    ]);
  });

  test('só falta a Compreensão conceitual, sem item: avisa, mas não aguarda (D-119)', () => {
    const skill = makeSkill({
      id: 'W',
      proofs: ['fluencia', 'problemas', 'autonomia', 'explicacao'],
    });
    const state = makeState({ skills: [skill] });
    expect(checkWaiting(skill, state).waiting).toBeNull();
    expect(planSession(state, 'completa').waiting).toEqual([]);
    expect(studied(state)).toEqual(['W']);
    expect(contentNeeds(state)).toEqual([
      {
        skillId: 'W',
        waiting: false,
        needs: [
          {
            dimension: 'conceitual',
            cause: 'sem_itens',
            lacking: null,
            reason: 'sem exercícios de Compreensão conceitual',
          },
        ],
      },
    ]);
  });

  test('Ofício só com cartões: falta exercício para a Autonomia', () => {
    const skill = makeSkill({
      id: 'W',
      proofs: ['conceitual'],
      notApplicable: ['fluencia', 'problemas', 'explicacao'],
    });
    const state = makeState({
      skills: [skill],
      memory: [makeItem('W-k1', { skillId: 'W', kind: 'cartao' })],
    });
    expect(contentNeeds(state)[0]?.needs.map(({ dimension, cause }) => [dimension, cause])).toEqual(
      [['autonomia', 'sem_itens']],
    );
  });

  test('a Explicação não serve à Autonomia; o exercício geral serve', () => {
    const skill = makeSkill({ id: 'W', proofs: ['conceitual', 'explicacao'] });
    const base = { skills: [skill], memory: [item('W-e1', 'W', 'explicacao')] };
    const withoutGeneral = makeState({
      ...base,
      skills: [{ ...skill, notApplicable: ['fluencia', 'problemas'] }],
    });
    expect(contentNeeds(withoutGeneral)[0]?.needs.map(({ dimension }) => dimension)).toEqual([
      'autonomia',
    ]);
    const withGeneral = makeState({
      ...base,
      skills: [{ ...skill, notApplicable: ['fluencia', 'problemas'] }],
      memory: [...base.memory, item('W-g1', 'W', null)],
    });
    expect(contentNeeds(withGeneral)).toEqual([]);
  });

  test('dimensão marcada "não se aplica" não gera aviso', () => {
    const skill = makeSkill({ id: 'W', notApplicable: ['fluencia', 'problemas', 'explicacao'] });
    const state = makeState({ skills: [skill] });
    expect(contentNeeds(state)[0]?.needs.map(({ dimension }) => dimension)).toEqual([
      'conceitual',
      'autonomia',
    ]);
  });

  test('a nota da Jane vence sem_itens: a Explicação esperando não pede item', () => {
    const skill = makeSkill({
      id: 'W',
      proofs: ['conceitual', 'fluencia', 'autonomia'],
      notApplicable: ['problemas'],
    });
    // O item da Explicação foi arquivado depois da resposta: 0 ativos, mas a nota ainda vem.
    const state = makeState({
      skills: [skill],
      attempts: [
        makeAttempt('W-e1', YESTERDAY, { skillId: 'W', correct: null, awaitingGrade: true }),
      ],
    });
    expect(planSession(state, 'completa').waiting.map(({ skillId }) => skillId)).toEqual(['W']);
    expect(contentNeeds(state)).toEqual([]);
  });
});

describe('aguardando e ordem', () => {
  test('aguardando como hoje: marca `waiting`, sem a nota da Jane nas necessidades', () => {
    const skill = makeSkill({ id: 'W', proofs: ['conceitual', 'fluencia', 'autonomia'] });
    const state = makeState({
      skills: [skill],
      memory: [item('W-e1', 'W', 'explicacao')],
      attempts: [
        makeAttempt('W-e1', YESTERDAY, { skillId: 'W', correct: null, awaitingGrade: true }),
      ],
    });
    expect(planSession(state, 'completa').waiting[0]?.causes).toEqual([
      'sem_problemas',
      'nota_da_jane',
    ]);
    expect(contentNeeds(state)).toEqual([
      {
        skillId: 'W',
        waiting: true,
        needs: [
          {
            dimension: 'problemas',
            cause: 'sem_problemas',
            lacking: null,
            reason: 'faltam problemas inéditos: 2 rotineiros, 2 não rotineiros, 1 de transferência',
          },
        ],
      },
    ]);
  });

  test('os aguardando na ordem de `waiting`, depois os outros na ordem do bloco 2', () => {
    const onlyFluency = (id: string) =>
      makeSkill({
        id,
        proofs: ['conceitual', 'autonomia'],
        notApplicable: ['problemas', 'explicacao'],
      });
    // A e B aguardam; C é novo e D já começou (em andamento vem antes no bloco 2).
    const skills = [
      onlyFluency('B'),
      onlyFluency('A'),
      makeSkill({ id: 'C' }),
      makeSkill({ id: 'D', proofs: ['conceitual'] }),
    ];
    const state = makeState({ skills });
    const waiting = planSession(state, 'completa').waiting.map(({ skillId }) => skillId);
    expect(waiting).toEqual(['A', 'B']);
    expect(contentNeeds(state).map(({ skillId, waiting: w }) => [skillId, w])).toEqual([
      ['A', true],
      ['B', true],
      ['D', false],
      ['C', false],
    ]);
  });

  test('sem matéria ativa, bloqueado ou Dominado: fora', () => {
    const done = makeSkill({
      id: 'P',
      proofs: ['conceitual', 'fluencia', 'problemas', 'autonomia', 'explicacao'],
    });
    const locked = makeSkill({ id: 'L', prereqIds: ['X'] });
    const prereq = makeSkill({ id: 'X', subjectId: 'arquivada' });
    const state = makeState({
      skills: [done, locked, prereq],
      subjects: [
        { id: 'materia', weight: 100, archived: false },
        { id: 'arquivada', weight: 0, archived: true },
      ],
    });
    expect(contentNeeds(state)).toEqual([]);
  });
});

describe('casos de borda e determinismo', () => {
  test('sem tentativa, sem item, Árvore vazia', () => {
    expect(contentNeeds(makeState())).toEqual([]);
    expect(contentNeeds(makeState({ subjects: [] }))).toEqual([]);
  });

  test('mesma entrada, mesma saída', () => {
    expectDeterministic(contentNeeds, fixture as StateSnapshot);
    expectDeterministic(contentNeeds, makeState({ skills: [makeSkill({ id: 'W' })] }));
  });
});

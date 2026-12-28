import type { SkillState, StateSnapshot } from '@atelie/core';
import { expect, test } from 'vitest';
import { janeRequestsOf } from './jane-requests';

// A montagem dos avisos, sem banco (ATL-231): o estado é escrito à mão.

const skill = (id: string, subjectId: string): SkillState => ({
  id,
  subjectId,
  name: `Ofício ${id}`,
  depth: 1,
  prereqIds: [],
  notApplicable: [],
  errors: [],
  estimatedMinutes: 20,
  hasStudy: false,
  proofs: [],
});

// Ofícios sem nenhum item: a todos falta conteúdo de cada dimensão (D-136).
const state = (skills: SkillState[]): StateSnapshot => ({
  now: '2026-12-15T15:00:00.000Z',
  timezone: 'America/Sao_Paulo',
  skills,
  memory: [],
  traps: [],
  subjects: [
    { id: 'calc', weight: 60, archived: false },
    { id: 'redes', weight: 40, archived: false },
  ],
  attempts: [],
});
const names = new Map([
  ['calc', 'Cálculo'],
  ['redes', 'Redes'],
]);

test('sem nada a pedir, nenhum aviso e nenhum texto', () => {
  expect(janeRequestsOf(state([]), 0, names)).toEqual({ requests: [], prompt: null });
});

test('as Explicações vêm primeiro, contadas pelo número recebido', () => {
  const { requests, prompt } = janeRequestsOf(state([skill('A', 'calc')]), 2, names);
  expect(requests.map((request) => request.kind)).toEqual(['explicacoes', 'conteudo']);
  expect(requests[0]).toMatchObject({ count: 2, text: '2 Explicações esperando avaliação' });
  expect(requests[1]).toMatchObject({ skillId: 'A', subjectName: 'Cálculo' });
  expect(prompt).toMatch(/^Jane, no Ateliê:\n- avalie as 2 Explicações esperando nota;\n/);
});

test('o pedido usa os nomes das dimensões do Gregor', () => {
  const [request] = janeRequestsOf(state([skill('A', 'calc')]), 0, names).requests;
  expect(request?.prompt).toContain('exercícios de Compreensão conceitual');
  expect(request?.prompt).toContain('exercícios gerais (para a Autonomia)');
});

test('Ofício de matéria sem nome conhecido fica de fora', () => {
  const { requests } = janeRequestsOf(
    state([skill('A', 'calc'), skill('B', 'redes')]),
    0,
    new Map([['calc', 'Cálculo']]),
  );
  expect(requests.map((request) => request.kind === 'conteudo' && request.skillId)).toEqual(['A']);
});

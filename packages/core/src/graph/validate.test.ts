import { expect, test } from 'vitest';
import { findCycles } from './validate';

// Os membros de cada grupo em ordem: a função não promete a ordem deles.
const cyclesOf = (edges: Record<string, string[]>) =>
  findCycles(new Map(Object.entries(edges)))
    .map((group) => [...group].sort().join(''))
    .sort();

test.each<[string, Record<string, string[]>, string[]]>([
  ['grafo vazio', {}, []],
  ['losango sem ciclo', { A: [], B: ['A'], C: ['A'], D: ['B', 'C'] }, []],
  ['Ofício que aponta para si', { A: ['A'] }, ['A']],
  ['ciclo direto', { A: ['B'], B: ['A'] }, ['AB']],
  ['ciclo indireto, com um Ofício fora dele', { A: ['C'], B: ['A'], C: ['B'], D: ['A'] }, ['ABC']],
  ['dois ciclos separados', { A: ['B'], B: ['A'], C: ['D'], D: ['C'] }, ['AB', 'CD']],
  ['dois ciclos com um Ofício em comum', { A: ['B', 'C'], B: ['A'], C: ['A'] }, ['ABC']],
  ['ciclo que aponta para Ofício já visitado', { A: [], B: ['A', 'C'], C: ['B'] }, ['BC']],
  ['pré-requisito fora do grafo', { A: ['Z'] }, []],
])('%s', (_name, edges, expected) => {
  expect(cyclesOf(edges)).toEqual(expected);
});

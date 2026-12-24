import type { ULID } from '../types';

// Ciclos do grafo (componentes fortemente conectados de Tarjan com mais de um
// Ofício, ou um Ofício que aponta para si).
export function findCycles(graph: ReadonlyMap<ULID, readonly ULID[]>): ULID[][] {
  let counter = 0;
  const order = new Map<string, number>();
  const low = new Map<string, number>();
  const onStack = new Set<string>();
  const stack: string[] = [];
  const cycles: string[][] = [];

  const visit = (node: string): void => {
    const own = counter;
    counter += 1;
    order.set(node, own);
    low.set(node, own);
    stack.push(node);
    onStack.add(node);

    for (const next of graph.get(node) ?? []) {
      if (!order.has(next)) {
        visit(next);
        low.set(node, Math.min(low.get(node) ?? own, low.get(next) ?? own));
      } else if (onStack.has(next)) {
        low.set(node, Math.min(low.get(node) ?? own, order.get(next) ?? own));
      }
    }

    if (low.get(node) !== own) return;
    const component: string[] = [];
    for (let member = stack.pop(); member !== undefined; member = stack.pop()) {
      onStack.delete(member);
      component.push(member);
      if (member === node) break;
    }
    const selfLoop = (graph.get(node) ?? []).includes(node);
    if (component.length > 1 || selfLoop) cycles.push(component);
  };

  for (const node of graph.keys()) {
    if (!order.has(node)) visit(node);
  }
  return cycles;
}

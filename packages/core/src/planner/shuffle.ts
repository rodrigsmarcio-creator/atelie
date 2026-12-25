import type { Rng } from '../types';

/** Cópia embaralhada (Fisher-Yates). Sem `rng`, a ordem recebida. */
export function shuffled<T>(values: readonly T[], rng: Rng | undefined): T[] {
  const result = [...values];
  if (rng === undefined) return result;
  for (let i = result.length - 1; i > 0; i--) {
    const [picked] = result.splice(Math.floor(rng() * (i + 1)), 1) as [T];
    result.splice(i, 0, picked);
  }
  return result;
}

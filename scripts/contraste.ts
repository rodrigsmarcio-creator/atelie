// Contraste WCAG das três paletas (docs/05-atelie.md). Lê a tabela de tokens do próprio
// doc, para os valores não morarem em dois lugares, e imprime o resultado em Markdown.
// Sai com erro se algum par ficar abaixo de 4,5:1. A conta mora em apps/web/lib/contraste.ts,
// a mesma que o teste do CI usa (apps/web/lib/contraste.test.ts).
// Uso: node scripts/contraste.ts
import { readFileSync } from 'node:fs';
import {
  MIN_TEXT,
  PAIRS,
  PALETTES,
  describeFailure,
  formatRatio,
  measurePairs,
  readDocTokens,
} from '../apps/web/lib/contraste.ts';

const DOC = new URL('../docs/05-atelie.md', import.meta.url);

const measures = measurePairs(readDocTokens(readFileSync(DOC, 'utf8')));

console.log('| Par | E | G | H |');
console.log('|---|---|---|---|');
for (const [fg, bg] of PAIRS) {
  const cells = PALETTES.map((p) => {
    const m = measures.find((x) => x.palette === p && x.fg === fg && x.bg === bg);
    return formatRatio(m?.ratio ?? 0);
  });
  console.log(`| \`${fg}\` sobre \`${bg}\` | ${cells.join(' | ')} |`);
}

const failures = measures.filter((m) => m.ratio < MIN_TEXT).map(describeFailure);
if (failures.length > 0) {
  console.error(`\nAbaixo de ${formatRatio(MIN_TEXT)}:1:\n- ${failures.join('\n- ')}`);
  process.exit(1);
}
console.log(`\nTodos os pares ≥ ${formatRatio(MIN_TEXT)}:1.`);

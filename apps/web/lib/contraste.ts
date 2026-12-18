// Conta de contraste WCAG das três paletas (docs/05-atelie.md). Funções puras: quem lê
// arquivo é o teste (lib/contraste.test.ts) e o script (scripts/contraste.ts). Sem imports,
// porque o script roda direto no Node, que não resolve import sem extensão.

export const PALETTES = ['E', 'G', 'H'] as const;
export type Palette = (typeof PALETTES)[number];
export type Tokens = Record<string, string>;

// Valor de `data-theme` de cada paleta (docs/05-atelie.md, tabela de paletas).
export const THEME_IDS: Record<Palette, string> = { E: 'tokyo', G: 'borgonha', H: 'verde' };

// Mínimo WCAG 2.2 AA para texto normal (1.4.3).
export const MIN_TEXT = 4.5;

// [texto, fundo]. Os sete primeiros são os exigidos pelo doc; os quatro últimos são
// tokens que aparecem como texto em telas (acento em seleção, XP, acerto, erro).
export const PAIRS: ReadonlyArray<readonly [string, string]> = [
  ['text', 'bg'],
  ['text', 'surface'],
  ['text', 'surface-2'],
  ['muted', 'bg'],
  ['muted', 'surface'],
  ['muted', 'surface-2'],
  ['on-accent', 'accent'],
  ['accent', 'surface-2'],
  ['xp', 'surface-2'],
  ['ok', 'surface-2'],
  ['bad', 'surface-2'],
];

export interface Measure {
  palette: Palette;
  fg: string;
  bg: string;
  ratio: number;
}

// Hexadecimal em maiúsculas, como na tabela do doc: o CSS pode escrever em minúsculas.
const HEX = /#[0-9A-Fa-f]{6}/g;

// Tokens em hexadecimal da tabela do doc. `halo`, `glow` e os demais `rgba` não entram.
export function readDocTokens(markdown: string): Record<Palette, Tokens> {
  const result: Record<Palette, Tokens> = { E: {}, G: {}, H: {} };
  for (const line of markdown.split('\n')) {
    // Linha da tabela: | `token` | uso | E | G | H |
    const row = /^\| `([a-z0-9-]+)` \|/.exec(line);
    if (row?.[1]) {
      const hexes = [...line.matchAll(HEX)].map((m) => m[0].toUpperCase());
      if (hexes.length !== PALETTES.length) continue; // halo e glow são rgba, não entram
      PALETTES.forEach((p, i) => (result[p][row[1] as string] = hexes[i] as string));
    }
    // Linha "Iguais nas três: `ok` `#6FD9A0` (...), `bad` `#FF7B6B` (...)."
    if (line.startsWith('Iguais nas três:')) {
      for (const m of line.matchAll(/`([a-z-]+)` `(#[0-9A-Fa-f]{6})`/g)) {
        for (const p of PALETTES) result[p][m[1] as string] = (m[2] as string).toUpperCase();
      }
    }
  }
  return result;
}

// Tokens em hexadecimal do globals.css: o que o app usa de verdade. O bloco :root vale para
// as três paletas (ok, bad); cada bloco [data-theme='...'] vale só para a sua.
export function readCssTokens(css: string): Record<Palette, Tokens> {
  const result: Record<Palette, Tokens> = { E: {}, G: {}, H: {} };
  for (const block of css.matchAll(/(:root|\[data-theme='([a-z]+)'\])\s*\{([^}]*)\}/g)) {
    const targets =
      block[1] === ':root' ? PALETTES : PALETTES.filter((p) => THEME_IDS[p] === block[2]);
    // Uma declaração por vez, com a regex presa ao começo: sem backtracking (SonarCloud S8786).
    for (const declaration of (block[3] ?? '').split(';')) {
      const decl = /^\s*--([a-z0-9-]+):\s*(#[0-9A-Fa-f]{6})\s*$/.exec(declaration);
      if (!decl) continue; // não é cor em hexadecimal (rgba, fonte, raio...)
      for (const p of targets) result[p][decl[1] as string] = (decl[2] as string).toUpperCase();
    }
  }
  return result;
}

// Diferenças entre o doc e o CSS, uma frase por diferença. Vazio = batem.
export function compareTokens(
  doc: Record<Palette, Tokens>,
  css: Record<Palette, Tokens>,
): string[] {
  const diffs: string[] = [];
  for (const p of PALETTES) {
    const label = `Paleta ${p} (${THEME_IDS[p]})`;
    for (const [token, hex] of Object.entries(doc[p])) {
      const found = css[p][token];
      if (found === undefined)
        diffs.push(`${label}: \`${token}\` está no doc (${hex}) e falta no globals.css`);
      else if (found !== hex)
        diffs.push(`${label}: \`${token}\` é ${found} no globals.css e ${hex} no doc`);
    }
    for (const [token, hex] of Object.entries(css[p])) {
      if (doc[p][token] === undefined)
        diffs.push(`${label}: \`${token}\` está no globals.css (${hex}) e falta no doc`);
    }
  }
  return diffs;
}

// Luminância relativa (WCAG 2.2, definição de "relative luminance").
export function luminance(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const c = Number.parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  }) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

export function ratio(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return (hi + 0.05) / (lo + 0.05);
}

// 5,80 (vírgula, como no doc).
export function formatRatio(n: number): string {
  return n.toFixed(2).replace('.', ',');
}

// Mede todos os pares nas três paletas. Token ausente é erro, não "passou".
export function measurePairs(tokens: Record<Palette, Tokens>): Measure[] {
  return PALETTES.flatMap((palette) =>
    PAIRS.map(([fg, bg]) => {
      const a = tokens[palette][fg];
      const b = tokens[palette][bg];
      if (!a || !b) throw new Error(`Token ausente: paleta ${palette}, ${fg} ou ${bg}`);
      return { palette, fg, bg, ratio: ratio(a, b) };
    }),
  );
}

export function describeFailure(m: Measure): string {
  return `Paleta ${m.palette} (${THEME_IDS[m.palette]}): ${m.fg} sobre ${m.bg} = ${formatRatio(m.ratio)}:1 (mínimo ${formatRatio(MIN_TEXT)}:1)`;
}

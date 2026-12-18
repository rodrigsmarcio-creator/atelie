import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import {
  MIN_TEXT,
  PALETTES,
  THEME_IDS,
  compareTokens,
  describeFailure,
  formatRatio,
  measurePairs,
  ratio,
  readCssTokens,
  readDocTokens,
} from './contraste';
import { TEMAS } from './temas';

// Os dois arquivos de verdade: o doc é a fonte da verdade e o CSS é o que o app usa.
const doc = readFileSync(new URL('../../../docs/05-atelie.md', import.meta.url), 'utf8');
const css = readFileSync(new URL('../app/globals.css', import.meta.url), 'utf8');

describe('as três paletas do app (docs/05-atelie.md e app/globals.css)', () => {
  test('o globals.css bate com a tabela de tokens do doc', () => {
    expect(compareTokens(readDocTokens(doc), readCssTokens(css))).toEqual([]);
  });

  test('todo par de texto tem pelo menos 4,5:1 em cada paleta', () => {
    const abaixo = measurePairs(readCssTokens(css))
      .filter((m) => m.ratio < MIN_TEXT)
      .map(describeFailure);
    expect(abaixo).toEqual([]);
  });

  test('a lista de paletas do app é a mesma que o teste confere', () => {
    expect(TEMAS.map((t) => t.id)).toEqual(PALETTES.map((p) => THEME_IDS[p]));
  });
});

describe('conta de contraste', () => {
  test('preto sobre branco dá 21:1 e a ordem dos dois não importa', () => {
    expect(ratio('#000000', '#FFFFFF')).toBeCloseTo(21, 5);
    expect(ratio('#FFFFFF', '#000000')).toBeCloseTo(21, 5);
  });

  test('o ouro da G sobre surface-2 dá 5,80 (o par mais apertado, doc 05)', () => {
    expect(formatRatio(ratio('#C28D39', '#241A17'))).toBe('5,80');
  });
});

describe('leitura do doc e do CSS', () => {
  const docTexto = [
    '| `bg` | fundo da página | `#140E2B` | `#0D0D0D` | `#0D1B15` |',
    '| `halo` | brilho de fundo | `rgba(91,42,134,.6)` | `rgba(113,9,18,.55)` | `rgba(0,112,74,.5)` |',
    'Iguais nas três: `ok` `#6FD9A0` (sucesso), `bad` `#FF7B6B` (risco, erro).',
  ].join('\n');
  const cssTexto = `
    :root { --ok: #6fd9a0; --bad: #ff7b6b; --scrim: rgba(0, 0, 0, 0.65); }
    [data-theme='tokyo'] { --bg: #140e2b; --halo: rgba(91, 42, 134, 0.6); }
    [data-theme='borgonha'] { --bg: #0d0d0d; }
    [data-theme='verde'] { --bg: #0d1b15; }
    @media (prefers-reduced-motion: reduce) { [data-theme] { --halo: transparent; } }
  `;

  test('o doc: hexadecimal em maiúsculas, rgba de fora, "Iguais nas três" em todas', () => {
    expect(readDocTokens(docTexto)).toEqual({
      E: { bg: '#140E2B', ok: '#6FD9A0', bad: '#FF7B6B' },
      G: { bg: '#0D0D0D', ok: '#6FD9A0', bad: '#FF7B6B' },
      H: { bg: '#0D1B15', ok: '#6FD9A0', bad: '#FF7B6B' },
    });
  });

  test('o CSS: :root vale para as três, cada bloco só para a sua, rgba de fora', () => {
    expect(readCssTokens(cssTexto)).toEqual(readDocTokens(docTexto));
  });

  test('doc e CSS iguais, mesmo com maiúsculas diferentes, não divergem', () => {
    expect(compareTokens(readDocTokens(docTexto), readCssTokens(cssTexto))).toEqual([]);
  });

  test('valor diferente, token faltando no CSS e token sobrando no CSS divergem', () => {
    const cssMudado = readCssTokens(cssTexto);
    cssMudado.G.bg = '#0D0D0E';
    delete cssMudado.H.ok;
    cssMudado.E.line = '#2E2559';
    expect(compareTokens(readDocTokens(docTexto), cssMudado)).toEqual([
      'Paleta E (tokyo): `line` está no globals.css (#2E2559) e falta no doc',
      'Paleta G (borgonha): `bg` é #0D0D0E no globals.css e #0D0D0D no doc',
      'Paleta H (verde): `ok` está no doc (#6FD9A0) e falta no globals.css',
    ]);
  });
});

describe('falha do contraste', () => {
  test('a mensagem diz a paleta, o par e o valor encontrado', () => {
    const tokens = readCssTokens(css);
    tokens.G.muted = '#3A2C26'; // a cor das bordas: baixo contraste de propósito
    const abaixo = measurePairs(tokens).filter((m) => m.ratio < MIN_TEXT);
    expect(abaixo.map(describeFailure)).toContain(
      'Paleta G (borgonha): muted sobre bg = 1,45:1 (mínimo 4,50:1)',
    );
  });

  test('token ausente é erro, não "passou"', () => {
    const tokens = readCssTokens(css);
    delete tokens.H.accent;
    expect(() => measurePairs(tokens)).toThrow('Token ausente: paleta H');
  });
});

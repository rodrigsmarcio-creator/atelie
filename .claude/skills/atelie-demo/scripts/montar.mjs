// Monta o demo de tela: junta `prototipo/<tema>/tela.js` com o modelo e com o CSS real do app
// (Tailwind 4 e globals.css) e grava `prototipo/<tema>/demo.html`, que abre com dois cliques.
// Uso, na raiz do repositório: node .claude/skills/atelie-demo/scripts/montar.mjs <tema>
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '../../../..');
const WEB = path.join(ROOT, 'apps', 'web');

function sair(mensagem) {
  process.stderr.write(`${mensagem}\n`);
  process.exit(1);
}

const tema = process.argv[2];
if (!tema || !/^[a-z0-9_-]+$/.test(tema)) {
  sair('Uso: node .claude/skills/atelie-demo/scripts/montar.mjs <tema> (minúsculas, sem espaço)');
}
const pasta = path.join(ROOT, 'prototipo', tema);
const origem = path.join(pasta, 'tela.js');
if (!existsSync(origem)) sair(`Falta o arquivo ${origem}`);

// postcss e Tailwind vêm do apps/web: mesma versão do app, sem dependência nova.
const requireDoApp = createRequire(path.join(WEB, 'package.json'));
const postcss = requireDoApp('postcss');
const tailwind = requireDoApp('@tailwindcss/postcss');

// Arquivo de entrada virtual ao lado do globals.css: importa o CSS do app e manda o Tailwind
// ler também as classes escritas no tela.js.
const entrada = path.join(WEB, 'app', 'demo-entrada.css');
const caminhoDaOrigem = path.relative(path.dirname(entrada), origem).replaceAll('\\', '/');
const { css } = await postcss([tailwind({ base: WEB })]).process(
  `@import './globals.css';\n@source '${caminhoDaOrigem}';\n`,
  { from: entrada },
);

// O conteúdo entra dentro de <script>: um "</script" ali fecharia a tag antes da hora.
const paraScript = (texto) => texto.replaceAll('</script', '<\\/script');
const partes = {
  '/*__CSS__*/': paraScript(JSON.stringify(css)),
  '/*__TELA__*/': paraScript(readFileSync(origem, 'utf8')),
};

const modelo = readFileSync(path.join(HERE, '..', 'modelo.html'), 'utf8');
const html = modelo.replace(/\/\*__(?:CSS|TELA)__\*\//g, (marca) => partes[marca]);
const saida = path.join(pasta, 'demo.html');
writeFileSync(saida, html);
process.stdout.write(`Demo pronto: ${saida}\n`);

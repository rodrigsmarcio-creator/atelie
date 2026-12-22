// Gancho PostToolUse do Claude Code (.claude/settings.json): roda o ESLint no arquivo recém-editado
// e devolve só os erros. Lê o JSON do gancho pela entrada padrão. Sai 0 em silêncio para o que não
// é código, está fora de um checkout deste repositório ou é ignorado pelo ESLint. Sai 2 com o texto
// no stderr (é o que o Claude lê) quando há erro ou o lint não consegue rodar.
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, realpathSync } from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';

const SCRIPT_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SCRIPT = path.join('scripts', 'lint-edited-file.mjs');
const LINTED_EXTENSIONS = new Set(['.ts', '.tsx', '.js', '.jsx', '.mjs', '.cjs']);
// O lint com tipos demora para começar (monta o programa do TypeScript).
const ESLINT_TIMEOUT_MS = 60_000;

function readEditedPath() {
  try {
    const filePath = JSON.parse(readFileSync(0, 'utf8'))?.tool_input?.file_path;
    if (typeof filePath !== 'string' || !existsSync(filePath)) return null;
    return realpathSync(path.resolve(filePath));
  } catch {
    return null; // entrada ilegível nunca pode travar o Claude
  }
}

// A pasta com .git mais próxima: assim uma worktree é o seu próprio checkout.
function findCheckout(file) {
  for (let dir = path.dirname(file); dir !== path.dirname(dir); dir = path.dirname(dir)) {
    if (existsSync(path.join(dir, '.git'))) {
      return existsSync(path.join(dir, SCRIPT)) ? dir : null;
    }
  }
  return null;
}

// Chamado pelo Node: no Windows o atalho em node_modules/.bin não roda sem shell.
function eslintOf(checkout) {
  const bin = path.join('node_modules', 'eslint', 'bin', 'eslint.js');
  const own = path.join(checkout, bin);
  return existsSync(own) ? own : path.join(SCRIPT_ROOT, bin);
}

function fail(message) {
  process.stderr.write(`${message.trimEnd()}\n`);
  process.exitCode = 2;
}

function main() {
  const file = readEditedPath();
  if (!file || !LINTED_EXTENSIONS.has(path.extname(file))) return;

  const checkout = findCheckout(file);
  if (!checkout) return;

  const relative = path.relative(checkout, file);
  if (relative.split(path.sep).includes('node_modules')) return;

  const { status, stdout, stderr, error } = spawnSync(
    process.execPath,
    [eslintOf(checkout), '--quiet', '--no-warn-ignored', relative],
    { cwd: checkout, encoding: 'utf8', timeout: ESLINT_TIMEOUT_MS, killSignal: 'SIGKILL' },
  );

  if (error) {
    const reason =
      error.code === 'ETIMEDOUT'
        ? `passou de ${ESLINT_TIMEOUT_MS / 1000} s`
        : `falhou: ${error.message}`;
    fail(`O lint não rodou em ${relative}: ${reason}`);
  } else if (status !== 0) {
    fail(`${stdout}${stderr}` || `O ESLint saiu com ${status ?? 'um sinal'}`);
  }
}

main();

import { builtinModules } from 'node:module';
import js from '@eslint/js';
import nextVitals from 'eslint-config-next/core-web-vitals';
import prettier from 'eslint-config-prettier/flat';
import jsxA11y from 'eslint-plugin-jsx-a11y';
import { defineConfig, globalIgnores } from 'eslint/config';
import tseslint from 'typescript-eslint';

// Regra de dependência do docs/01-arquitetura.md: web → db → core.
const forbidImports = (packages, message) => ({
  'no-restricted-imports': [
    'error',
    { patterns: [{ group: packages.flatMap((p) => [p, `${p}/*`]), message }] },
  ],
});

// Pureza do Gregor (D-082): a mesma entrada dá sempre a mesma saída.
// Dois blocos com `no-restricted-imports` para o mesmo arquivo não se somam: o
// segundo apaga o primeiro. Por isso as duas listas de import do core saem daqui.
const FSRS_MESSAGE = 'Só memory/fsrs-adapter.ts importa ts-fsrs: use o adaptador.';
const coreImports = ({ allowFsrs }) => ({
  'no-restricted-imports': [
    'error',
    {
      // Nome exato: em `patterns`, `path` ou `util` barrariam arquivos do próprio core.
      paths: [
        ...builtinModules.map((name) => ({
          name,
          message: 'O Gregor (core) não faz I/O: receba o dado por parâmetro.',
        })),
        ...(allowFsrs ? [] : [{ name: 'ts-fsrs', message: FSRS_MESSAGE }]),
      ],
      patterns: [
        {
          group: [
            '@atelie/db',
            '@atelie/db/*',
            '@atelie/web',
            '@atelie/web/*',
            '**/db/src/**',
            '**/apps/web/**',
          ],
          message: 'O Gregor (core) não importa ninguém: web → db → core.',
        },
        {
          group: ['node:*'],
          message: 'O Gregor (core) não faz I/O: receba o dado por parâmetro.',
        },
        ...(allowFsrs ? [] : [{ group: ['ts-fsrs/*'], message: FSRS_MESSAGE }]),
      ],
    },
  ],
});

const CLOCK_MESSAGE = 'O Gregor não olha o relógio: receba `now` por parâmetro.';
const MACHINE_MESSAGE =
  'Depende do fuso ou do idioma da máquina: use Intl.DateTimeFormat com o `timezone` recebido, ou getUTC* e setUTC*.';

const corePurity = {
  'no-restricted-globals': [
    'error',
    ...['process', 'crypto', 'performance', 'fetch', 'globalThis'].map((name) => ({
      name,
      message: 'O Gregor (core) é puro: receba o valor por parâmetro.',
    })),
  ],
  'no-restricted-properties': [
    'error',
    { object: 'Date', property: 'now', message: CLOCK_MESSAGE },
    {
      object: 'Math',
      property: 'random',
      message: 'O Gregor não sorteia sozinho: receba um `rng` com semente.',
    },
    ...[
      'getDate',
      'getDay',
      'getHours',
      'getMinutes',
      'getMonth',
      'getFullYear',
      'getTimezoneOffset',
      'setDate',
      'setHours',
      'setMinutes',
      'setMonth',
      'setFullYear',
      'toDateString',
      'toTimeString',
      'toLocaleString',
      'toLocaleDateString',
      'toLocaleTimeString',
      'toLocaleLowerCase',
      'toLocaleUpperCase',
    ].map((property) => ({ property, message: MACHINE_MESSAGE })),
    {
      property: 'localeCompare',
      message: 'Depende do idioma da máquina: compare os textos com < e >.',
    },
  ],
  'no-restricted-syntax': [
    'error',
    {
      // `import()` de módulo ou de tipo escapa do `no-restricted-imports`.
      selector: ':matches(ImportExpression, TSImportType)',
      message: 'No Gregor (core), importe só no topo do arquivo: é o que o lint confere.',
    },
    { selector: "CallExpression[callee.name='Date']", message: CLOCK_MESSAGE },
    {
      selector: "NewExpression[callee.name='Date'][arguments.length!=1]",
      message:
        'Use `new Date(iso)`, com um argumento só: sem ele é a hora atual, com mais é o fuso da máquina.',
    },
    {
      // Data com hora e sem fuso é lida no fuso da máquina.
      selector:
        ':matches(NewExpression[callee.name="Date"], CallExpression[callee.object.name="Date"][callee.property.name="parse"]) > Literal[value=/T\\d{2}:\\d{2}(:\\d{2}(\\.\\d+)?)?$/]',
      message: 'Data com hora precisa de fuso: termine com Z ou com o deslocamento (-03:00).',
    },
    {
      selector:
        'CallExpression[callee.property.name=/^(format|formatToParts)$/][arguments.length=0]',
      message: 'Sem argumento, formata a hora atual: passe a data.',
    },
  ],
};

export default defineConfig([
  globalIgnores([
    '**/node_modules/',
    '**/.next/',
    '**/dist/',
    '**/coverage/',
    '**/next-env.d.ts',
    '_arquivos-originais/',
    // Protótipos HTML/JS soltos (sem build); mesma regra do .prettierignore.
    'prototipo/',
  ]),
  js.configs.recommended,
  tseslint.configs.strict,
  { rules: { eqeqeq: ['error', 'always'] } },
  {
    // Promessa esquecida exige lint com informação de tipos, só em TypeScript.
    files: ['**/*.{ts,tsx}'],
    languageOptions: {
      parserOptions: {
        projectService: {
          // Arquivos soltos, fora do `include` de qualquer tsconfig.
          allowDefaultProject: [
            'vitest.config.ts',
            'scripts/*.ts',
            'packages/db/drizzle.config.ts',
          ],
        },
        tsconfigRootDir: import.meta.dirname,
      },
    },
    rules: { '@typescript-eslint/no-floating-promises': 'error' },
  },
  {
    files: ['apps/web/**'],
    extends: [nextVitals],
    settings: { next: { rootDir: 'apps/web' } },
    // O Next já registra o plugin; aqui entram as regras recomendadas, como erro.
    rules: jsxA11y.flatConfigs.recommended.rules,
  },
  {
    files: ['packages/core/**'],
    rules: { ...coreImports({ allowFsrs: false }), ...corePurity },
  },
  {
    // O adaptador é o único que importa ts-fsrs; o resto da pureza vale igual.
    files: ['packages/core/src/memory/fsrs-adapter.ts'],
    rules: coreImports({ allowFsrs: true }),
  },
  {
    files: ['packages/db/**'],
    rules: forbidImports(['@atelie/web'], 'db não importa web: web → db → core.'),
  },
  prettier,
]);

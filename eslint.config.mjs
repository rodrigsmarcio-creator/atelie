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
    rules: forbidImports(
      ['@atelie/db', '@atelie/web'],
      'O Gregor (core) não importa ninguém: web → db → core.',
    ),
  },
  {
    files: ['packages/db/**'],
    rules: forbidImports(['@atelie/web'], 'db não importa web: web → db → core.'),
  },
  prettier,
]);

import js from '@eslint/js';
import tseslint from 'typescript-eslint';

export default tseslint.config(
  {
    ignores: [
      '**/dist/**',
      '**/node_modules/**',
      'coverage/**',
      'playwright-report/**',
      'test-results/**',
      'packages/kelid/src/puzzle/prompt-glyphs.ts',
      'packages/kelid-php/**',
      // PHP package: Composer's vendor tree and scratch files are not ours to lint.
      'packages/kelid-php/vendor/**',
      'packages/kelid-php/.tmp/**',
    ],
  },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    languageOptions: { globals: { console: 'readonly', process: 'readonly', Buffer: 'readonly' } },
    rules: {
      '@typescript-eslint/no-unused-vars': [
        'error',
        { argsIgnorePattern: '^_', varsIgnorePattern: '^_' },
      ],
      '@typescript-eslint/consistent-type-imports': ['error', { fixStyle: 'inline-type-imports' }],
      'no-console': ['error', { allow: ['warn', 'error', 'table'] }],
    },
  },
  {
    files: ['**/*.mjs', 'examples/**', 'scripts/**'],
    rules: { 'no-console': 'off', '@typescript-eslint/no-require-imports': 'off' },
    languageOptions: {
      globals: { URL: 'readonly', setTimeout: 'readonly', performance: 'readonly' },
    },
  },
  {
    files: ['packages/web/**', 'packages/kelid/test/**', 'examples/**/public/**', 'demo/**'],
    languageOptions: {
      globals: {
        document: 'readonly',
        window: 'readonly',
        crypto: 'readonly',
        Response: 'readonly',
        TextEncoder: 'readonly',
      },
    },
  },
  {
    files: ['examples/nestjs/**'],
    rules: { '@typescript-eslint/consistent-type-imports': 'off' },
  },
  {
    files: ['**/test/**', 'e2e/**'],
    rules: {
      '@typescript-eslint/no-explicit-any': 'off',
      '@typescript-eslint/no-non-null-assertion': 'off',
      'no-console': 'off',
    },
  },
);

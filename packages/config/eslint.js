import js from '@eslint/js';
import tseslint from 'typescript-eslint';

/** Her TS paketinin ortak kuralları. */
export const base = tseslint.config(
  { ignores: ['**/dist/**', '**/drizzle/**', '**/*.config.*'] },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    rules: {
      '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_', varsIgnorePattern: '^_', ignoreRestSiblings: true }],
      '@typescript-eslint/consistent-type-imports': 'off',
    },
  },
);

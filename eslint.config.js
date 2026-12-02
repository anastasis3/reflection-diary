/**
 * Lint rules for the front-end (client/src): JavaScript, JSX and TypeScript,
 * React and the rules of hooks. `npm run lint`.
 */
import js from '@eslint/js';
import globals from 'globals';
import react from 'eslint-plugin-react';
import reactHooks from 'eslint-plugin-react-hooks';
import tseslint from 'typescript-eslint';

export default tseslint.config(
  { ignores: ['dist/', 'node_modules/', 'coverage/'] },
  {
    files: ['client/src/**/*.{js,jsx,ts,tsx}'],
    extends: [js.configs.recommended, ...tseslint.configs.recommended],
    languageOptions: {
      ecmaVersion: 2023,
      sourceType: 'module',
      globals: { ...globals.browser },
      parserOptions: { ecmaFeatures: { jsx: true } },
    },
    plugins: { react, 'react-hooks': reactHooks },
    settings: { react: { version: '18.3' } },
    rules: {
      ...react.configs.recommended.rules,
      ...react.configs['jsx-runtime'].rules,
      ...reactHooks.configs.recommended.rules,
      'react/prop-types': 'off', // props are typed in the .tsx files and described in JSDoc in the .jsx ones
      'react/no-unescaped-entities': 'off', // apostrophes in English text
      'no-console': 'warn',
      '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_' }],
    },
  },
  {
    // the test files also run in Vitest's globals
    files: ['client/src/**/*.spec.{js,jsx,ts,tsx}', 'client/testing/**/*'],
    languageOptions: { globals: { ...globals.browser, ...globals.node } },
  },
);

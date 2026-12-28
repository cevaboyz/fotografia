import js from '@eslint/js';
import globals from 'globals';

export default [
  { ignores: ['node_modules/', 'dist/', 'dist-demo/', '.cache/', 'tests/fixtures/', 'test-results/', 'playwright-report/'] },
  js.configs.recommended,
  {
    rules: {
      eqeqeq: ['error', 'always', { null: 'ignore' }],
      'no-var': 'error',
      'prefer-const': 'error',
      'no-unused-vars': ['error', { caughtErrors: 'none' }],
      // Manifest data must never be written as HTML.
      'no-restricted-properties': [
        'error',
        { property: 'innerHTML', message: 'Use textContent or DOM nodes.' },
        { property: 'outerHTML', message: 'Use textContent or DOM nodes.' },
        { property: 'insertAdjacentHTML', message: 'Use textContent or DOM nodes.' },
      ],
      'no-eval': 'error',
      'no-implied-eval': 'error',
      'no-new-func': 'error',
    },
  },
  { files: ['scripts/**', 'tests/**', '*.js'], languageOptions: { globals: globals.node } },
  { files: ['site/assets/**'], languageOptions: { globals: globals.browser } },
  // Playwright tests, and the browser check of the live site, run in Node but pass functions that execute in the page.
  { files: ['tests/e2e/**', 'scripts/smoke-browser.js'], languageOptions: { globals: { ...globals.node, ...globals.browser } } },
  // theme.js is a classic script that must run in any browser before first paint.
  { files: ['site/assets/theme.js'], languageOptions: { sourceType: 'script' }, rules: { 'no-var': 'off' } },
];

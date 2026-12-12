export default [
  { ignores: ['**/node_modules/**', '**/dist/**', '**/.cache/**'] },
  {
    files: ['backend/**/*.js', 'server/**/*.js', 'tests/**/*.mjs', 'benchmarks/**/*.mjs', 'codeved-react/**/*.{js,jsx,mjs}'],
    languageOptions: { parserOptions: { ecmaFeatures: { jsx: true } } },
    rules: {
      'no-constant-binary-expression': 'error',
      'no-dupe-args': 'error',
      'no-dupe-class-members': 'error',
      'no-dupe-keys': 'error',
      'no-fallthrough': 'error',
      'no-redeclare': 'error',
      'no-unreachable': 'error',
      'use-isnan': 'error',
      'valid-typeof': 'error',
    },
  },
];

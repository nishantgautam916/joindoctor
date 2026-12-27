import js from '@eslint/js'
import ts from 'typescript-eslint'

export default ts.config(
  { ignores: ['dist/**', 'coverage/**'] },
  js.configs.recommended,
  ...ts.configs.recommended,
  { files: ['src/**/*.ts'], rules: { 'no-console': 'error' } },
  {
    files: ['src/engine/**/*.ts'],
    rules: {
      'no-restricted-imports': ['error', { patterns: ['../*', '!./*', 'node:*', 'xlsx', 'papaparse'] }],
      'no-restricted-globals': ['error', 'Date', 'Intl'],
      'no-restricted-properties': ['error', { object: 'Math', property: 'random' }]
    }
  }
)

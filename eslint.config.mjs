import js from '@eslint/js'
import ts from 'typescript-eslint'
export default [
  { ignores: ['dist/**', 'src/vendor/**', 'playwright-report/**', 'test-results/**'] },
  { ...js.configs.recommended, files: ['**/*.mjs'] },
  ...ts.configs.recommended,
]

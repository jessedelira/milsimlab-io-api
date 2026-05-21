import js from '@eslint/js'
import pluginTs from '@typescript-eslint/eslint-plugin'
import parser from '@typescript-eslint/parser'
import simpleImportSort from 'eslint-plugin-simple-import-sort'
import pluginUnusedImports from 'eslint-plugin-unused-imports'
import globals from 'globals'

/** @type {import("eslint").Linter.Config[]} */
export default [
  { ignores: ['dist/**', 'node_modules/**', 'generated/**', '**/*.d.ts'] },

  // Base JS recommended rules
  js.configs.recommended,

  {
    files: ['**/*.ts'],
    languageOptions: {
      parser,
      parserOptions: { ecmaVersion: 'latest', sourceType: 'module' },
      globals: { ...globals.node, ...globals.browser },
    },
    plugins: {
      '@typescript-eslint': pluginTs,
      'simple-import-sort': simpleImportSort,
      'unused-imports': pluginUnusedImports,
    },
    rules: {
      // Import ordering is owned by oxfmt; only flag genuinely unused code here.
      'no-unused-vars': 'off',
      'unused-imports/no-unused-imports': 'error',
      'unused-imports/no-unused-vars': [
        'error',
        {
          vars: 'all',
          varsIgnorePattern: '^_',
          args: 'after-used',
          argsIgnorePattern: '^_',
          ignoreRestSiblings: true,
        },
      ],
    },
  },
]

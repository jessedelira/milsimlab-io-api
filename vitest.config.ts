import { defineConfig } from 'vitest/config'

export default defineConfig({
  test: {
    globals: true,
    environment: 'node',
    coverage: {
      include: ['src/**/*.ts'],
      exclude: ['**/__mocks__/**', '**/*.d.ts', '**/*.test.ts'],
      reporter: ['text-summary', 'lcovonly'],
    },
    // `npm run build` emits compiled tests into dist/; without this Vitest also
    // collects those and runs every test twice.
    exclude: ['**/node_modules/**', '**/dist/**'],
  },
})

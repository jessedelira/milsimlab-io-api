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
  },
})

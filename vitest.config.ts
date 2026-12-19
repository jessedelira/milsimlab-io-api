import { defineConfig } from 'vitest/config'

export default defineConfig({
  test: {
    globals: true,
    environment: 'node',
    // `npm run build` emits compiled tests into dist/; without this Vitest also
    // collects those and runs every test twice.
    exclude: ['**/node_modules/**', '**/dist/**'],
  },
})

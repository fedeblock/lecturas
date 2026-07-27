import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    globalSetup: ['./scripts/preparar-test-db.ts'],
    env: { NODE_ENV: 'test' },
    setupFiles: ['dotenv/config'],
    include: ['tests/**/*.test.ts'],
    exclude: ['tests/e2e/**'],
    fileParallelism: false
  }
});

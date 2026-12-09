import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['packages/*/test/**/*.test.ts'],
    testTimeout: 30_000,
    environment: 'node',
    environmentMatchGlobs: [['packages/web/test/**', 'happy-dom']],
    coverage: {
      provider: 'v8',
      reporter: ['text', 'lcov'],
      include: ['packages/*/src/**/*.ts'],
      exclude: [
        '**/prompt-glyphs.ts',
        '**/types.ts',
        '**/index.ts',
        'packages/kelid/src/puzzle/worker.ts',
      ],
    },
  },
});

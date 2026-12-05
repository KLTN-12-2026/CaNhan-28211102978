import { defineConfig } from 'vitest/config';

const srcDir = decodeURIComponent(new URL('./src', import.meta.url).pathname).replace(/^\/([A-Za-z]:)/, '$1');

export default defineConfig({
  // Unit suites use their seeded adapter independently of the developer's .env.
  envDir: 'tests',
  resolve: {
    alias: {
      '@': srcDir,
    },
  },
  test: {
    env: { VITE_DATA_SOURCE: 'mock' },
    environment: 'node',
    include: ['tests/**/*.test.ts'],
  },
});

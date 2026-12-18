import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  resolve: {
    // `server-only` throws outside a React Server Components build; the site's loaders are plain Node code in tests.
    alias: { 'server-only': fileURLToPath(new URL('./apps/site/test/stubs/server-only.ts', import.meta.url)) },
  },
  test: {
    include: ['packages/*/test/**/*.test.ts', 'apps/*/test/**/*.test.ts'],
  },
});

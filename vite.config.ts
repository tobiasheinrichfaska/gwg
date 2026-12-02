import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import { viteSingleFile } from 'vite-plugin-singlefile';

export default defineConfig({
  plugins: [react(), viteSingleFile()],
  build: { modulePreload: { polyfill: false } },
  test: {
    globals: true,
    include: ['tests/**/*.test.ts'],
    // Generous: some tests run 100 000-element cases (several seconds, more on a loaded machine);
    // only a real hang or quadratic behaviour should fail, not a busy CI runner.
    testTimeout: 120_000,
  },
});

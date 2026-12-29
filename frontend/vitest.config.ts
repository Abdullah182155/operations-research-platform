import { defineConfig, type UserConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';

export default defineConfig({
  // vitest 2.x resolves its own nested vite@5 types while the app uses vite@6.
  plugins: react() as unknown as NonNullable<UserConfig['plugins']>,
  test: {
    environment: 'jsdom',
    globals: true,
    setupFiles: ['./tests/setup.ts'],
    include: ['tests/unit/**/*.test.{ts,tsx}', 'tests/component/**/*.test.{ts,tsx}'],
    css: false,
  },
});

import path from 'node:path';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  resolve: { alias: { '@': path.resolve(import.meta.dirname, 'src') } },
  test: {
    include: ['tests/**/*.test.ts'],
    environment: 'node',
    // Cada archivo de tests abre su propia base de datos temporal (ver tests/setup.ts)
    setupFiles: ['tests/setup.ts'],
    pool: 'forks',
  },
});

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll } from 'vitest';

// Cada archivo de tests usa una base de datos nueva en un directorio temporal, nunca data/financeme.db.
// db.ts lee FINANCEME_DB_PATH la primera vez que se importa, así que hay que fijarla antes.
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'financeme-test-'));
process.env.FINANCEME_DB_PATH = path.join(dir, 'test.db');

afterAll(async () => {
  const { getDb } = await import('@/lib/db');
  try { getDb().close(); } catch { /* ya cerrada */ }
  fs.rmSync(dir, { recursive: true, force: true });
});

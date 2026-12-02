import 'dotenv/config';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { createPool } from './db.js';

const migrationUrl = new URL('./migrations/001_initial.sql', import.meta.url);
const sql = await readFile(fileURLToPath(migrationUrl), 'utf8');
const pool = createPool();
const client = await pool.connect();

try {
  await client.query('BEGIN');
  await client.query(sql);
  await client.query(
    `INSERT INTO schema_migrations (version) VALUES ($1) ON CONFLICT (version) DO NOTHING`,
    ['001_initial'],
  );
  await client.query('COMMIT');
  console.log('Database migration 001_initial applied.');
} catch (error) {
  await client.query('ROLLBACK');
  throw error;
} finally {
  client.release();
  await pool.end();
}

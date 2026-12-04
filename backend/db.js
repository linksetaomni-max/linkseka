import pg from 'pg';

const { Pool } = pg;

export function createPool(connectionString = process.env.DATABASE_URL) {
  if (!connectionString) {
    throw new Error('DATABASE_URL must be configured before starting the server.');
  }

  const useTls = process.env.DATABASE_SSL === 'true' || process.env.NODE_ENV === 'production';
  const rejectUnauthorized = process.env.DATABASE_SSL_REJECT_UNAUTHORIZED !== 'false';
  const pool = new Pool({
    connectionString,
    max: Number(process.env.DB_POOL_SIZE) || 10,
    connectionTimeoutMillis: 5000,
    idleTimeoutMillis: 30000,
    statement_timeout: Number(process.env.DB_STATEMENT_TIMEOUT_MS) || 15000,
    ssl: useTls ? { rejectUnauthorized } : undefined,
  });
  pool.on('error', (error) => {
    console.error('Unexpected PostgreSQL pool error:', error.message);
  });
  return pool;
}

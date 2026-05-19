import { drizzle } from 'drizzle-orm/node-postgres';
import pg from 'pg';
import * as schema from './schema.js';
import { logger } from '../lib/logger.js';

const { Pool } = pg;

let _pool: pg.Pool | null = null;
let _db: ReturnType<typeof drizzle<typeof schema>> | null = null;

export function getPool(): pg.Pool {
  if (!_pool) {
    _pool = new Pool({
      connectionString: process.env.DATABASE_URL,
      max: 10,
      idleTimeoutMillis: 30_000,
    });
    _pool.on('error', (err) => logger.error({ err }, 'Unexpected pool error'));
  }
  return _pool;
}

export function getDb() {
  if (!_db) {
    _db = drizzle(getPool(), { schema });
  }
  return _db;
}

export async function initDb(): Promise<void> {
  const pool = getPool();
  const client = await pool.connect();
  try {
    // Enable pgvector if available; silently skip if not installed
    try {
      await client.query(`CREATE EXTENSION IF NOT EXISTS vector`);
      logger.info('pgvector extension enabled');
    } catch {
      logger.warn('pgvector not available — using cosine similarity fallback');
    }

    await client.query(`
      CREATE TABLE IF NOT EXISTS settings (
        id SERIAL PRIMARY KEY,
        key TEXT NOT NULL UNIQUE,
        value TEXT NOT NULL,
        updated_at TIMESTAMPTZ DEFAULT NOW()
      );

      CREATE TABLE IF NOT EXISTS runs (
        id SERIAL PRIMARY KEY,
        name TEXT NOT NULL,
        description TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'pending',
        created_at TIMESTAMPTZ DEFAULT NOW(),
        updated_at TIMESTAMPTZ DEFAULT NOW()
      );

      CREATE TABLE IF NOT EXISTS stages (
        id SERIAL PRIMARY KEY,
        run_id INTEGER NOT NULL REFERENCES runs(id) ON DELETE CASCADE,
        name TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'pending',
        output TEXT,
        token_count INTEGER DEFAULT 0,
        context_sources JSONB DEFAULT '[]',
        retrieval_stats JSONB,
        started_at TIMESTAMPTZ,
        completed_at TIMESTAMPTZ
      );

      CREATE TABLE IF NOT EXISTS stage_files (
        id SERIAL PRIMARY KEY,
        stage_id INTEGER NOT NULL REFERENCES stages(id) ON DELETE CASCADE,
        run_id INTEGER NOT NULL REFERENCES runs(id) ON DELETE CASCADE,
        file_path TEXT NOT NULL,
        content TEXT NOT NULL,
        language TEXT,
        created_at TIMESTAMPTZ DEFAULT NOW()
      );

      CREATE TABLE IF NOT EXISTS executions (
        id SERIAL PRIMARY KEY,
        run_id INTEGER NOT NULL REFERENCES runs(id) ON DELETE CASCADE,
        command TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'pending',
        exit_code INTEGER,
        repair_attempts INTEGER DEFAULT 0,
        started_at TIMESTAMPTZ DEFAULT NOW(),
        completed_at TIMESTAMPTZ
      );

      CREATE TABLE IF NOT EXISTS execution_logs (
        id SERIAL PRIMARY KEY,
        execution_id INTEGER NOT NULL REFERENCES executions(id) ON DELETE CASCADE,
        stream TEXT NOT NULL,
        message TEXT NOT NULL,
        created_at TIMESTAMPTZ DEFAULT NOW()
      );

      CREATE TABLE IF NOT EXISTS chat_messages (
        id SERIAL PRIMARY KEY,
        run_id INTEGER,
        role TEXT NOT NULL,
        content TEXT NOT NULL,
        created_at TIMESTAMPTZ DEFAULT NOW()
      );

      CREATE TABLE IF NOT EXISTS memory_vectors (
        id SERIAL PRIMARY KEY,
        run_id INTEGER NOT NULL REFERENCES runs(id) ON DELETE CASCADE,
        stage_id INTEGER REFERENCES stages(id) ON DELETE SET NULL,
        artifact_type TEXT NOT NULL,
        content TEXT NOT NULL,
        chunk_index INTEGER NOT NULL DEFAULT 0,
        file_path TEXT,
        stage_name TEXT,
        embedding TEXT,
        embedding_dim INTEGER DEFAULT 1536,
        token_count INTEGER DEFAULT 0,
        created_at TIMESTAMPTZ DEFAULT NOW(),
        retry_meta JSONB
      );

      CREATE TABLE IF NOT EXISTS memory_summaries (
        id SERIAL PRIMARY KEY,
        run_id INTEGER NOT NULL REFERENCES runs(id) ON DELETE CASCADE,
        scope TEXT NOT NULL,
        scope_key TEXT NOT NULL,
        summary TEXT NOT NULL,
        token_count INTEGER DEFAULT 0,
        created_at TIMESTAMPTZ DEFAULT NOW(),
        updated_at TIMESTAMPTZ DEFAULT NOW()
      );

      CREATE TABLE IF NOT EXISTS embedding_cache (
        id SERIAL PRIMARY KEY,
        text_hash VARCHAR(64) NOT NULL UNIQUE,
        model TEXT NOT NULL,
        embedding TEXT NOT NULL,
        created_at TIMESTAMPTZ DEFAULT NOW()
      );

      CREATE TABLE IF NOT EXISTS context_analytics (
        id SERIAL PRIMARY KEY,
        run_id INTEGER NOT NULL REFERENCES runs(id) ON DELETE CASCADE,
        stage_name TEXT NOT NULL,
        retrieved_count INTEGER DEFAULT 0,
        prompt_tokens INTEGER DEFAULT 0,
        truncation_saved INTEGER DEFAULT 0,
        retrieval_ms INTEGER DEFAULT 0,
        hit_rate REAL DEFAULT 0,
        created_at TIMESTAMPTZ DEFAULT NOW()
      );

      CREATE INDEX IF NOT EXISTS idx_memory_run ON memory_vectors(run_id);
      CREATE INDEX IF NOT EXISTS idx_memory_stage ON memory_vectors(stage_name);
      CREATE INDEX IF NOT EXISTS idx_memory_type ON memory_vectors(artifact_type);

      CREATE TABLE IF NOT EXISTS validation_runs (
        id SERIAL PRIMARY KEY,
        run_id INTEGER NOT NULL REFERENCES runs(id) ON DELETE CASCADE,
        attempt INTEGER NOT NULL DEFAULT 0,
        project_type TEXT NOT NULL DEFAULT 'node',
        overall_status TEXT NOT NULL DEFAULT 'pending',
        total_duration_ms INTEGER DEFAULT 0,
        total_errors INTEGER DEFAULT 0,
        repaired_files JSONB DEFAULT '[]',
        step_summary JSONB DEFAULT '[]',
        completed_at TIMESTAMPTZ,
        created_at TIMESTAMPTZ DEFAULT NOW()
      );

      CREATE TABLE IF NOT EXISTS validation_errors (
        id SERIAL PRIMARY KEY,
        run_id INTEGER NOT NULL REFERENCES runs(id) ON DELETE CASCADE,
        attempt INTEGER NOT NULL DEFAULT 0,
        stage TEXT NOT NULL,
        file TEXT,
        line INTEGER,
        "column" INTEGER,
        error TEXT NOT NULL,
        command TEXT NOT NULL,
        exit_code INTEGER NOT NULL,
        error_code TEXT,
        severity TEXT NOT NULL DEFAULT 'error',
        created_at TIMESTAMPTZ DEFAULT NOW()
      );

      CREATE TABLE IF NOT EXISTS validation_analytics (
        id SERIAL PRIMARY KEY,
        run_id INTEGER NOT NULL REFERENCES runs(id) ON DELETE CASCADE,
        install_duration_ms INTEGER DEFAULT 0,
        build_duration_ms INTEGER DEFAULT 0,
        test_duration_ms INTEGER DEFAULT 0,
        typecheck_duration_ms INTEGER DEFAULT 0,
        lint_duration_ms INTEGER DEFAULT 0,
        success_rate REAL DEFAULT 0,
        repair_attempts INTEGER DEFAULT 0,
        avg_fix_time_ms INTEGER DEFAULT 0,
        final_status TEXT NOT NULL DEFAULT 'pending',
        created_at TIMESTAMPTZ DEFAULT NOW(),
        updated_at TIMESTAMPTZ DEFAULT NOW()
      );

      CREATE INDEX IF NOT EXISTS idx_val_run ON validation_runs(run_id);
      CREATE INDEX IF NOT EXISTS idx_valerr_run ON validation_errors(run_id);
      CREATE INDEX IF NOT EXISTS idx_val_analytics_run ON validation_analytics(run_id);
    `);

    logger.info('Database schema initialised');
  } finally {
    client.release();
  }
}

export { schema };

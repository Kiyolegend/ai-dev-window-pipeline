import {
  pgTable, text, serial, integer, timestamp, boolean, real, jsonb, varchar, index
} from 'drizzle-orm/pg-core';

// ── Core pipeline tables ──────────────────────────────────────────────────────

export const settings = pgTable('settings', {
  id:        serial('id').primaryKey(),
  key:       text('key').notNull().unique(),
  value:     text('value').notNull(),
  updatedAt: timestamp('updated_at').defaultNow(),
});

export const runs = pgTable('runs', {
  id:          serial('id').primaryKey(),
  name:        text('name').notNull(),
  description: text('description').notNull(),
  status:      text('status').notNull().default('pending'),
  createdAt:   timestamp('created_at').defaultNow(),
  updatedAt:   timestamp('updated_at').defaultNow(),
});

export const stages = pgTable('stages', {
  id:          serial('id').primaryKey(),
  runId:       integer('run_id').notNull().references(() => runs.id, { onDelete: 'cascade' }),
  name:        text('name').notNull(),
  status:      text('status').notNull().default('pending'),
  output:      text('output'),
  tokenCount:  integer('token_count').default(0),
  contextSources: jsonb('context_sources').$type<string[]>().default([]),
  retrievalStats: jsonb('retrieval_stats').$type<{
    retrieved: number; semantic: number; recency: number; stagePriority: number;
  }>(),
  startedAt:   timestamp('started_at'),
  completedAt: timestamp('completed_at'),
});

export const stageFiles = pgTable('stage_files', {
  id:        serial('id').primaryKey(),
  stageId:   integer('stage_id').notNull().references(() => stages.id, { onDelete: 'cascade' }),
  runId:     integer('run_id').notNull().references(() => runs.id, { onDelete: 'cascade' }),
  filePath:  text('file_path').notNull(),
  content:   text('content').notNull(),
  language:  text('language'),
  createdAt: timestamp('created_at').defaultNow(),
});

export const executions = pgTable('executions', {
  id:        serial('id').primaryKey(),
  runId:     integer('run_id').notNull().references(() => runs.id, { onDelete: 'cascade' }),
  command:   text('command').notNull(),
  status:    text('status').notNull().default('pending'),
  exitCode:  integer('exit_code'),
  repairAttempts: integer('repair_attempts').default(0),
  startedAt: timestamp('started_at').defaultNow(),
  completedAt: timestamp('completed_at'),
});

export const executionLogs = pgTable('execution_logs', {
  id:          serial('id').primaryKey(),
  executionId: integer('execution_id').notNull().references(() => executions.id, { onDelete: 'cascade' }),
  stream:      text('stream').notNull(),
  message:     text('message').notNull(),
  createdAt:   timestamp('created_at').defaultNow(),
});

export const chatMessages = pgTable('chat_messages', {
  id:        serial('id').primaryKey(),
  runId:     integer('run_id'),
  role:      text('role').notNull(),
  content:   text('content').notNull(),
  createdAt: timestamp('created_at').defaultNow(),
});

// ── Vector memory tables ──────────────────────────────────────────────────────

export const memoryVectors = pgTable('memory_vectors', {
  id:           serial('id').primaryKey(),
  runId:        integer('run_id').notNull().references(() => runs.id, { onDelete: 'cascade' }),
  stageId:      integer('stage_id').references(() => stages.id, { onDelete: 'set null' }),
  artifactType: text('artifact_type').notNull(),
  // types: stage_output | file | api_schema | db_schema | error | reviewer_finding | retry_history | summary
  content:      text('content').notNull(),
  chunkIndex:   integer('chunk_index').notNull().default(0),
  filePath:     text('file_path'),
  stageName:    text('stage_name'),
  embedding:    text('embedding'),          // JSON-serialised float[] (pgvector fallback)
  embeddingDim: integer('embedding_dim').default(1536),
  tokenCount:   integer('token_count').default(0),
  createdAt:    timestamp('created_at').defaultNow(),
  retryMeta:    jsonb('retry_meta').$type<{ attempt: number; errorHash: string } | null>(),
}, (t) => [
  index('idx_memory_run').on(t.runId),
  index('idx_memory_stage').on(t.stageName),
  index('idx_memory_type').on(t.artifactType),
]);

export const memorySummaries = pgTable('memory_summaries', {
  id:        serial('id').primaryKey(),
  runId:     integer('run_id').notNull().references(() => runs.id, { onDelete: 'cascade' }),
  scope:     text('scope').notNull(),   // 'stage' | 'retry_batch' | 'run_rolling'
  scopeKey:  text('scope_key').notNull(),
  summary:   text('summary').notNull(),
  tokenCount: integer('token_count').default(0),
  createdAt: timestamp('created_at').defaultNow(),
  updatedAt: timestamp('updated_at').defaultNow(),
});

export const embeddingCache = pgTable('embedding_cache', {
  id:        serial('id').primaryKey(),
  textHash:  varchar('text_hash', { length: 64 }).notNull().unique(),
  model:     text('model').notNull(),
  embedding: text('embedding').notNull(),  // JSON float[]
  createdAt: timestamp('created_at').defaultNow(),
});

// ── Analytics ─────────────────────────────────────────────────────────────────

export const contextAnalytics = pgTable('context_analytics', {
  id:              serial('id').primaryKey(),
  runId:           integer('run_id').notNull().references(() => runs.id, { onDelete: 'cascade' }),
  stageName:       text('stage_name').notNull(),
  retrievedCount:  integer('retrieved_count').default(0),
  promptTokens:    integer('prompt_tokens').default(0),
  truncationSaved: integer('truncation_saved').default(0),
  retrievalMs:     integer('retrieval_ms').default(0),
  hitRate:         real('hit_rate').default(0),
  createdAt:       timestamp('created_at').defaultNow(),
});

// ── Validation Layer tables ───────────────────────────────────────────────────

export const validationRuns = pgTable('validation_runs', {
  id:              serial('id').primaryKey(),
  runId:           integer('run_id').notNull().references(() => runs.id, { onDelete: 'cascade' }),
  attempt:         integer('attempt').notNull().default(0),
  projectType:     text('project_type').notNull().default('node'),
  overallStatus:   text('overall_status').notNull().default('pending'),
  totalDurationMs: integer('total_duration_ms').default(0),
  totalErrors:     integer('total_errors').default(0),
  repairedFiles:   jsonb('repaired_files').$type<string[]>().default([]),
  stepSummary:     jsonb('step_summary').$type<Array<{
    name: string; status: string; durationMs: number; errorCount: number;
  }>>().default([]),
  completedAt:     timestamp('completed_at'),
  createdAt:       timestamp('created_at').defaultNow(),
}, (t) => [
  index('idx_val_run').on(t.runId),
]);

export const validationErrors = pgTable('validation_errors', {
  id:        serial('id').primaryKey(),
  runId:     integer('run_id').notNull().references(() => runs.id, { onDelete: 'cascade' }),
  attempt:   integer('attempt').notNull().default(0),
  stage:     text('stage').notNull(),
  file:      text('file'),
  line:      integer('line'),
  column:    integer('col'),
  error:     text('error').notNull(),
  command:   text('command').notNull(),
  exitCode:  integer('exit_code').notNull(),
  errorCode: text('error_code'),
  severity:  text('severity').notNull().default('error'),
  createdAt: timestamp('created_at').defaultNow(),
}, (t) => [
  index('idx_valerr_run').on(t.runId),
]);

export const validationAnalytics = pgTable('validation_analytics', {
  id:                serial('id').primaryKey(),
  runId:             integer('run_id').notNull().references(() => runs.id, { onDelete: 'cascade' }),
  installDurationMs: integer('install_duration_ms').default(0),
  buildDurationMs:   integer('build_duration_ms').default(0),
  testDurationMs:    integer('test_duration_ms').default(0),
  typecheckDurationMs: integer('typecheck_duration_ms').default(0),
  lintDurationMs:    integer('lint_duration_ms').default(0),
  successRate:       real('success_rate').default(0),
  repairAttempts:    integer('repair_attempts').default(0),
  avgFixTimeMs:      integer('avg_fix_time_ms').default(0),
  finalStatus:       text('final_status').notNull().default('pending'),
  createdAt:         timestamp('created_at').defaultNow(),
  updatedAt:         timestamp('updated_at').defaultNow(),
}, (t) => [
  index('idx_val_analytics_run').on(t.runId),
]);

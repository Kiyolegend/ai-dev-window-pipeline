import { getDb } from '../db/index.js';
import { schema } from '../db/index.js';
import { eq, and } from 'drizzle-orm';
import { streamCompletion } from './ai.js';
import { estimateTokens } from './embeddings.js';
import { logger } from '../lib/logger.js';

/**
 * Summarise a stage output. Used when stage outputs exceed 2000 tokens.
 */
export async function summariseStageOutput(
  runId: number,
  stageName: string,
  output: string,
): Promise<string> {
  const tokens = estimateTokens(output);
  if (tokens <= 800) return output; // Small enough — return as-is

  const db = getDb();

  // Check if we already have a summary for this stage
  const existing = await db
    .select()
    .from(schema.memorySummaries)
    .where(
      and(
        eq(schema.memorySummaries.runId, runId),
        eq(schema.memorySummaries.scope, 'stage'),
        eq(schema.memorySummaries.scopeKey, stageName),
      ),
    )
    .limit(1);

  if (existing.length > 0) return existing[0].summary;

  let summary = '';
  await streamCompletion(
    [
      {
        role: 'system',
        content:
          'You are a technical summarizer. Summarize the provided stage output concisely, ' +
          'preserving all key decisions, schemas, file structures, and important findings. ' +
          'Maximum 400 words. Output plain text only.',
      },
      {
        role: 'user',
        content: `Summarize this ${stageName} stage output:\n\n${output.slice(0, 12000)}`,
      },
    ],
    {
      onChunk: (t) => { summary += t; },
      onDone: () => {},
      onError: (err) => {
        logger.warn({ err }, 'Summarization failed, using truncation');
        summary = output.slice(0, 3200) + '\n[...auto-truncated]';
      },
    },
  );

  // Persist summary
  await db.insert(schema.memorySummaries).values({
    runId,
    scope: 'stage',
    scopeKey: stageName,
    summary: summary.trim(),
    tokenCount: estimateTokens(summary),
  });

  return summary.trim();
}

/**
 * Produce a rolling run-level summary covering all completed stages.
 */
export async function getRollingRunSummary(runId: number): Promise<string> {
  const db = getDb();

  const existing = await db
    .select()
    .from(schema.memorySummaries)
    .where(
      and(
        eq(schema.memorySummaries.runId, runId),
        eq(schema.memorySummaries.scope, 'run_rolling'),
        eq(schema.memorySummaries.scopeKey, 'latest'),
      ),
    )
    .limit(1);

  if (existing.length > 0) return existing[0].summary;

  const completedStages = await db
    .select()
    .from(schema.stages)
    .where(and(eq(schema.stages.runId, runId), eq(schema.stages.status, 'completed')));

  if (completedStages.length === 0) return '';

  const combined = completedStages
    .map((s) => `=== ${s.name} ===\n${(s.output ?? '').slice(0, 1000)}`)
    .join('\n\n');

  let rolling = '';
  await streamCompletion(
    [
      {
        role: 'system',
        content:
          'You are a project tracking AI. Write a concise current state summary of this software project ' +
          'based on completed pipeline stages. Include: current architecture, files generated, open issues, ' +
          'build status. Max 300 words.',
      },
      { role: 'user', content: combined.slice(0, 10000) },
    ],
    {
      onChunk: (t) => { rolling += t; },
      onDone: () => {},
      onError: () => { rolling = combined.slice(0, 1500); },
    },
  );

  await db
    .insert(schema.memorySummaries)
    .values({
      runId,
      scope: 'run_rolling',
      scopeKey: 'latest',
      summary: rolling.trim(),
      tokenCount: estimateTokens(rolling),
    })
    .onConflictDoNothing();

  return rolling.trim();
}

/**
 * Summarise a set of repair retries for context injection.
 */
export async function summariseRetries(
  runId: number,
  errors: string[],
): Promise<string> {
  if (errors.length === 0) return '';
  const combined = errors.map((e, i) => `Attempt ${i + 1}:\n${e.slice(0, 800)}`).join('\n---\n');
  let s = '';
  await streamCompletion(
    [
      {
        role: 'system',
        content: 'Summarize these build/repair errors. List root causes and what was tried. Max 200 words.',
      },
      { role: 'user', content: combined },
    ],
    {
      onChunk: (t) => { s += t; },
      onDone: () => {},
      onError: () => { s = combined.slice(0, 600); },
    },
  );
  return s.trim();
}

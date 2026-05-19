/**
 * Validation Route
 * POST /api/runs/:runId/validate — triggers full validation + repair loop with SSE streaming
 * GET  /api/runs/:runId/validation — returns validation history and analytics
 */
import { Router } from 'express';
import { getDb } from '../db/index.js';
import { schema } from '../db/index.js';
import { eq, desc } from 'drizzle-orm';
import { runRepairLoop } from '../services/repair-loop.js';
import { logger } from '../lib/logger.js';

const router = Router();

function sendSSE(res: import('express').Response, event: string, data: unknown) {
  res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
}

// ── POST /api/runs/:runId/validate ────────────────────────────────────────────
router.post('/runs/:runId/validate', async (req, res) => {
  const runId = parseInt(req.params.runId, 10);
  if (isNaN(runId)) { res.status(400).json({ error: 'Invalid runId' }); return; }

  const db = getDb();
  const [run] = await db.select().from(schema.runs).where(eq(schema.runs.id, runId));
  if (!run) { res.status(404).json({ error: 'Run not found' }); return; }

  // Check there are actually files to validate
  const files = await db.select().from(schema.stageFiles).where(eq(schema.stageFiles.runId, runId));
  if (files.length === 0) {
    res.status(400).json({ error: 'No generated files found. Run pipeline stages first.' });
    return;
  }

  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection', 'keep-alive');
  res.flushHeaders();

  sendSSE(res, 'start', { runId, fileCount: files.length });

  try {
    const result = await runRepairLoop(
      runId,
      run.name,
      run.description,
      (event, data) => {
        if (event === 'step_start') sendSSE(res, 'validation_step_start', data);
        else if (event === 'step_done') sendSSE(res, 'validation_step_done', data);
        else if (event === 'log') sendSSE(res, 'validation_log', data);
        else if (event === 'error') sendSSE(res, 'validation_error', data);
      },
      {
        skipRuntime: req.body?.skipRuntime ?? true, // runtime check opt-in
        timeoutMs: 90_000,
      },
    );

    // Store final analytics
    const db2 = getDb();
    const durationPerStep: Record<string, number> = {};
    for (const step of result.finalReport.steps) {
      durationPerStep[step.name] = step.durationMs;
    }

    await db2
      .insert(schema.validationAnalytics)
      .values({
        runId,
        installDurationMs: durationPerStep['install'] ?? 0,
        buildDurationMs: durationPerStep['build'] ?? 0,
        testDurationMs: durationPerStep['test'] ?? 0,
        typecheckDurationMs: durationPerStep['typecheck'] ?? 0,
        lintDurationMs: durationPerStep['lint'] ?? 0,
        successRate: result.success ? 1.0 : 0.0,
        repairAttempts: result.repairHistory.length,
        avgFixTimeMs: result.repairHistory.length > 0
          ? Math.round(result.repairHistory.reduce((a, r) => a + r.durationMs, 0) / result.repairHistory.length)
          : 0,
        finalStatus: result.success ? 'pass' : 'fail',
      })
      .onConflictDoNothing();

    sendSSE(res, 'done', {
      success: result.success,
      attempts: result.attempts.length,
      repairHistory: result.repairHistory.map((r) => ({
        attempt: r.attempt,
        errorCount: r.errorCount,
        patchedFiles: r.patchedFiles,
        durationMs: r.durationMs,
      })),
      finalReport: {
        overallStatus: result.finalReport.overallStatus,
        totalDurationMs: result.finalReport.totalDurationMs,
        totalErrors: result.finalReport.allErrors.length,
        steps: result.finalReport.steps.map((s) => ({
          name: s.name,
          label: s.label,
          status: s.status,
          durationMs: s.durationMs,
          errorCount: s.errors.length,
        })),
      },
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    logger.error({ err, runId }, 'Validation failed');
    sendSSE(res, 'error', { message: msg });
  } finally {
    res.end();
  }
});

// ── GET /api/runs/:runId/validation ───────────────────────────────────────────
router.get('/runs/:runId/validation', async (req, res) => {
  const runId = parseInt(req.params.runId, 10);
  if (isNaN(runId)) { res.status(400).json({ error: 'Invalid runId' }); return; }

  const db = getDb();

  const [validationRuns, analytics, errors] = await Promise.all([
    db.select().from(schema.validationRuns)
      .where(eq(schema.validationRuns.runId, runId))
      .orderBy(desc(schema.validationRuns.attempt)),
    db.select().from(schema.validationAnalytics)
      .where(eq(schema.validationAnalytics.runId, runId))
      .orderBy(desc(schema.validationAnalytics.createdAt))
      .limit(1),
    db.select().from(schema.validationErrors)
      .where(eq(schema.validationErrors.runId, runId))
      .orderBy(desc(schema.validationErrors.createdAt))
      .limit(100),
  ]);

  res.json({ validationRuns, analytics: analytics[0] ?? null, errors });
});

export default router;

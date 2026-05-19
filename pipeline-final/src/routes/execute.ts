import { Router } from 'express';
import { z } from 'zod';
import { getDb } from '../db/index.js';
import { schema } from '../db/index.js';
import { eq, and } from 'drizzle-orm';
import { executeInSandbox } from '../services/executor.js';
import { indexError } from '../services/vector-memory.js';
import { retrieveRelevantContext, formatContextBlock } from '../services/context-retrieval.js';
import { streamCompletion } from '../services/ai.js';
import { parseFilesFromOutput } from '../services/file-parser.js';
import { PIPELINE_STAGES } from '../services/pipeline-stages.js';
import { logger } from '../lib/logger.js';

const router = Router();

const ALLOWED_COMMANDS = [
  'npm run build', 'npm run test', 'npm install',
  'npx tsc', 'npx eslint', 'npx jest', 'npx vitest run',
];

const ExecuteSchema = z.object({
  command: z.enum(ALLOWED_COMMANDS as [string, ...string[]]),
});

const MAX_REPAIR_ATTEMPTS = 3;

function sendSSE(res: import('express').Response, event: string, data: unknown) {
  res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
}

router.post('/runs/:runId/execute', async (req, res) => {
  const runId = parseInt(req.params.runId, 10);
  const parsed = ExecuteSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.flatten() });
    return;
  }

  const db = getDb();
  const [run] = await db.select().from(schema.runs).where(eq(schema.runs.id, runId));
  if (!run) { res.status(404).json({ error: 'Run not found' }); return; }

  const [execution] = await db
    .insert(schema.executions)
    .values({ runId, command: parsed.data.command, status: 'running' })
    .returning();

  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection', 'keep-alive');
  res.flushHeaders();

  sendSSE(res, 'start', { executionId: execution.id, command: parsed.data.command });

  let attempt = 0;

  const getFiles = async () => {
    const files = await db
      .select()
      .from(schema.stageFiles)
      .where(eq(schema.stageFiles.runId, runId));
    return files.map((f) => ({ path: f.filePath, content: f.content }));
  };

  while (attempt <= MAX_REPAIR_ATTEMPTS) {
    const files = await getFiles();
    sendSSE(res, 'execute', { attempt, files: files.length });

    const result = await executeInSandbox(
      runId,
      parsed.data.command,
      files,
      (stream, message) => {
        sendSSE(res, 'log', { stream, message });
        db.insert(schema.executionLogs)
          .values({ executionId: execution.id, stream, message })
          .catch(() => {});
      },
    );

    if (result.exitCode === 0) {
      await db
        .update(schema.executions)
        .set({ status: 'success', exitCode: 0, repairAttempts: attempt, completedAt: new Date() })
        .where(eq(schema.executions.id, execution.id));
      sendSSE(res, 'done', { success: true, attempts: attempt });
      res.end();
      return;
    }

    // Execution failed
    const errorText = result.errors.join('\n') || result.stderr.slice(0, 2000);
    sendSSE(res, 'failure', { attempt, errors: result.errors });

    if (attempt >= MAX_REPAIR_ATTEMPTS) break;

    // Index error for memory
    await indexError(runId, errorText, attempt).catch(() => {});

    // Autonomous repair: use Refiner stage with memory-aware context
    attempt++;
    sendSSE(res, 'repair', { attempt });

    const refinerDef = PIPELINE_STAGES.find((s) => s.name === 'refiner')!;
    const ctx = await retrieveRelevantContext(runId, 'refiner', run.description, { tokenBudget: 4000 });
    const contextBlock = formatContextBlock(ctx);

    const repairPrompt = [
      `PROJECT: ${run.name}\n`,
      `BUILD ERROR (attempt ${attempt}):\n${errorText}\n`,
      contextBlock,
      `\nFix all errors. Output corrected files using <file path="...">...</file> format.`,
    ].join('\n');

    let repairOutput = '';
    await streamCompletion(
      [
        { role: 'system', content: refinerDef.systemPrompt },
        { role: 'user', content: repairPrompt },
      ],
      {
        onChunk: (t) => {
          repairOutput += t;
          sendSSE(res, 'repair_chunk', { text: t });
        },
        onDone: async (full) => {
          repairOutput = full;
          const patchedFiles = parseFilesFromOutput(full);
          for (const pf of patchedFiles) {
            await db
              .update(schema.stageFiles)
              .set({ content: pf.content })
              .where(
                and(
                  eq(schema.stageFiles.runId, runId),
                  eq(schema.stageFiles.filePath, pf.path),
                ),
              );
          }
          sendSSE(res, 'repair_done', { patchedFiles: patchedFiles.length });
        },
        onError: (err) => {
          logger.error({ err }, 'Repair stream failed');
        },
      },
    );
  }

  await db
    .update(schema.executions)
    .set({ status: 'failed', exitCode: 1, repairAttempts: attempt, completedAt: new Date() })
    .where(eq(schema.executions.id, execution.id));
  sendSSE(res, 'give_up', { attempts: attempt });
  res.end();
});

export default router;

import { Router } from 'express';
import { z } from 'zod';
import { getDb } from '../db/index.js';
import { schema } from '../db/index.js';
import { eq, and } from 'drizzle-orm';
import { PIPELINE_STAGES, buildMemoryAwareMessages } from '../services/pipeline-stages.js';
import { streamCompletion } from '../services/ai.js';
import { parseFilesFromOutput } from '../services/file-parser.js';
import { indexStageOutput, indexFile, indexContent } from '../services/vector-memory.js';
import { logger } from '../lib/logger.js';

const router = Router();

function sendSSE(res: import('express').Response, event: string, data: unknown) {
  res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
}

router.post('/runs/:runId/stages/:stageName/run', async (req, res) => {
  const runId = parseInt(req.params.runId, 10);
  const stageName = req.params.stageName;

  const stageDef = PIPELINE_STAGES.find((s) => s.name === stageName);
  if (!stageDef) {
    res.status(404).json({ error: `Stage not found: ${stageName}` });
    return;
  }

  const db = getDb();
  const [run] = await db.select().from(schema.runs).where(eq(schema.runs.id, runId));
  if (!run) {
    res.status(404).json({ error: 'Run not found' });
    return;
  }

  // Upsert stage record
  let [stage] = await db
    .select()
    .from(schema.stages)
    .where(and(eq(schema.stages.runId, runId), eq(schema.stages.name, stageName)));

  if (!stage) {
    [stage] = await db
      .insert(schema.stages)
      .values({ runId, name: stageName, status: 'running', startedAt: new Date() })
      .returning();
  } else {
    await db
      .update(schema.stages)
      .set({ status: 'running', startedAt: new Date(), output: null })
      .where(eq(schema.stages.id, stage.id));
  }

  // SSE headers
  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection', 'keep-alive');
  res.flushHeaders();

  sendSSE(res, 'start', { stageName, stageId: stage.id });

  try {
    const { messages, contextSources, retrievalStats } = await buildMemoryAwareMessages(
      runId,
      stageName,
      run.description,
      run.name,
      stageDef.systemPrompt,
      6000,
    );

    sendSSE(res, 'context', { sources: contextSources, stats: retrievalStats });

    let fullOutput = '';

    await streamCompletion(messages, {
      onChunk: (text) => {
        fullOutput += text;
        sendSSE(res, 'chunk', { text });
      },
      onDone: async (full, tokenCount) => {
        fullOutput = full;

        // Parse generated files
        const files = parseFilesFromOutput(full);

        // Save stage output
        await db
          .update(schema.stages)
          .set({
            status: 'completed',
            output: full,
            tokenCount,
            contextSources,
            retrievalStats,
            completedAt: new Date(),
          })
          .where(eq(schema.stages.id, stage.id));

        // Save stage files
        for (const file of files) {
          await db
            .insert(schema.stageFiles)
            .values({
              stageId: stage.id,
              runId,
              filePath: file.path,
              content: file.content,
              language: file.language,
            })
            .onConflictDoNothing();

          // Index each file in vector memory
          await indexFile(runId, stage.id, stageName, file.path, file.content).catch(
            (e) => logger.warn({ err: e }, 'File indexing failed'),
          );
        }

        // Index full stage output
        await indexStageOutput(runId, stage.id, stageName, full).catch(
          (e) => logger.warn({ err: e }, 'Stage output indexing failed'),
        );

        // Index reviewer findings separately for better retrieval
        if (stageName === 'reviewer') {
          await indexContent(full, {
            runId,
            stageId: stage.id,
            stageName,
            artifactType: 'reviewer_finding',
          }).catch(() => {});
        }

        sendSSE(res, 'done', {
          stageName,
          stageId: stage.id,
          tokenCount,
          filesGenerated: files.length,
          contextSources,
          retrievalStats,
        });
        res.end();
      },
      onError: async (err) => {
        const msg = err instanceof Error ? err.message : String(err);
        await db
          .update(schema.stages)
          .set({ status: 'error', completedAt: new Date() })
          .where(eq(schema.stages.id, stage.id));
        sendSSE(res, 'error', { message: msg });
        res.end();
      },
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    sendSSE(res, 'error', { message: msg });
    res.end();
  }
});

export default router;

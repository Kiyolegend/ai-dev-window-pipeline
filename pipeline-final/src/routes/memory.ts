import { Router } from 'express';
import { getDb } from '../db/index.js';
import { schema } from '../db/index.js';
import { eq, desc, and } from 'drizzle-orm';
import { searchMemory } from '../services/vector-memory.js';

const router = Router();

router.get('/runs/:runId/memory', async (req, res) => {
  const runId = parseInt(req.params.runId, 10);
  const db = getDb();
  const entries = await db
    .select({
      id: schema.memoryVectors.id,
      artifactType: schema.memoryVectors.artifactType,
      stageName: schema.memoryVectors.stageName,
      filePath: schema.memoryVectors.filePath,
      content: schema.memoryVectors.content,
      chunkIndex: schema.memoryVectors.chunkIndex,
      tokenCount: schema.memoryVectors.tokenCount,
      createdAt: schema.memoryVectors.createdAt,
      retryMeta: schema.memoryVectors.retryMeta,
    })
    .from(schema.memoryVectors)
    .where(eq(schema.memoryVectors.runId, runId))
    .orderBy(desc(schema.memoryVectors.createdAt))
    .limit(200);
  res.json(entries);
});

router.get('/runs/:runId/memory/search', async (req, res) => {
  const runId = parseInt(req.params.runId, 10);
  const query = String(req.query.q ?? '');
  const topK = Math.min(parseInt(String(req.query.k ?? '10'), 10), 30);
  if (!query) { res.status(400).json({ error: 'q param required' }); return; }

  const results = await searchMemory(runId, query, topK);
  res.json(results.map((r) => ({
    id: r.id,
    artifactType: r.artifactType,
    stageName: r.stageName,
    filePath: r.filePath,
    content: r.content,
    score: r.score,
    tokenCount: r.tokenCount,
    createdAt: r.createdAt,
  })));
});

router.get('/runs/:runId/memory/summaries', async (req, res) => {
  const runId = parseInt(req.params.runId, 10);
  const db = getDb();
  const summaries = await db
    .select()
    .from(schema.memorySummaries)
    .where(eq(schema.memorySummaries.runId, runId))
    .orderBy(desc(schema.memorySummaries.createdAt));
  res.json(summaries);
});

router.get('/runs/:runId/analytics', async (req, res) => {
  const runId = parseInt(req.params.runId, 10);
  const db = getDb();
  const analytics = await db
    .select()
    .from(schema.contextAnalytics)
    .where(eq(schema.contextAnalytics.runId, runId))
    .orderBy(desc(schema.contextAnalytics.createdAt));

  const totals = analytics.reduce(
    (acc, r) => ({
      totalRetrieved: acc.totalRetrieved + (r.retrievedCount ?? 0),
      totalTokens: acc.totalTokens + (r.promptTokens ?? 0),
      totalSaved: acc.totalSaved + (r.truncationSaved ?? 0),
      totalMs: acc.totalMs + (r.retrievalMs ?? 0),
    }),
    { totalRetrieved: 0, totalTokens: 0, totalSaved: 0, totalMs: 0 },
  );

  res.json({ stages: analytics, totals });
});

export default router;

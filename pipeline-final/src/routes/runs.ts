import { Router } from 'express';
import { z } from 'zod';
import { getDb } from '../db/index.js';
import { schema } from '../db/index.js';
import { eq, desc } from 'drizzle-orm';
import { buildZip } from '../services/zip-builder.js';
import { buildMarkdownReport } from '../services/zip-builder.js';

const router = Router();

const CreateRunSchema = z.object({
  name: z.string().min(1).max(200),
  description: z.string().min(10),
});

router.get('/runs', async (_req, res) => {
  const db = getDb();
  const runs = await db
    .select()
    .from(schema.runs)
    .orderBy(desc(schema.runs.createdAt));
  res.json(runs);
});

router.post('/runs', async (req, res) => {
  const parsed = CreateRunSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.flatten() });
    return;
  }
  const db = getDb();
  const [run] = await db
    .insert(schema.runs)
    .values({ name: parsed.data.name, description: parsed.data.description })
    .returning();
  res.status(201).json(run);
});

router.get('/runs/:id', async (req, res) => {
  const id = parseInt(req.params.id, 10);
  const db = getDb();
  const [run] = await db.select().from(schema.runs).where(eq(schema.runs.id, id));
  if (!run) { res.status(404).json({ error: 'Not found' }); return; }

  const stages = await db.select().from(schema.stages).where(eq(schema.stages.runId, id));
  res.json({ ...run, stages });
});

router.delete('/runs/:id', async (req, res) => {
  const id = parseInt(req.params.id, 10);
  const db = getDb();
  await db.delete(schema.runs).where(eq(schema.runs.id, id));
  res.json({ ok: true });
});

router.get('/runs/:id/files', async (req, res) => {
  const id = parseInt(req.params.id, 10);
  const db = getDb();
  const files = await db
    .select()
    .from(schema.stageFiles)
    .where(eq(schema.stageFiles.runId, id));
  res.json(files);
});

router.get('/runs/:id/export/zip', async (req, res) => {
  const id = parseInt(req.params.id, 10);
  const buf = await buildZip(id);
  res.setHeader('Content-Type', 'application/zip');
  res.setHeader('Content-Disposition', `attachment; filename="run-${id}.zip"`);
  res.send(buf);
});

router.get('/runs/:id/export/markdown', async (req, res) => {
  const id = parseInt(req.params.id, 10);
  const db = getDb();
  const [run] = await db.select().from(schema.runs).where(eq(schema.runs.id, id));
  if (!run) { res.status(404).json({ error: 'Not found' }); return; }
  const stages = await db.select().from(schema.stages).where(eq(schema.stages.runId, id));
  const md = await buildMarkdownReport(run, stages);
  res.setHeader('Content-Type', 'text/markdown');
  res.setHeader('Content-Disposition', `attachment; filename="run-${id}.md"`);
  res.send(md);
});

export default router;

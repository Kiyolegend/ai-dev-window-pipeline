import { Router } from 'express';
import { z } from 'zod';
import { getDb } from '../db/index.js';
import { schema } from '../db/index.js';

const router = Router();

const urlOrEmpty = z.string().refine(v => v === '' || /^https?:\/\/.+/.test(v), {
  message: 'Must be a valid URL or empty'
}).optional();

const SettingsSchema = z.object({
  apiKey:           z.string().optional(),
  baseUrl:          urlOrEmpty,
  model:            z.string().optional(),
  maxTokens:        z.coerce.number().int().min(256).max(32768).optional(),
  timeoutSeconds:   z.coerce.number().int().min(10).max(600).optional(),
  embeddingModel:   z.string().optional(),
  embeddingBaseUrl: urlOrEmpty,
});

router.get('/settings', async (_req, res) => {
  const db = getDb();
  const rows = await db.select().from(schema.settings);
  const map = Object.fromEntries(rows.map((r) => [r.key, r.value]));
  if (map['apiKey']) map['apiKey'] = '***';
  res.json(map);
});

router.put('/settings', async (req, res) => {
  const parsed = SettingsSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.flatten() });
    return;
  }
  const db = getDb();
  const updates = Object.entries(parsed.data).filter(([, v]) => v !== undefined && v !== '') as [string, string | number][];
  for (const [key, value] of updates) {
    await db
      .insert(schema.settings)
      .values({ key, value: String(value) })
      .onConflictDoUpdate({ target: schema.settings.key, set: { value: String(value) } });
  }
  res.json({ ok: true });
});

export default router;

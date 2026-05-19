import { Router } from 'express';
import { z } from 'zod';
import { getDb } from '../db/index.js';
import { schema } from '../db/index.js';
import { eq, desc, and, isNull } from 'drizzle-orm';
import { streamCompletion } from '../services/ai.js';
import { retrieveRelevantContext, formatContextBlock } from '../services/context-retrieval.js';

const router = Router();

const ChatSchema = z.object({
  message: z.string().min(1).max(8000),
  runId:   z.number().int().optional(),
});

function sendSSE(res: import('express').Response, event: string, data: unknown) {
  res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
}

router.get('/chat', async (req, res) => {
  const runId = req.query.runId ? parseInt(String(req.query.runId), 10) : undefined;
  const db = getDb();
  const msgs = await db
    .select()
    .from(schema.chatMessages)
    .where(runId ? eq(schema.chatMessages.runId, runId) : isNull(schema.chatMessages.runId))
    .orderBy(desc(schema.chatMessages.createdAt))
    .limit(50);
  res.json(msgs.reverse());
});

router.post('/chat', async (req, res) => {
  const parsed = ChatSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.flatten() });
    return;
  }
  const { message, runId } = parsed.data;
  const db = getDb();

  // Save user message
  await db.insert(schema.chatMessages).values({
    runId: runId ?? null,
    role: 'user',
    content: message,
  });

  // Fetch recent context
  const history = await db
    .select()
    .from(schema.chatMessages)
    .where(runId ? eq(schema.chatMessages.runId, runId) : isNull(schema.chatMessages.runId))
    .orderBy(desc(schema.chatMessages.createdAt))
    .limit(20);
  history.reverse();

  // Build system context
  let systemContext = 'You are an expert software engineering assistant embedded in the AI Dev Pipeline tool. Help the user understand, debug, or improve their generated code.';

  if (runId) {
    const ctx = await retrieveRelevantContext(runId, 'chat', message, { tokenBudget: 3000 });
    if (ctx.entries.length > 0) {
      systemContext += '\n\n' + formatContextBlock(ctx);
    }
  }

  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection', 'keep-alive');
  res.flushHeaders();

  let fullReply = '';
  await streamCompletion(
    [
      { role: 'system', content: systemContext },
      ...history.map((m) => ({ role: m.role as 'user' | 'assistant', content: m.content })),
    ],
    {
      onChunk: (t) => {
        fullReply += t;
        sendSSE(res, 'chunk', { text: t });
      },
      onDone: async (full) => {
        await db.insert(schema.chatMessages).values({
          runId: runId ?? null,
          role: 'assistant',
          content: full,
        });
        sendSSE(res, 'done', {});
        res.end();
      },
      onError: (err) => {
        const msg = err instanceof Error ? err.message : String(err);
        sendSSE(res, 'error', { message: msg });
        res.end();
      },
    },
  );
});

router.delete('/chat', async (req, res) => {
  const runId = req.query.runId ? parseInt(String(req.query.runId), 10) : undefined;
  const db = getDb();
  await db
    .delete(schema.chatMessages)
    .where(runId ? eq(schema.chatMessages.runId, runId) : isNull(schema.chatMessages.runId));
  res.json({ ok: true });
});

export default router;

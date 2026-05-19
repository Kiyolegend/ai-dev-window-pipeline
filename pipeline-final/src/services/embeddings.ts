import crypto from 'crypto';
import { getDb } from '../db/index.js';
import { schema } from '../db/index.js';
import { eq } from 'drizzle-orm';
import { getAiConfig, getEmbedding } from './ai.js';
import { logger } from '../lib/logger.js';

function hashText(text: string): string {
  return crypto.createHash('sha256').update(text).digest('hex');
}

/**
 * TF-IDF-style fallback: produce a sparse keyword vector when no embedding
 * provider is available. Returns a 256-dim float array.
 */
export function tfidfFallback(text: string): number[] {
  const tokens = text.toLowerCase().replace(/[^a-z0-9\s]/g, ' ').split(/\s+/).filter(Boolean);
  const freq: Record<string, number> = {};
  for (const t of tokens) freq[t] = (freq[t] ?? 0) + 1;
  const dim = 256;
  const vec = new Array<number>(dim).fill(0);
  for (const [word, count] of Object.entries(freq)) {
    let h = 0;
    for (let i = 0; i < word.length; i++) h = (h * 31 + word.charCodeAt(i)) >>> 0;
    const idx = h % dim;
    vec[idx] += count / tokens.length;
  }
  // L2 normalise
  const norm = Math.sqrt(vec.reduce((s, v) => s + v * v, 0)) || 1;
  return vec.map((v) => v / norm);
}

export function cosineSimilarity(a: number[], b: number[]): number {
  if (a.length !== b.length || a.length === 0) return 0;
  let dot = 0, na = 0, nb = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    na += a[i] * a[i];
    nb += b[i] * b[i];
  }
  return dot / (Math.sqrt(na) * Math.sqrt(nb) || 1);
}

export async function getOrCreateEmbedding(text: string): Promise<number[]> {
  const db = getDb();
  const hash = hashText(text);

  // Check cache first
  const cached = await db
    .select()
    .from(schema.embeddingCache)
    .where(eq(schema.embeddingCache.textHash, hash))
    .limit(1);

  if (cached.length > 0) {
    try {
      return JSON.parse(cached[0].embedding) as number[];
    } catch {
      // cache corrupted — regenerate
    }
  }

  const cfg = await getAiConfig();
  const embedding = await getEmbedding(text, cfg);

  if (embedding) {
    await db
      .insert(schema.embeddingCache)
      .values({
        textHash: hash,
        model: cfg.embeddingModel,
        embedding: JSON.stringify(embedding),
      })
      .onConflictDoNothing();
    return embedding;
  }

  // Fallback to TF-IDF
  logger.debug('Using TF-IDF fallback embedding');
  const fallback = tfidfFallback(text);
  // Cache the fallback too (with model 'tfidf')
  await db
    .insert(schema.embeddingCache)
    .values({
      textHash: hash,
      model: 'tfidf',
      embedding: JSON.stringify(fallback),
    })
    .onConflictDoNothing();
  return fallback;
}

/**
 * Chunk a long text into segments of ~maxTokens each (rough 4-chars-per-token).
 */
export function chunkText(text: string, maxTokens = 512): string[] {
  const maxChars = maxTokens * 4;
  if (text.length <= maxChars) return [text];
  const chunks: string[] = [];
  // Try to split on double newlines first
  const paragraphs = text.split(/\n\n+/);
  let current = '';
  for (const para of paragraphs) {
    if ((current + '\n\n' + para).length > maxChars) {
      if (current) chunks.push(current.trim());
      // If single paragraph is too long, hard split it
      if (para.length > maxChars) {
        for (let i = 0; i < para.length; i += maxChars) {
          chunks.push(para.slice(i, i + maxChars));
        }
        current = '';
      } else {
        current = para;
      }
    } else {
      current = current ? current + '\n\n' + para : para;
    }
  }
  if (current) chunks.push(current.trim());
  return chunks;
}

export function estimateTokens(text: string): number {
  return Math.ceil(text.length / 4);
}

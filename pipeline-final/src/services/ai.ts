import OpenAI from 'openai';
import { getDb } from '../db/index.js';
import { schema } from '../db/index.js';
import { eq } from 'drizzle-orm';
import { logger } from '../lib/logger.js';

export interface AiConfig {
  apiKey: string;
  baseUrl: string;
  model: string;
  maxTokens: number;
  timeoutSeconds: number;
  embeddingModel: string;
  embeddingBaseUrl: string;
}

export async function getAiConfig(): Promise<AiConfig> {
  const db = getDb();
  const rows = await db.select().from(schema.settings);
  const map = Object.fromEntries(rows.map((r) => [r.key, r.value]));

  const apiKey =
    map['apiKey'] ||
    process.env.OPENAI_API_KEY ||
    process.env.GROQ_API_KEY ||
    '';

  return {
    apiKey,
    baseUrl: map['baseUrl'] || process.env.OPENAI_BASE_URL || 'https://api.openai.com/v1',
    model: map['model'] || process.env.AI_MODEL || 'gpt-4o-mini',
    maxTokens: parseInt(map['maxTokens'] ?? '4096', 10),
    timeoutSeconds: parseInt(map['timeoutSeconds'] ?? '120', 10),
    embeddingModel: map['embeddingModel'] || process.env.EMBEDDING_MODEL || 'text-embedding-3-small',
    embeddingBaseUrl: map['embeddingBaseUrl'] || map['baseUrl'] || process.env.OPENAI_BASE_URL || 'https://api.openai.com/v1',
  };
}

export function makeClient(cfg: AiConfig): OpenAI {
  return new OpenAI({
    apiKey: cfg.apiKey,
    baseURL: cfg.baseUrl,
    timeout: cfg.timeoutSeconds * 1000,
  });
}

export interface StreamCallbacks {
  onChunk: (text: string) => void;
  onDone: (fullText: string, tokenCount: number) => void;
  onError: (err: unknown) => void;
}

export async function streamCompletion(
  messages: OpenAI.Chat.ChatCompletionMessageParam[],
  cb: StreamCallbacks,
  overrides: Partial<AiConfig> = {},
): Promise<void> {
  const cfg = { ...(await getAiConfig()), ...overrides };
  if (!cfg.apiKey) {
    cb.onError(new Error('No API key configured. Set one in Settings.'));
    return;
  }
  const client = makeClient(cfg);
  try {
    const stream = await client.chat.completions.create({
      model: cfg.model,
      messages,
      max_tokens: cfg.maxTokens,
      stream: true,
      temperature: 0.7,
    });

    let full = '';
    let tokenCount = 0;
    for await (const chunk of stream) {
      const delta = chunk.choices[0]?.delta?.content ?? '';
      full += delta;
      if (delta) cb.onChunk(delta);
      if (chunk.usage?.completion_tokens) tokenCount = chunk.usage.completion_tokens;
    }
    cb.onDone(full, tokenCount);
  } catch (err) {
    logger.error({ err }, 'streamCompletion error');
    cb.onError(err);
  }
}

export async function getEmbedding(text: string, cfg: AiConfig): Promise<number[] | null> {
  if (!cfg.apiKey) return null;
  try {
    const client = new OpenAI({
      apiKey: cfg.apiKey,
      baseURL: cfg.embeddingBaseUrl,
      timeout: 30_000,
    });
    const res = await client.embeddings.create({
      model: cfg.embeddingModel,
      input: text.slice(0, 8000),
    });
    return res.data[0].embedding;
  } catch (err) {
    logger.warn({ err }, 'Embedding generation failed — using fallback');
    return null;
  }
}

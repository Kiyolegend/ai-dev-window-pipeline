import { getDb } from '../db/index.js';
import { schema } from '../db/index.js';
import { eq, and, desc } from 'drizzle-orm';
import { getOrCreateEmbedding, chunkText, estimateTokens } from './embeddings.js';
import { logger } from '../lib/logger.js';

export type ArtifactType =
  | 'stage_output'
  | 'file'
  | 'api_schema'
  | 'db_schema'
  | 'error'
  | 'reviewer_finding'
  | 'retry_history'
  | 'summary';

export interface MemoryEntry {
  id: number;
  runId: number;
  stageId: number | null;
  artifactType: ArtifactType;
  content: string;
  chunkIndex: number;
  filePath: string | null;
  stageName: string | null;
  embedding: number[] | null;
  tokenCount: number | null;
  createdAt: Date | null;
  retryMeta: { attempt: number; errorHash: string } | null;
}

export interface IndexOptions {
  runId: number;
  stageId?: number;
  stageName?: string;
  artifactType: ArtifactType;
  filePath?: string;
  retryMeta?: { attempt: number; errorHash: string };
  chunkSize?: number;
}

export async function indexContent(content: string, opts: IndexOptions): Promise<void> {
  const db = getDb();
  const chunks = chunkText(content, opts.chunkSize ?? 512);

  for (let i = 0; i < chunks.length; i++) {
    const chunk = chunks[i];
    const embedding = await getOrCreateEmbedding(chunk);

    await db.insert(schema.memoryVectors).values({
      runId: opts.runId,
      stageId: opts.stageId ?? null,
      artifactType: opts.artifactType,
      content: chunk,
      chunkIndex: i,
      filePath: opts.filePath ?? null,
      stageName: opts.stageName ?? null,
      embedding: JSON.stringify(embedding),
      embeddingDim: embedding.length,
      tokenCount: estimateTokens(chunk),
      retryMeta: opts.retryMeta ?? null,
    });
  }
  logger.debug({ runId: opts.runId, artifactType: opts.artifactType, chunks: chunks.length }, 'Indexed content');
}

export async function indexStageOutput(
  runId: number,
  stageId: number,
  stageName: string,
  output: string,
): Promise<void> {
  await indexContent(output, { runId, stageId, stageName, artifactType: 'stage_output' });
}

export async function indexFile(
  runId: number,
  stageId: number,
  stageName: string,
  filePath: string,
  content: string,
): Promise<void> {
  const artifactType: ArtifactType =
    filePath.includes('schema') || filePath.includes('migration') || filePath.includes('drizzle')
      ? 'db_schema'
      : filePath.includes('openapi') || filePath.includes('swagger') || filePath.match(/\.(yaml|yml)$/)
      ? 'api_schema'
      : 'file';

  await indexContent(content, { runId, stageId, stageName, artifactType, filePath });
}

export async function indexError(
  runId: number,
  error: string,
  attempt: number,
): Promise<void> {
  const crypto = await import('crypto');
  const errorHash = crypto.createHash('md5').update(error.slice(0, 200)).digest('hex');
  await indexContent(error, {
    runId,
    artifactType: 'error',
    retryMeta: { attempt, errorHash },
  });
}

export async function getMemoryEntries(runId: number): Promise<MemoryEntry[]> {
  const db = getDb();
  const rows = await db
    .select()
    .from(schema.memoryVectors)
    .where(eq(schema.memoryVectors.runId, runId))
    .orderBy(desc(schema.memoryVectors.createdAt));

  return rows.map((r) => ({
    ...r,
    artifactType: r.artifactType as ArtifactType,
    embedding: r.embedding ? (JSON.parse(r.embedding) as number[]) : null,
    retryMeta: r.retryMeta as { attempt: number; errorHash: string } | null,
  }));
}

export async function searchMemory(
  runId: number,
  query: string,
  topK = 8,
  filter?: { artifactType?: ArtifactType; stageName?: string },
): Promise<Array<MemoryEntry & { score: number }>> {
  const { cosineSimilarity } = await import('./embeddings.js');
  const queryEmbedding = await getOrCreateEmbedding(query);
  const entries = await getMemoryEntries(runId);

  let filtered = entries;
  if (filter?.artifactType) filtered = filtered.filter((e) => e.artifactType === filter.artifactType);
  if (filter?.stageName) filtered = filtered.filter((e) => e.stageName === filter.stageName);

  return filtered
    .map((e) => ({
      ...e,
      score: e.embedding ? cosineSimilarity(queryEmbedding, e.embedding) : 0,
    }))
    .sort((a, b) => b.score - a.score)
    .slice(0, topK);
}

import { searchMemory } from './vector-memory.js';
import { getDb } from '../db/index.js';
import { schema } from '../db/index.js';
import { eq, and, desc } from 'drizzle-orm';
import { estimateTokens } from './embeddings.js';
import { logger } from '../lib/logger.js';

// Stage-specific retrieval hints: what artifact types are most relevant per stage
const STAGE_RETRIEVAL_HINTS: Record<string, { types: string[]; keywords: string[] }> = {
  planner:    { types: ['stage_output', 'summary'], keywords: ['architecture', 'requirements', 'stack'] },
  dbdesigner: { types: ['stage_output', 'db_schema', 'summary'], keywords: ['database', 'schema', 'tables', 'relations'] },
  coder:      { types: ['db_schema', 'api_schema', 'stage_output', 'file'], keywords: ['api', 'endpoints', 'logic', 'schema'] },
  reviewer:   { types: ['file', 'stage_output', 'error'], keywords: ['code', 'implementation', 'issues'] },
  refiner:    { types: ['reviewer_finding', 'file', 'error', 'stage_output'], keywords: ['fix', 'review', 'issues', 'improvements'] },
  security:   { types: ['file', 'api_schema', 'stage_output'], keywords: ['auth', 'routes', 'env', 'dependencies', 'security'] },
  performance:{ types: ['file', 'stage_output', 'db_schema'], keywords: ['queries', 'indexes', 'caching', 'performance'] },
  tester:     { types: ['file', 'api_schema', 'error', 'stage_output'], keywords: ['endpoints', 'functions', 'failures', 'tests'] },
  apidesigner:{ types: ['file', 'stage_output', 'db_schema'], keywords: ['api', 'routes', 'openapi', 'schema'] },
  scaffolder: { types: ['stage_output', 'file', 'api_schema'], keywords: ['package.json', 'tsconfig', 'build', 'dependencies'] },
  frontend:   { types: ['api_schema', 'stage_output', 'file'], keywords: ['components', 'react', 'ui', 'api'] },
  documenter: { types: ['stage_output', 'api_schema', 'db_schema', 'file'], keywords: ['readme', 'docs', 'architecture'] },
  devops:     { types: ['file', 'stage_output'], keywords: ['docker', 'ci', 'deploy', 'scripts'] },
};

export interface RetrievedContext {
  entries: Array<{
    stageName: string | null;
    artifactType: string;
    filePath: string | null;
    content: string;
    score: number;
  }>;
  tokenBudgetUsed: number;
  sources: string[];
  stats: {
    retrieved: number;
    semantic: number;
    recency: number;
    stagePriority: number;
  };
}

export interface RetrievalOptions {
  tokenBudget?: number;
  topK?: number;
  includeRecent?: boolean;
}

/**
 * Core intelligent retrieval: combines semantic search, recency, and
 * stage-priority weighting within a token budget.
 */
export async function retrieveRelevantContext(
  runId: number,
  stageName: string,
  projectDescription: string,
  opts: RetrievalOptions = {},
): Promise<RetrievedContext> {
  const tokenBudget = opts.tokenBudget ?? 6000;
  const topK = opts.topK ?? 16;

  const hint = STAGE_RETRIEVAL_HINTS[stageName.toLowerCase().replace(/[^a-z]/g, '')] ?? {
    types: ['stage_output', 'file'],
    keywords: [],
  };

  const query = [projectDescription, ...hint.keywords].join(' ');

  const t0 = Date.now();
  const results = await searchMemory(runId, query, topK * 2);
  const retrievalMs = Date.now() - t0;

  // Score each result with a hybrid formula:
  // final_score = 0.5*semantic + 0.3*stagePriority + 0.2*recency
  const now = Date.now();

  const scored = results.map((r) => {
    const semanticScore = r.score;
    const stagePriorityScore = hint.types.includes(r.artifactType) ? 1 : 0.3;
    const ageMs = r.createdAt ? now - new Date(r.createdAt).getTime() : 1_000_000;
    const recencyScore = Math.exp(-ageMs / (1000 * 60 * 60)); // decay over hours
    const hybrid =
      0.5 * semanticScore + 0.3 * stagePriorityScore + 0.2 * recencyScore;
    return { ...r, hybrid, stagePriorityScore, recencyScore };
  });

  scored.sort((a, b) => b.hybrid - a.hybrid);

  // Greedily fill token budget
  const selected: typeof scored = [];
  let budgetUsed = 0;
  for (const entry of scored.slice(0, topK)) {
    const tokens = estimateTokens(entry.content);
    if (budgetUsed + tokens > tokenBudget) {
      // Truncate content to fit remaining budget
      const remaining = tokenBudget - budgetUsed;
      if (remaining > 100) {
        const truncated = {
          ...entry,
          content: entry.content.slice(0, remaining * 4) + '\n[...truncated for token budget]',
        };
        selected.push(truncated);
        budgetUsed = tokenBudget;
      }
      break;
    }
    selected.push(entry);
    budgetUsed += tokens;
  }

  const sources = [...new Set(selected.map((e) => e.stageName).filter(Boolean))] as string[];

  logger.debug({
    runId, stageName, retrieved: selected.length, budgetUsed, retrievalMs
  }, 'Context retrieved');

  // Record analytics
  try {
    const db = getDb();
    await db.insert(schema.contextAnalytics).values({
      runId,
      stageName,
      retrievedCount: selected.length,
      promptTokens: budgetUsed,
      truncationSaved: results.length - selected.length,
      retrievalMs,
      hitRate: results.length > 0 ? selected.length / results.length : 0,
    });
  } catch { /* analytics failures are non-fatal */ }

  return {
    entries: selected.map((e) => ({
      stageName: e.stageName,
      artifactType: e.artifactType,
      filePath: e.filePath,
      content: e.content,
      score: e.score,
    })),
    tokenBudgetUsed: budgetUsed,
    sources,
    stats: {
      retrieved: selected.length,
      semantic: selected.filter((e) => e.score > 0.7).length,
      recency: selected.filter((e) => e.recencyScore > 0.5).length,
      stagePriority: selected.filter((e) => e.stagePriorityScore > 0.8).length,
    },
  };
}

/**
 * Format retrieved context into a structured prompt block.
 */
export function formatContextBlock(ctx: RetrievedContext): string {
  if (ctx.entries.length === 0) return '';

  const lines: string[] = ['## RELEVANT PROJECT MEMORY\n'];
  for (const e of ctx.entries) {
    const header = [
      e.stageName ? `[${e.stageName}]` : '',
      e.filePath ? `<${e.filePath}>` : '',
      `(${e.artifactType})`,
    ]
      .filter(Boolean)
      .join(' ');
    lines.push(`### ${header}`);
    lines.push(e.content.trim());
    lines.push('');
  }

  lines.push(`_Sources: ${ctx.sources.join(', ')} | Tokens used: ${ctx.tokenBudgetUsed}_\n`);
  return lines.join('\n');
}

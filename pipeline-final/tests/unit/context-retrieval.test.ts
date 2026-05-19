import { formatContextBlock } from '../../src/services/context-retrieval.js';
import type { RetrievedContext } from '../../src/services/context-retrieval.js';

describe('formatContextBlock', () => {
  it('returns empty string when no entries', () => {
    const ctx: RetrievedContext = {
      entries: [], tokenBudgetUsed: 0, sources: [],
      stats: { retrieved: 0, semantic: 0, recency: 0, stagePriority: 0 },
    };
    expect(formatContextBlock(ctx)).toBe('');
  });

  it('includes stage name and artifact type in header', () => {
    const ctx: RetrievedContext = {
      entries: [{
        stageName: 'planner', artifactType: 'stage_output',
        filePath: null, content: 'architecture decision', score: 0.9,
      }],
      tokenBudgetUsed: 100, sources: ['planner'],
      stats: { retrieved: 1, semantic: 1, recency: 0, stagePriority: 1 },
    };
    const block = formatContextBlock(ctx);
    expect(block).toContain('planner');
    expect(block).toContain('stage_output');
    expect(block).toContain('architecture decision');
  });

  it('includes file path when present', () => {
    const ctx: RetrievedContext = {
      entries: [{
        stageName: 'coder', artifactType: 'file',
        filePath: 'src/routes/users.ts', content: 'router code', score: 0.8,
      }],
      tokenBudgetUsed: 50, sources: ['coder'],
      stats: { retrieved: 1, semantic: 1, recency: 0, stagePriority: 1 },
    };
    const block = formatContextBlock(ctx);
    expect(block).toContain('src/routes/users.ts');
  });

  it('shows token budget used in footer', () => {
    const ctx: RetrievedContext = {
      entries: [{
        stageName: null, artifactType: 'error',
        filePath: null, content: 'build error', score: 0.7,
      }],
      tokenBudgetUsed: 42, sources: [],
      stats: { retrieved: 1, semantic: 0, recency: 0, stagePriority: 0 },
    };
    const block = formatContextBlock(ctx);
    expect(block).toContain('42');
  });

  it('handles multiple entries', () => {
    const ctx: RetrievedContext = {
      entries: [
        { stageName: 'dbdesigner', artifactType: 'db_schema', filePath: 'schema.ts', content: 'db', score: 0.9 },
        { stageName: 'coder', artifactType: 'file', filePath: 'api.ts', content: 'api', score: 0.8 },
      ],
      tokenBudgetUsed: 200, sources: ['dbdesigner', 'coder'],
      stats: { retrieved: 2, semantic: 2, recency: 0, stagePriority: 2 },
    };
    const block = formatContextBlock(ctx);
    expect(block).toContain('dbdesigner');
    expect(block).toContain('coder');
  });
});

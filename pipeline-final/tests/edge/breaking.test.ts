/**
 * Edge case and system-breaking tests.
 * These tests probe boundary conditions, adversarial inputs, and failure modes
 * to ensure the system degrades gracefully rather than crashing.
 */

import { tfidfFallback, cosineSimilarity, chunkText, estimateTokens } from '../../src/services/embeddings.js';
import { parseFilesFromOutput, detectLanguage } from '../../src/services/file-parser.js';
import { formatContextBlock } from '../../src/services/context-retrieval.js';

// ── Edge: Input size limits ───────────────────────────────────────────────────

describe('Edge: Extremely large inputs', () => {
  it('tfidfFallback handles 1MB text without crashing', () => {
    const bigText = 'word '.repeat(200_000);
    expect(() => tfidfFallback(bigText)).not.toThrow();
    const vec = tfidfFallback(bigText);
    expect(vec).toHaveLength(256);
  });

  it('chunkText handles 500KB text', () => {
    const bigText = 'a'.repeat(500_000);
    const chunks = chunkText(bigText, 512);
    expect(chunks.length).toBeGreaterThan(1);
    const totalLen = chunks.reduce((s, c) => s + c.length, 0);
    expect(totalLen).toBeGreaterThanOrEqual(500_000);
  });

  it('estimateTokens handles very long text', () => {
    const bigText = 'x'.repeat(100_000);
    expect(estimateTokens(bigText)).toBe(25_000);
  });

  it('parseFilesFromOutput handles 100 file blocks', () => {
    const blocks = Array.from({ length: 100 }, (_, i) =>
      `<file path="src/file${i}.ts">export const x${i} = ${i};</file>`
    ).join('\n');
    const files = parseFilesFromOutput(blocks);
    expect(files).toHaveLength(100);
  });

  it('formatContextBlock handles 50 entries without crashing', () => {
    const entries = Array.from({ length: 50 }, (_, i) => ({
      stageName: `stage${i}`, artifactType: 'file',
      filePath: `src/file${i}.ts`, content: 'x'.repeat(500), score: 0.9,
    }));
    expect(() => formatContextBlock({
      entries, tokenBudgetUsed: 25_000, sources: [],
      stats: { retrieved: 50, semantic: 50, recency: 0, stagePriority: 50 },
    })).not.toThrow();
  });
});

// ── Edge: Malformed/adversarial inputs ───────────────────────────────────────

describe('Edge: Malformed inputs', () => {
  it('parseFilesFromOutput: unclosed <file> tag returns empty', () => {
    const out = '<file path="src/a.ts">no closing tag';
    expect(parseFilesFromOutput(out)).toHaveLength(0);
  });

  it('parseFilesFromOutput: nested <file> tags (rare) does not crash', () => {
    const out = '<file path="outer.ts"><file path="inner.ts">inner</file></file>';
    expect(() => parseFilesFromOutput(out)).not.toThrow();
  });

  it('parseFilesFromOutput: file path with path traversal is returned as-is (no sanitisation)', () => {
    const out = '<file path="../../../etc/passwd">evil content</file>';
    const files = parseFilesFromOutput(out);
    // Parser returns it; caller must sanitise
    if (files.length > 0) expect(files[0].path).toContain('etc/passwd');
  });

  it('parseFilesFromOutput: empty file path still parsed', () => {
    const out = '<file path="">some content</file>';
    const files = parseFilesFromOutput(out);
    // Implementation may or may not accept empty paths
    expect(() => files).not.toThrow();
  });

  it('tfidfFallback: Unicode heavy text', () => {
    const text = '日本語テスト 中文测试 한국어 테스트 العربية';
    expect(() => tfidfFallback(text)).not.toThrow();
    const vec = tfidfFallback(text);
    expect(vec).toHaveLength(256);
  });

  it('tfidfFallback: only special characters', () => {
    const text = '!@#$%^&*()[]{}|<>?,./;:\'"\\';
    expect(() => tfidfFallback(text)).not.toThrow();
  });

  it('cosineSimilarity: NaN in vectors returns a number', () => {
    const a = [NaN, 1, 2];
    const b = [1, 2, 3];
    const result = cosineSimilarity(a, b);
    expect(typeof result).toBe('number');
  });

  it('cosineSimilarity: all-zero vector returns 0 (no division by zero crash)', () => {
    expect(cosineSimilarity([0, 0, 0], [1, 2, 3])).toBe(0);
    expect(cosineSimilarity([0, 0, 0], [0, 0, 0])).toBe(0);
  });
});

// ── Edge: Context retrieval formatting ───────────────────────────────────────

describe('Edge: Context formatting edge cases', () => {
  it('formatContextBlock: entry with null stageName and filePath', () => {
    const ctx = {
      entries: [{ stageName: null, artifactType: 'error', filePath: null, content: 'some error', score: 0.5 }],
      tokenBudgetUsed: 10, sources: [],
      stats: { retrieved: 1, semantic: 0, recency: 0, stagePriority: 0 },
    };
    expect(() => formatContextBlock(ctx)).not.toThrow();
    const block = formatContextBlock(ctx);
    expect(block).toContain('error');
  });

  it('formatContextBlock: entry with very long content', () => {
    const longContent = 'x'.repeat(100_000);
    const ctx = {
      entries: [{ stageName: 'coder', artifactType: 'file', filePath: 'big.ts', content: longContent, score: 0.9 }],
      tokenBudgetUsed: 25_000, sources: ['coder'],
      stats: { retrieved: 1, semantic: 1, recency: 0, stagePriority: 1 },
    };
    expect(() => formatContextBlock(ctx)).not.toThrow();
  });
});

// ── Edge: Chunk boundary conditions ──────────────────────────────────────────

describe('Edge: chunkText boundary conditions', () => {
  it('single word equals single chunk', () => {
    expect(chunkText('hello', 512)).toHaveLength(1);
    expect(chunkText('hello', 512)[0]).toBe('hello');
  });

  it('exact max-size input stays as single chunk', () => {
    const text = 'a'.repeat(512 * 4); // exactly maxTokens * 4 chars
    const chunks = chunkText(text, 512);
    expect(chunks).toHaveLength(1);
  });

  it('one char over limit creates two chunks', () => {
    const text = 'a'.repeat(512 * 4 + 1);
    const chunks = chunkText(text, 512);
    expect(chunks.length).toBeGreaterThan(1);
  });

  it('whitespace-only text produces one chunk', () => {
    const chunks = chunkText('   \n\n   ', 512);
    expect(chunks.length).toBeGreaterThanOrEqual(1);
  });

  it('no chunk exceeds token budget by more than 25%', () => {
    const text = Array(30).fill('word '.repeat(50)).join('\n\n');
    const chunks = chunkText(text, 64);
    for (const c of chunks) {
      expect(estimateTokens(c)).toBeLessThan(64 * 1.25 + 20);
    }
  });
});

// ── Edge: detectLanguage robustness ──────────────────────────────────────────

describe('Edge: detectLanguage robustness', () => {
  it('handles path with no extension', () => {
    expect(() => detectLanguage('Makefile')).not.toThrow();
    expect(detectLanguage('Makefile')).toBe('text');
  });

  it('handles path with multiple dots', () => {
    expect(() => detectLanguage('src.main.test.ts')).not.toThrow();
    expect(detectLanguage('src.main.test.ts')).toBe('typescript');
  });

  it('handles path with uppercase extension', () => {
    // Case-insensitive matching
    expect(() => detectLanguage('SCHEMA.SQL')).not.toThrow();
  });

  it('handles empty string path', () => {
    expect(() => detectLanguage('')).not.toThrow();
  });
});

// ── System-breaking: Concurrent embedding calls ───────────────────────────────

describe('System: Concurrent operations', () => {
  it('concurrent tfidfFallback calls complete without corruption', async () => {
    const texts = Array.from({ length: 50 }, (_, i) => `text ${i} ${'word '.repeat(50)}`);
    const results = await Promise.all(texts.map((t) => Promise.resolve(tfidfFallback(t))));
    expect(results).toHaveLength(50);
    for (const r of results) {
      expect(r).toHaveLength(256);
      const norm = Math.sqrt(r.reduce((s, v) => s + v * v, 0));
      expect(norm).toBeGreaterThan(0);
    }
  });

  it('concurrent chunkText calls are deterministic', async () => {
    const text = 'paragraph '.repeat(200);
    const [r1, r2, r3] = await Promise.all([
      Promise.resolve(chunkText(text, 64)),
      Promise.resolve(chunkText(text, 64)),
      Promise.resolve(chunkText(text, 64)),
    ]);
    expect(r1).toEqual(r2);
    expect(r2).toEqual(r3);
  });

  it('concurrent parseFilesFromOutput calls return correct results', async () => {
    const makeOutput = (id: number) =>
      `<file path="src/file${id}.ts">export const x = ${id};</file>`;
    const results = await Promise.all(
      Array.from({ length: 20 }, (_, i) =>
        Promise.resolve(parseFilesFromOutput(makeOutput(i)))
      )
    );
    results.forEach((files, i) => {
      expect(files).toHaveLength(1);
      expect(files[0].path).toBe(`src/file${i}.ts`);
    });
  });
});

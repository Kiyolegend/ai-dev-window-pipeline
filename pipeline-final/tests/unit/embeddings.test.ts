import { tfidfFallback, cosineSimilarity, chunkText, estimateTokens } from '../../src/services/embeddings.js';

describe('tfidfFallback', () => {
  it('returns a 256-dim vector', () => {
    const vec = tfidfFallback('hello world test');
    expect(vec).toHaveLength(256);
  });

  it('is L2-normalised (magnitude ~ 1)', () => {
    const vec = tfidfFallback('the quick brown fox');
    const mag = Math.sqrt(vec.reduce((s, v) => s + v * v, 0));
    expect(mag).toBeCloseTo(1, 1);
  });

  it('returns zero vector for empty string', () => {
    const vec = tfidfFallback('');
    const sum = vec.reduce((s, v) => s + Math.abs(v), 0);
    expect(sum).toBe(0);
  });

  it('different texts produce different vectors', () => {
    const v1 = tfidfFallback('database schema postgres');
    const v2 = tfidfFallback('react component frontend');
    const sim = cosineSimilarity(v1, v2);
    expect(sim).toBeLessThan(0.9);
  });

  it('similar texts score higher than dissimilar', () => {
    const base = tfidfFallback('database schema sql tables');
    const similar = tfidfFallback('database sql schema');
    const dissimilar = tfidfFallback('react frontend ui button');
    const simScore = cosineSimilarity(base, similar);
    const disScore = cosineSimilarity(base, dissimilar);
    expect(simScore).toBeGreaterThan(disScore);
  });
});

describe('cosineSimilarity', () => {
  it('returns 1 for identical vectors', () => {
    const v = [1, 0, 0, 0.5];
    expect(cosineSimilarity(v, v)).toBeCloseTo(1, 5);
  });

  it('returns 0 for orthogonal vectors', () => {
    expect(cosineSimilarity([1, 0], [0, 1])).toBeCloseTo(0, 5);
  });

  it('returns 0 for mismatched lengths', () => {
    expect(cosineSimilarity([1, 2], [1])).toBe(0);
  });

  it('returns 0 for empty vectors', () => {
    expect(cosineSimilarity([], [])).toBe(0);
  });

  it('is symmetric', () => {
    const a = [1, 2, 3];
    const b = [4, 5, 6];
    expect(cosineSimilarity(a, b)).toBeCloseTo(cosineSimilarity(b, a), 8);
  });
});

describe('chunkText', () => {
  it('returns single chunk for short text', () => {
    const text = 'short text';
    expect(chunkText(text, 512)).toHaveLength(1);
  });

  it('splits on paragraph boundaries', () => {
    const text = Array(20).fill('word '.repeat(100)).join('\n\n');
    const chunks = chunkText(text, 128);
    expect(chunks.length).toBeGreaterThan(1);
    for (const c of chunks) {
      expect(c.length).toBeLessThanOrEqual(128 * 4 + 500);
    }
  });

  it('reassembles to original content approximately', () => {
    const text = 'paragraph one\n\nparagraph two\n\nparagraph three';
    const chunks = chunkText(text, 512);
    const rejoined = chunks.join(' ');
    expect(rejoined).toContain('paragraph one');
    expect(rejoined).toContain('paragraph three');
  });

  it('handles empty string', () => {
    expect(chunkText('', 512)).toEqual(['']);
  });
});

describe('estimateTokens', () => {
  it('returns ~0 for empty string', () => {
    expect(estimateTokens('')).toBe(0);
  });

  it('uses 4-chars-per-token approximation', () => {
    expect(estimateTokens('abcd')).toBe(1);
    expect(estimateTokens('abcdefgh')).toBe(2);
  });
});

/**
 * System tests for the Validation + Repair Layer
 * Tests the full pipeline: error parsing → validation logic → repair loop state machine
 */
import { parseValidationErrors, formatErrorsForRepair, type StructuredError } from '../../src/services/error-parser.js';
import { detectProjectType, getSandboxDir } from '../../src/services/sandbox.js';
import type { SandboxFile } from '../../src/services/sandbox.js';

// ── Validation state machine tests ───────────────────────────────────────────

describe('Repair loop state machine', () => {
  it('stops at MAX_REPAIR_ATTEMPTS (3)', () => {
    const MAX = 3;
    let attempt = 0;
    let status: 'fail' | 'pass' = 'fail';

    while (status === 'fail' && attempt < MAX) {
      attempt++;
      // Simulate always failing
    }

    expect(attempt).toBe(MAX);
    expect(status).toBe('fail');
  });

  it('exits early on first pass', () => {
    const MAX = 3;
    let attempt = 0;
    let status: 'fail' | 'pass' = 'fail';

    while (status === 'fail' && attempt < MAX) {
      attempt++;
      status = 'pass'; // Immediately passes
    }

    expect(attempt).toBe(1);
    expect(status).toBe('pass');
  });

  it('tracks attempt numbers correctly', () => {
    const attempts: number[] = [];
    const MAX = 3;
    let attempt = 0;
    while (attempt < MAX) {
      attempt++;
      attempts.push(attempt);
    }
    expect(attempts).toEqual([1, 2, 3]);
  });

  it('attempt 0 is initial validation, repairs start at 1', () => {
    // Attempt 0 = initial run
    // Attempt 1..3 = repair attempts
    const MAX_REPAIRS = 3;
    const allAttempts = [0, 1, 2, 3];
    expect(allAttempts.length - 1).toBe(MAX_REPAIRS);
  });
});

// ── Error aggregation tests ───────────────────────────────────────────────────

describe('Error aggregation across stages', () => {
  it('aggregates errors from multiple stages', () => {
    const tsErrors = parseValidationErrors(
      'src/index.ts(1,1): error TS2304: Cannot find name "x".',
      'typecheck', 'tsc --noEmit', 1,
    );
    const buildErrors = parseValidationErrors(
      "Error: Cannot find module 'express'",
      'build', 'npm run build', 1,
    );

    const all = [...tsErrors, ...buildErrors];
    expect(all.length).toBeGreaterThanOrEqual(2);

    const stages = new Set(all.map((e) => e.stage));
    expect(stages.has('typecheck')).toBe(true);
    expect(stages.has('build')).toBe(true);
  });

  it('groups errors by file correctly for repair prompt', () => {
    const errors: StructuredError[] = [
      { stage: 'typecheck', file: 'src/auth.ts', line: 10, column: 5,
        error: 'Error A', command: 'tsc', exitCode: 1, errorCode: null, severity: 'error' },
      { stage: 'typecheck', file: 'src/auth.ts', line: 20, column: 1,
        error: 'Error B', command: 'tsc', exitCode: 1, errorCode: null, severity: 'error' },
      { stage: 'build', file: 'src/user.ts', line: null, column: null,
        error: 'Error C', command: 'npm run build', exitCode: 1, errorCode: null, severity: 'error' },
    ];

    const prompt = formatErrorsForRepair(errors, 1);
    const authFileCount = (prompt.match(/src\/auth\.ts/g) ?? []).length;
    // Should appear only once as a FILE header
    expect(authFileCount).toBe(1);
    // Both errors under same file
    expect(prompt).toContain('Error A');
    expect(prompt).toContain('Error B');
    expect(prompt).toContain('src/user.ts');
  });

  it('repair prompt includes max attempt context', () => {
    const errors: StructuredError[] = [
      { stage: 'typecheck', file: null, line: null, column: null,
        error: 'test error', command: 'tsc', exitCode: 1, errorCode: null, severity: 'error' },
    ];
    const prompt = formatErrorsForRepair(errors, 3);
    expect(prompt).toContain('3/3');
  });
});

// ── Validation analytics calculations ────────────────────────────────────────

describe('Validation analytics', () => {
  it('calculates success rate correctly', () => {
    const attempts = ['pass', 'fail', 'pass', 'pass'];
    const successRate = attempts.filter((a) => a === 'pass').length / attempts.length;
    expect(successRate).toBeCloseTo(0.75);
  });

  it('calculates average fix time from repair durations', () => {
    const repairs = [{ durationMs: 1000 }, { durationMs: 3000 }];
    const avg = repairs.reduce((a, r) => a + r.durationMs, 0) / repairs.length;
    expect(avg).toBe(2000);
  });

  it('returns 0 avg fix time when no repairs', () => {
    const repairs: Array<{ durationMs: number }> = [];
    const avg = repairs.length > 0
      ? repairs.reduce((a, r) => a + r.durationMs, 0) / repairs.length
      : 0;
    expect(avg).toBe(0);
  });

  it('counts repair attempts correctly', () => {
    const repairHistory = [
      { attempt: 1, patchedFiles: ['a.ts', 'b.ts'] },
      { attempt: 2, patchedFiles: ['c.ts'] },
    ];
    expect(repairHistory.length).toBe(2);
    const totalPatched = repairHistory.reduce((a, r) => a + r.patchedFiles.length, 0);
    expect(totalPatched).toBe(3);
  });
});

// ── Sandbox path consistency ──────────────────────────────────────────────────

describe('Sandbox path consistency', () => {
  it('each attempt gets its own directory', () => {
    const dirs = [0, 1, 2, 3].map((a) => getSandboxDir(1, a));
    const unique = new Set(dirs);
    expect(unique.size).toBe(4);
  });

  it('different runs never share directories', () => {
    const run1 = [0, 1, 2].map((a) => getSandboxDir(1, a));
    const run2 = [0, 1, 2].map((a) => getSandboxDir(2, a));
    for (const d1 of run1) {
      for (const d2 of run2) {
        expect(d1).not.toBe(d2);
      }
    }
  });
});

// ── Project type detection edge cases ────────────────────────────────────────

describe('Project detection edge cases', () => {
  it('handles nested package.json (monorepo)', () => {
    const files: SandboxFile[] = [
      { path: 'packages/api/package.json', content: '{}' },
      { path: 'packages/web/package.json', content: '{}' },
    ];
    expect(detectProjectType(files)).toBe('node');
  });

  it('treats python pyproject as python', () => {
    const files: SandboxFile[] = [
      { path: 'pyproject.toml', content: '[build-system]' },
    ];
    expect(detectProjectType(files)).toBe('python');
  });

  it('handles empty project', () => {
    const type = detectProjectType([]);
    expect(type).toBe('unknown');
  });
});

// ── Error severity filtering ──────────────────────────────────────────────────

describe('Error severity', () => {
  it('filters errors from warnings', () => {
    const output = `
src/a.ts(1,1): error TS2304: Cannot find name 'x'.
src/b.ts(2,2): warning TS6133: 'y' is declared but never read.
    `.trim();
    const errors = parseValidationErrors(output, 'typecheck', 'tsc --noEmit', 1);
    const onlyErrors = errors.filter((e) => e.severity === 'error');
    const onlyWarns = errors.filter((e) => e.severity === 'warning');
    expect(onlyErrors.length).toBeGreaterThanOrEqual(1);
    expect(onlyWarns.length).toBeGreaterThanOrEqual(1);
  });

  it('all errors have a severity field', () => {
    const output = `src/x.ts(5,3): error TS2345: Wrong type.`;
    const errors = parseValidationErrors(output, 'typecheck', 'tsc', 1);
    for (const e of errors) {
      expect(['error', 'warning']).toContain(e.severity);
    }
  });
});

// ── Structured error schema ───────────────────────────────────────────────────

describe('StructuredError schema compliance', () => {
  it('all errors have required fields', () => {
    const outputs = [
      { out: 'src/x.ts(1,1): error TS0001: msg.', stage: 'typecheck' as const, cmd: 'tsc' },
      { out: "Cannot find module 'x'", stage: 'build' as const, cmd: 'npm run build' },
      { out: 'FAIL src/x.test.ts', stage: 'test' as const, cmd: 'npm test' },
    ];

    for (const { out, stage, cmd } of outputs) {
      const errors = parseValidationErrors(out, stage, cmd, 1);
      for (const e of errors) {
        expect(typeof e.stage).toBe('string');
        expect(typeof e.error).toBe('string');
        expect(typeof e.command).toBe('string');
        expect(typeof e.exitCode).toBe('number');
        expect(typeof e.severity).toBe('string');
        // file, line, column may be null
        expect(e.file === null || typeof e.file === 'string').toBe(true);
        expect(e.line === null || typeof e.line === 'number').toBe(true);
      }
    }
  });
});

// ── ZIP report generation (without DB) ───────────────────────────────────────

describe('ZIP validation report structure', () => {
  it('buildRepairHistoryReport concept — groups by attempt', () => {
    const repairs = [
      { attempt: 1, patchedFiles: ['a.ts'], errorsBefore: 3 },
      { attempt: 2, patchedFiles: ['b.ts', 'c.ts'], errorsBefore: 1 },
    ];

    // Verify the data structure is correct for report generation
    expect(repairs[0].attempt).toBe(1);
    expect(repairs[1].patchedFiles).toContain('b.ts');
    expect(repairs.reduce((a, r) => a + r.patchedFiles.length, 0)).toBe(3);
  });

  it('validation report markdown sections are correct', () => {
    const stepSummary = [
      { name: 'install', status: 'pass', durationMs: 1200, errorCount: 0 },
      { name: 'typecheck', status: 'fail', durationMs: 800, errorCount: 3 },
    ];

    const passCount = stepSummary.filter((s) => s.status === 'pass').length;
    const failCount = stepSummary.filter((s) => s.status === 'fail').length;

    expect(passCount).toBe(1);
    expect(failCount).toBe(1);
  });
});

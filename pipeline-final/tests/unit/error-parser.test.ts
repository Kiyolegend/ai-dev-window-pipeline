/**
 * Unit tests for the Structured Error Parser
 */
import {
  parseValidationErrors,
  formatErrorsForRepair,
  type StructuredError,
} from '../../src/services/error-parser.js';

describe('parseValidationErrors — TypeScript (typecheck)', () => {
  const tsOutput = `
src/services/auth.ts(42,15): error TS2345: Argument of type 'string' is not assignable to parameter of type 'number'.
src/routes/user.ts(18,3): error TS2304: Cannot find name 'bcrypt'.
src/db/schema.ts(5,1): warning TS6133: 'unused' is declared but its value is never read.
  `.trim();

  it('parses TypeScript errors with file, line, column', () => {
    const errors = parseValidationErrors(tsOutput, 'typecheck', 'tsc --noEmit', 1);
    const errs = errors.filter((e) => e.severity === 'error');
    expect(errs.length).toBeGreaterThanOrEqual(2);
  });

  it('extracts file path correctly', () => {
    const errors = parseValidationErrors(tsOutput, 'typecheck', 'tsc --noEmit', 1);
    const authErr = errors.find((e) => e.file?.includes('auth.ts'));
    expect(authErr).toBeDefined();
    expect(authErr!.file).toBe('src/services/auth.ts');
  });

  it('extracts line number', () => {
    const errors = parseValidationErrors(tsOutput, 'typecheck', 'tsc --noEmit', 1);
    const authErr = errors.find((e) => e.file?.includes('auth.ts'));
    expect(authErr!.line).toBe(42);
  });

  it('extracts column number', () => {
    const errors = parseValidationErrors(tsOutput, 'typecheck', 'tsc --noEmit', 1);
    const authErr = errors.find((e) => e.file?.includes('auth.ts'));
    expect(authErr!.column).toBe(15);
  });

  it('sets error code (TS2345)', () => {
    const errors = parseValidationErrors(tsOutput, 'typecheck', 'tsc --noEmit', 1);
    const authErr = errors.find((e) => e.file?.includes('auth.ts'));
    expect(authErr!.errorCode).toBe('TS2345');
  });

  it('parses warning severity', () => {
    const errors = parseValidationErrors(tsOutput, 'typecheck', 'tsc --noEmit', 1);
    const warn = errors.find((e) => e.severity === 'warning');
    expect(warn).toBeDefined();
  });

  it('sets stage to typecheck', () => {
    const errors = parseValidationErrors(tsOutput, 'typecheck', 'tsc --noEmit', 1);
    expect(errors.every((e) => e.stage === 'typecheck')).toBe(true);
  });

  it('stores the command that failed', () => {
    const errors = parseValidationErrors(tsOutput, 'typecheck', 'tsc --noEmit', 1);
    expect(errors.every((e) => e.command === 'tsc --noEmit')).toBe(true);
  });
});

describe('parseValidationErrors — ESLint (lint)', () => {
  const eslintOutput = `
/home/user/project/src/api.ts:25:5: error  'req' is defined but never used  no-unused-vars
/home/user/project/src/api.ts:30:10: warning  Unexpected console statement  no-console
  `.trim();

  it('parses ESLint inline errors', () => {
    const errors = parseValidationErrors(eslintOutput, 'lint', 'eslint .', 1);
    expect(errors.length).toBeGreaterThanOrEqual(1);
  });

  it('extracts file, line, column for lint errors', () => {
    const errors = parseValidationErrors(eslintOutput, 'lint', 'eslint .', 1);
    const e = errors[0];
    expect(e.line).toBeGreaterThan(0);
    expect(e.column).toBeGreaterThan(0);
  });

  it('sets stage to lint', () => {
    const errors = parseValidationErrors(eslintOutput, 'lint', 'eslint .', 1);
    if (errors.length > 0) expect(errors[0].stage).toBe('lint');
  });
});

describe('parseValidationErrors — Build errors', () => {
  it('detects missing module', () => {
    const output = `Error: Cannot find module 'bcrypt'\n    at Function.Module._resolveFilename`;
    const errors = parseValidationErrors(output, 'build', 'npm run build', 1);
    const err = errors.find((e) => e.errorCode === 'MODULE_NOT_FOUND');
    expect(err).toBeDefined();
    expect(err!.error).toContain('bcrypt');
  });

  it('detects syntax error', () => {
    const output = `SyntaxError: Unexpected token '}' at line 42`;
    const errors = parseValidationErrors(output, 'build', 'npm run build', 1);
    const err = errors.find((e) => e.errorCode === 'SYNTAX_ERROR');
    expect(err).toBeDefined();
  });

  it('stores exit code', () => {
    const errors = parseValidationErrors('error: build failed', 'build', 'npm run build', 2);
    expect(errors.every((e) => e.exitCode === 2)).toBe(true);
  });
});

describe('parseValidationErrors — Test failures', () => {
  const jestOutput = `
FAIL src/services/auth.test.ts
  ● Auth › should hash password

    expect(received).toBe(expected)
    Expected: true
    Received: false

Tests: 1 failed, 5 passed
  `.trim();

  it('detects failing test file', () => {
    const errors = parseValidationErrors(jestOutput, 'test', 'npm test', 1);
    const fileErr = errors.find((e) => e.file?.includes('auth.test.ts'));
    expect(fileErr).toBeDefined();
  });

  it('sets stage to test', () => {
    const errors = parseValidationErrors(jestOutput, 'test', 'npm test', 1);
    if (errors.length > 0) expect(errors[0].stage).toBe('test');
  });
});

describe('parseValidationErrors — Runtime errors', () => {
  it('detects port in use', () => {
    const output = `Error: listen EADDRINUSE: address already in use :::3000`;
    const errors = parseValidationErrors(output, 'runtime', 'node dist/index.js', 1);
    const err = errors.find((e) => e.errorCode === 'EADDRINUSE');
    expect(err).toBeDefined();
    expect(err!.error).toContain('3000');
  });

  it('detects permission denied', () => {
    const output = `Error: EACCES: permission denied, open '/etc/hosts'`;
    const errors = parseValidationErrors(output, 'runtime', 'node dist/index.js', 1);
    const err = errors.find((e) => e.errorCode === 'EACCES');
    expect(err).toBeDefined();
  });
});

describe('parseValidationErrors — Generic fallback', () => {
  it('creates a generic error when nothing matches but exit code is non-zero', () => {
    const errors = parseValidationErrors('Something went terribly wrong', 'build', 'npm run build', 1);
    expect(errors.length).toBeGreaterThan(0);
  });

  it('returns no errors when exit code is 0', () => {
    const errors = parseValidationErrors('Build succeeded!', 'build', 'npm run build', 0);
    expect(errors.length).toBe(0);
  });
});

describe('parseValidationErrors — Deduplication', () => {
  it('deduplicates identical errors', () => {
    const output = `src/index.ts(1,1): error TS2304: Cannot find name 'x'.
src/index.ts(1,1): error TS2304: Cannot find name 'x'.
src/index.ts(1,1): error TS2304: Cannot find name 'x'.`;
    const errors = parseValidationErrors(output, 'typecheck', 'tsc --noEmit', 1);
    const dupes = errors.filter((e) => e.error.includes("Cannot find name 'x'"));
    expect(dupes.length).toBe(1);
  });
});

describe('formatErrorsForRepair', () => {
  const sampleErrors: StructuredError[] = [
    { stage: 'typecheck', file: 'src/auth.ts', line: 10, column: 5,
      error: "Cannot find name 'hash'", command: 'tsc --noEmit', exitCode: 1,
      errorCode: 'TS2304', severity: 'error' },
    { stage: 'build', file: null, line: null, column: null,
      error: "Cannot find module 'bcrypt'", command: 'npm run build', exitCode: 1,
      errorCode: 'MODULE_NOT_FOUND', severity: 'error' },
  ];

  it('includes attempt number in header', () => {
    const prompt = formatErrorsForRepair(sampleErrors, 2);
    expect(prompt).toContain('attempt 2');
  });

  it('includes total error count', () => {
    const prompt = formatErrorsForRepair(sampleErrors, 1);
    expect(prompt).toContain('Total errors: 2');
  });

  it('groups errors by file', () => {
    const prompt = formatErrorsForRepair(sampleErrors, 1);
    expect(prompt).toContain('FILE: src/auth.ts');
  });

  it('includes error message text', () => {
    const prompt = formatErrorsForRepair(sampleErrors, 1);
    expect(prompt).toContain("Cannot find name 'hash'");
    expect(prompt).toContain("Cannot find module 'bcrypt'");
  });

  it('includes error code when present', () => {
    const prompt = formatErrorsForRepair(sampleErrors, 1);
    expect(prompt).toContain('TS2304');
  });

  it('handles empty error list gracefully', () => {
    const prompt = formatErrorsForRepair([], 1);
    expect(prompt).toContain('Total errors: 0');
  });
});

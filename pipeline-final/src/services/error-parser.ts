/**
 * Structured Error Parser
 * Converts raw validation output into machine-readable error objects
 * that can be stored in the database, indexed in vector memory,
 * and fed back into the repair loop.
 */

export interface StructuredError {
  stage: ValidationStage;
  file: string | null;
  line: number | null;
  column: number | null;
  error: string;
  command: string;
  exitCode: number;
  errorCode: string | null;
  severity: 'error' | 'warning';
}

export type ValidationStage =
  | 'install'
  | 'typecheck'
  | 'lint'
  | 'build'
  | 'test'
  | 'runtime'
  | 'health';

// ── Regex patterns per tool ───────────────────────────────────────────────────

const TS_ERROR = /^(.+\.tsx?)\((\d+),(\d+)\):\s+(error|warning)\s+(TS\d+):\s+(.+)$/gm;
const ESLINT_ERROR = /^(.+\.(tsx?|jsx?|js))\s*$\n\s+(\d+):(\d+)\s+(error|warning)\s+(.+)\s+(\S+\/\S+)/gm;
const ESLINT_INLINE = /(.+\.(tsx?|jsx?|js)):(\d+):(\d+):\s+(error|warning)\s+(.+)/gm;
const JEST_FAIL = /●\s+(.+?)\n\n(.+)/gs;
const JEST_FILE = /FAIL\s+(.+\.(?:tsx?|jsx?))/gm;
const BUILD_ERROR = /error:\s+(.+)/gm;
const MODULE_NOT_FOUND = /Cannot find module '(.+)'/g;
const SYNTAX_ERROR = /SyntaxError:\s+(.+)/g;
const PORT_IN_USE = /EADDRINUSE.+:(\d+)/g;
const PERM_DENIED = /EACCES|EPERM/g;

export function parseValidationErrors(
  output: string,
  stage: ValidationStage,
  command: string,
  exitCode: number,
): StructuredError[] {
  const errors: StructuredError[] = [];

  if (stage === 'typecheck') {
    errors.push(...parseTypeScriptErrors(output, command, exitCode));
  }
  if (stage === 'lint') {
    errors.push(...parseEslintErrors(output, command, exitCode));
  }
  if (stage === 'test') {
    errors.push(...parseTestErrors(output, command, exitCode));
  }
  if (stage === 'build' || stage === 'install') {
    errors.push(...parseBuildErrors(output, command, exitCode));
  }
  if (stage === 'runtime' || stage === 'health') {
    errors.push(...parseRuntimeErrors(output, command, exitCode));
  }

  // If nothing matched but exit was non-zero, create a generic error
  if (errors.length === 0 && exitCode !== 0) {
    const lines = output.split('\n').filter((l) => l.trim()).slice(0, 5);
    errors.push({
      stage,
      file: null,
      line: null,
      column: null,
      error: lines.join(' | ') || 'Unknown error',
      command,
      exitCode,
      errorCode: null,
      severity: 'error',
    });
  }

  return deduplicateErrors(errors);
}

function parseTypeScriptErrors(output: string, command: string, exitCode: number): StructuredError[] {
  const errors: StructuredError[] = [];
  let m: RegExpExecArray | null;
  const re = new RegExp(TS_ERROR.source, 'gm');
  while ((m = re.exec(output)) !== null) {
    errors.push({
      stage: 'typecheck',
      file: m[1],
      line: parseInt(m[2], 10),
      column: parseInt(m[3], 10),
      error: m[6],
      command,
      exitCode,
      errorCode: m[5],
      severity: m[4] as 'error' | 'warning',
    });
  }
  return errors;
}

function parseEslintErrors(output: string, command: string, exitCode: number): StructuredError[] {
  const errors: StructuredError[] = [];
  let m: RegExpExecArray | null;
  const re = new RegExp(ESLINT_INLINE.source, 'gm');
  while ((m = re.exec(output)) !== null) {
    errors.push({
      stage: 'lint',
      file: m[1],
      line: parseInt(m[3], 10),
      column: parseInt(m[4], 10),
      error: m[6].trim(),
      command,
      exitCode,
      errorCode: null,
      severity: m[5] as 'error' | 'warning',
    });
  }
  return errors;
}

function parseTestErrors(output: string, command: string, exitCode: number): StructuredError[] {
  const errors: StructuredError[] = [];
  // Failing test files
  let m: RegExpExecArray | null;
  const fileRe = new RegExp(JEST_FILE.source, 'gm');
  while ((m = fileRe.exec(output)) !== null) {
    errors.push({
      stage: 'test',
      file: m[1],
      line: null,
      column: null,
      error: `Test suite failed: ${m[1]}`,
      command,
      exitCode,
      errorCode: null,
      severity: 'error',
    });
  }
  // Individual test failures
  const failRe = new RegExp(JEST_FAIL.source, 'gs');
  while ((m = failRe.exec(output)) !== null) {
    errors.push({
      stage: 'test',
      file: null,
      line: null,
      column: null,
      error: `Test failed: ${m[1].trim()}`,
      command,
      exitCode,
      errorCode: null,
      severity: 'error',
    });
  }
  return errors;
}

function parseBuildErrors(output: string, command: string, exitCode: number): StructuredError[] {
  const errors: StructuredError[] = [];
  let m: RegExpExecArray | null;

  // Missing modules
  const modRe = new RegExp(MODULE_NOT_FOUND.source, 'g');
  while ((m = modRe.exec(output)) !== null) {
    errors.push({
      stage: 'build',
      file: null,
      line: null,
      column: null,
      error: `Cannot find module '${m[1]}' — add to package.json dependencies`,
      command,
      exitCode,
      errorCode: 'MODULE_NOT_FOUND',
      severity: 'error',
    });
  }

  // Syntax errors
  const synRe = new RegExp(SYNTAX_ERROR.source, 'g');
  while ((m = synRe.exec(output)) !== null) {
    errors.push({
      stage: 'build',
      file: null,
      line: null,
      column: null,
      error: `Syntax error: ${m[1]}`,
      command,
      exitCode,
      errorCode: 'SYNTAX_ERROR',
      severity: 'error',
    });
  }

  // Generic build errors
  const buildRe = new RegExp(BUILD_ERROR.source, 'gm');
  while ((m = buildRe.exec(output)) !== null) {
    errors.push({
      stage: 'build',
      file: null,
      line: null,
      column: null,
      error: m[1].trim(),
      command,
      exitCode,
      errorCode: null,
      severity: 'error',
    });
  }

  return errors;
}

function parseRuntimeErrors(output: string, command: string, exitCode: number): StructuredError[] {
  const errors: StructuredError[] = [];
  let m: RegExpExecArray | null;

  const portRe = new RegExp(PORT_IN_USE.source, 'g');
  while ((m = portRe.exec(output)) !== null) {
    errors.push({
      stage: 'runtime',
      file: null,
      line: null,
      column: null,
      error: `Port ${m[1]} already in use`,
      command,
      exitCode,
      errorCode: 'EADDRINUSE',
      severity: 'error',
    });
  }

  if (PERM_DENIED.test(output)) {
    errors.push({
      stage: 'runtime',
      file: null,
      line: null,
      column: null,
      error: 'Permission denied — check file permissions or run as admin',
      command,
      exitCode,
      errorCode: 'EACCES',
      severity: 'error',
    });
  }

  return errors;
}

function deduplicateErrors(errors: StructuredError[]): StructuredError[] {
  const seen = new Set<string>();
  return errors.filter((e) => {
    const key = `${e.file}:${e.line}:${e.error.slice(0, 80)}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

/** Format structured errors as a concise repair prompt */
export function formatErrorsForRepair(errors: StructuredError[], attempt: number): string {
  const lines = [
    `BUILD VALIDATION FAILED (attempt ${attempt}/${3})`,
    `Total errors: ${errors.length}`,
    '',
  ];

  const byFile = new Map<string, StructuredError[]>();
  for (const e of errors) {
    const key = e.file ?? '(no file)';
    if (!byFile.has(key)) byFile.set(key, []);
    byFile.get(key)!.push(e);
  }

  for (const [file, errs] of byFile.entries()) {
    lines.push(`FILE: ${file}`);
    for (const e of errs) {
      const loc = e.line ? `:${e.line}:${e.column ?? 0}` : '';
      const code = e.errorCode ? ` [${e.errorCode}]` : '';
      lines.push(`  ${e.severity.toUpperCase()}${code}: ${e.error}${loc}`);
    }
    lines.push('');
  }

  return lines.join('\n');
}

/**
 * Validation Pipeline
 * Runs all validation steps against a generated project:
 * install → typecheck → lint → build → test → runtime → health
 * Each step streams live logs and captures structured errors.
 */
import path from 'path';
import fs from 'fs/promises';
import http from 'http';
import { runInSandbox, getSandboxDir, writeSandboxFiles, detectProjectType } from './sandbox.js';
import { parseValidationErrors, type StructuredError, type ValidationStage } from './error-parser.js';
import type { SandboxFile, SandboxLogCallback } from './sandbox.js';
import { logger } from '../lib/logger.js';

export interface ValidationStep {
  name: ValidationStage;
  label: string;
  status: 'pending' | 'running' | 'pass' | 'fail' | 'skip';
  durationMs: number;
  errors: StructuredError[];
  output: string;
  command: string;
}

export interface ValidationReport {
  runId: number;
  attempt: number;
  projectType: string;
  steps: ValidationStep[];
  overallStatus: 'pass' | 'fail';
  totalDurationMs: number;
  allErrors: StructuredError[];
  repairedFiles: string[];
  startedAt: Date;
  completedAt: Date;
}

export type ValidationEventCallback = (
  event: 'step_start' | 'step_done' | 'log' | 'error',
  data: Record<string, unknown>,
) => void;

const NODE_COMMANDS: Record<ValidationStage, { cmd: string; args: string[] } | null> = {
  install:   { cmd: 'npm', args: ['install', '--prefer-offline', '--no-audit'] },
  typecheck: { cmd: 'npx', args: ['tsc', '--noEmit', '--pretty', 'false'] },
  lint:      { cmd: 'npx', args: ['eslint', '.', '--ext', '.ts,.tsx', '--max-warnings=0'] },
  build:     { cmd: 'npm', args: ['run', 'build'] },
  test:      { cmd: 'npm', args: ['test', '--', '--passWithNoTests', '--forceExit'] },
  runtime:   null, // handled separately
  health:    null, // handled separately
};

/** Run the full validation pipeline against generated files */
export async function runValidationPipeline(
  runId: number,
  attempt: number,
  files: SandboxFile[],
  onEvent: ValidationEventCallback,
  options: {
    skipLint?: boolean;
    skipRuntime?: boolean;
    timeoutMs?: number;
  } = {},
): Promise<ValidationReport> {
  const startedAt = new Date();
  const sandboxDir = getSandboxDir(runId, attempt);

  onEvent('log', { stream: 'system', message: `[Validation] Setting up sandbox at ${sandboxDir}` });

  await writeSandboxFiles(sandboxDir, files);

  const projectType = detectProjectType(files);
  onEvent('log', { stream: 'system', message: `[Validation] Project type: ${projectType}` });

  const steps: ValidationStep[] = [];
  const allErrors: StructuredError[] = [];
  let stopEarly = false;

  const stagesToRun: ValidationStage[] = ['install', 'typecheck'];
  if (!options.skipLint) stagesToRun.push('lint');
  stagesToRun.push('build', 'test');
  if (!options.skipRuntime) stagesToRun.push('runtime');

  for (const stageName of stagesToRun) {
    if (stopEarly && stageName !== 'install') {
      steps.push(makeSkippedStep(stageName));
      continue;
    }

    if (projectType !== 'node' && stageName !== 'install') {
      steps.push(makeSkippedStep(stageName, 'Non-node project'));
      continue;
    }

    const step = await runValidationStep(
      stageName,
      sandboxDir,
      projectType,
      files,
      onEvent,
      options.timeoutMs,
    );

    steps.push(step);
    allErrors.push(...step.errors);

    if (step.status === 'fail') {
      // install failure = stop everything, no point continuing
      if (stageName === 'install') {
        stopEarly = true;
      }
      // typecheck/build failure = skip runtime since there's nothing to run
      if (stageName === 'build') {
        stopEarly = true;
      }
    }
  }

  const overallStatus = steps.every((s) => s.status !== 'fail') ? 'pass' : 'fail';

  return {
    runId,
    attempt,
    projectType,
    steps,
    overallStatus,
    totalDurationMs: Date.now() - startedAt.getTime(),
    allErrors,
    repairedFiles: [],
    startedAt,
    completedAt: new Date(),
  };
}

async function runValidationStep(
  stageName: ValidationStage,
  sandboxDir: string,
  projectType: string,
  files: SandboxFile[],
  onEvent: ValidationEventCallback,
  timeoutMs = 120_000,
): Promise<ValidationStep> {
  if (stageName === 'runtime') {
    return runRuntimeCheck(sandboxDir, onEvent, timeoutMs);
  }

  const cmdDef = NODE_COMMANDS[stageName];
  if (!cmdDef) return makeSkippedStep(stageName);

  // Skip lint if no eslint config exists
  if (stageName === 'lint') {
    const hasEslint = files.some((f) =>
      ['.eslintrc.js', '.eslintrc.json', '.eslintrc.cjs', 'eslint.config.js'].includes(path.basename(f.path))
    );
    if (!hasEslint) return makeSkippedStep(stageName, 'No ESLint config found');
  }

  // Skip test if no test files exist
  if (stageName === 'test') {
    const hasTests = files.some((f) =>
      f.path.includes('.test.') || f.path.includes('.spec.') || f.path.includes('__tests__')
    );
    if (!hasTests) return makeSkippedStep(stageName, 'No test files found');
  }

  // Skip build if no build script in package.json
  if (stageName === 'build') {
    const pkgFile = files.find((f) => f.path === 'package.json' || f.path.endsWith('/package.json'));
    if (pkgFile) {
      try {
        const pkg = JSON.parse(pkgFile.content);
        if (!pkg.scripts?.build) return makeSkippedStep(stageName, 'No build script in package.json');
      } catch { /* ignore parse error */ }
    }
  }

  const label = stageName.charAt(0).toUpperCase() + stageName.slice(1);
  onEvent('step_start', { stage: stageName, label, command: `${cmdDef.cmd} ${cmdDef.args.join(' ')}` });

  const logs: string[] = [];
  const onLog: SandboxLogCallback = (stream, message) => {
    logs.push(message);
    onEvent('log', { stream, message, stage: stageName });
  };

  const result = await runInSandbox({
    sandboxDir,
    command: cmdDef.cmd,
    args: cmdDef.args,
    onLog,
    timeoutMs,
  });

  const output = logs.join('');
  const errors = parseValidationErrors(output, stageName, `${cmdDef.cmd} ${cmdDef.args.join(' ')}`, result.exitCode);
  const status = result.exitCode === 0 ? 'pass' : 'fail';

  const step: ValidationStep = {
    name: stageName,
    label,
    status,
    durationMs: result.durationMs,
    errors,
    output,
    command: `${cmdDef.cmd} ${cmdDef.args.join(' ')}`,
  };

  onEvent('step_done', {
    stage: stageName,
    status,
    durationMs: result.durationMs,
    errorCount: errors.length,
    timedOut: result.timedOut,
  });

  return step;
}

async function runRuntimeCheck(
  sandboxDir: string,
  onEvent: ValidationEventCallback,
  timeoutMs: number,
): Promise<ValidationStep> {
  onEvent('step_start', { stage: 'runtime', label: 'Runtime Startup', command: 'node dist/index.js' });

  const pkgPath = path.join(sandboxDir, 'package.json');
  let startCmd = 'node';
  let startArgs = ['dist/index.js'];

  try {
    const pkg = JSON.parse(await fs.readFile(pkgPath, 'utf8'));
    if (pkg.scripts?.start) {
      // Parse "node dist/index.js" etc from start script
      const parts = (pkg.scripts.start as string).split(' ');
      startCmd = parts[0];
      startArgs = parts.slice(1);
    }
  } catch { /* use defaults */ }

  // Check if dist exists at all — if not, skip
  const distExists = await fs.access(path.join(sandboxDir, 'dist')).then(() => true).catch(() => false);
  if (!distExists) {
    return makeSkippedStep('runtime', 'No dist/ directory — run build first');
  }

  const logs: string[] = [];
  const errors: StructuredError[] = [];
  const STARTUP_TIMEOUT = Math.min(timeoutMs, 15_000);

  // Start process, look for healthy startup signal within timeout
  let resolveStep: (step: ValidationStep) => void;
  const stepPromise = new Promise<ValidationStep>((res) => { resolveStep = res; });

  const onLog: SandboxLogCallback = (stream, message) => {
    logs.push(message);
    onEvent('log', { stream, message, stage: 'runtime' });

    // Detect successful startup
    if (/listening|started|running|ready|server.*:\d+/i.test(message)) {
      clearTimeout(timer);
      proc.kill('SIGTERM');
      resolveStep({
        name: 'runtime',
        label: 'Runtime Startup',
        status: 'pass',
        durationMs: Date.now() - start,
        errors: [],
        output: logs.join(''),
        command: `${startCmd} ${startArgs.join(' ')}`,
      });
    }
  };

  const start = Date.now();
  const { spawn } = await import('child_process');
  const proc = spawn(startCmd, startArgs, {
    cwd: sandboxDir,
    shell: process.platform === 'win32',
    env: { ...process.env, NODE_ENV: 'production', PORT: '14999' },
  });

  proc.stdout?.on('data', (d: Buffer) => onLog('stdout', d.toString()));
  proc.stderr?.on('data', (d: Buffer) => onLog('stderr', d.toString()));

  const timer = setTimeout(() => {
    proc.kill('SIGKILL');
    resolveStep({
      name: 'runtime',
      label: 'Runtime Startup',
      status: 'fail',
      durationMs: Date.now() - start,
      errors: [{
        stage: 'runtime',
        file: null,
        line: null,
        column: null,
        error: `Server did not start within ${STARTUP_TIMEOUT}ms`,
        command: `${startCmd} ${startArgs.join(' ')}`,
        exitCode: 1,
        errorCode: 'STARTUP_TIMEOUT',
        severity: 'error',
      }],
      output: logs.join(''),
      command: `${startCmd} ${startArgs.join(' ')}`,
    });
  }, STARTUP_TIMEOUT);

  proc.on('close', (code) => {
    if (code !== 0 && code !== null) {
      clearTimeout(timer);
      resolveStep({
        name: 'runtime',
        label: 'Runtime Startup',
        status: 'fail',
        durationMs: Date.now() - start,
        errors: parseValidationErrors(logs.join(''), 'runtime', `${startCmd} ${startArgs.join(' ')}`, code),
        output: logs.join(''),
        command: `${startCmd} ${startArgs.join(' ')}`,
      });
    }
  });

  const step = await stepPromise;
  onEvent('step_done', { stage: 'runtime', status: step.status, durationMs: step.durationMs });
  return step;
}

function makeSkippedStep(name: ValidationStage, reason?: string): ValidationStep {
  return {
    name,
    label: name.charAt(0).toUpperCase() + name.slice(1),
    status: 'skip',
    durationMs: 0,
    errors: [],
    output: reason ? `Skipped: ${reason}` : 'Skipped',
    command: '',
  };
}

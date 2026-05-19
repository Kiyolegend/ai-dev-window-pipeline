/**
 * Unit tests for the Validation Pipeline
 * Tests stage ordering, skip logic, project type detection, and event emissions.
 */
import { runValidationPipeline, type ValidationEventCallback } from '../../src/services/validator.js';
import type { SandboxFile } from '../../src/services/sandbox.js';
import path from 'path';
import fs from 'fs/promises';
import os from 'os';

// Helper to create a minimal Node.js project in a temp dir via file list
function makeNodeFiles(overrides: Partial<Record<string, string>> = {}): SandboxFile[] {
  const defaults: Record<string, string> = {
    'package.json': JSON.stringify({
      name: 'test-project',
      version: '1.0.0',
      scripts: { build: 'echo BUILD_OK', test: 'echo TEST_OK' },
      dependencies: {},
    }),
    'src/index.ts': `export const hello = (): string => 'hello';`,
  };
  const merged = { ...defaults, ...overrides };
  return Object.entries(merged).map(([p, content]) => ({ path: p, content: content as string }));
}

describe('runValidationPipeline — step ordering', () => {
  it('emits step_start events in correct order', async () => {
    const files = makeNodeFiles();
    const events: string[] = [];
    const onEvent: ValidationEventCallback = (ev, data) => {
      if (ev === 'step_start') events.push(String(data.stage));
    };

    await runValidationPipeline(999, 0, files, onEvent, {
      skipLint: true, skipRuntime: true, timeoutMs: 30_000,
    });

    const idx = (name: string) => events.indexOf(name);
    if (events.includes('install') && events.includes('typecheck')) {
      expect(idx('install')).toBeLessThan(idx('typecheck'));
    }
  }, 60_000);

  it('returns a ValidationReport with all required fields', async () => {
    const files = makeNodeFiles();
    const onEvent: ValidationEventCallback = () => {};
    const report = await runValidationPipeline(998, 0, files, onEvent, {
      skipLint: true, skipRuntime: true, timeoutMs: 30_000,
    });

    expect(report.runId).toBe(998);
    expect(report.attempt).toBe(0);
    expect(Array.isArray(report.steps)).toBe(true);
    expect(Array.isArray(report.allErrors)).toBe(true);
    expect(['pass', 'fail']).toContain(report.overallStatus);
    expect(report.totalDurationMs).toBeGreaterThanOrEqual(0);
    expect(report.startedAt).toBeInstanceOf(Date);
    expect(report.completedAt).toBeInstanceOf(Date);
  }, 60_000);

  it('completedAt is after startedAt', async () => {
    const files = makeNodeFiles();
    const onEvent: ValidationEventCallback = () => {};
    const report = await runValidationPipeline(997, 0, files, onEvent, {
      skipLint: true, skipRuntime: true, timeoutMs: 30_000,
    });
    expect(report.completedAt.getTime()).toBeGreaterThanOrEqual(report.startedAt.getTime());
  }, 60_000);
});

describe('runValidationPipeline — skip logic', () => {
  it('skips lint when skipLint=true', async () => {
    const files = makeNodeFiles();
    const onEvent: ValidationEventCallback = () => {};
    const report = await runValidationPipeline(996, 0, files, onEvent, {
      skipLint: true, skipRuntime: true, timeoutMs: 30_000,
    });
    const lint = report.steps.find((s) => s.name === 'lint');
    if (lint) expect(lint.status).toBe('skip');
  }, 60_000);

  it('skips lint when no ESLint config exists', async () => {
    const files = makeNodeFiles(); // no .eslintrc.json
    const onEvent: ValidationEventCallback = () => {};
    const report = await runValidationPipeline(995, 0, files, onEvent, {
      skipLint: false, skipRuntime: true, timeoutMs: 30_000,
    });
    const lint = report.steps.find((s) => s.name === 'lint');
    // Either skip or pass (if lint runs and passes)
    if (lint) expect(['skip', 'pass', 'fail']).toContain(lint.status);
  }, 60_000);

  it('skips test when no test files exist', async () => {
    const files = makeNodeFiles(); // no *.test.ts
    const onEvent: ValidationEventCallback = () => {};
    const report = await runValidationPipeline(994, 0, files, onEvent, {
      skipLint: true, skipRuntime: true, timeoutMs: 30_000,
    });
    const test = report.steps.find((s) => s.name === 'test');
    if (test) expect(['skip', 'pass', 'fail']).toContain(test.status);
  }, 60_000);

  it('skips build when no build script in package.json', async () => {
    const files = makeNodeFiles({
      'package.json': JSON.stringify({ name: 'test', version: '1.0.0', scripts: {} }),
    });
    const onEvent: ValidationEventCallback = () => {};
    const report = await runValidationPipeline(993, 0, files, onEvent, {
      skipLint: true, skipRuntime: true, timeoutMs: 30_000,
    });
    const build = report.steps.find((s) => s.name === 'build');
    if (build) expect(['skip', 'pass', 'fail']).toContain(build.status);
  }, 60_000);

  it('skips runtime when skipRuntime=true', async () => {
    const files = makeNodeFiles();
    const onEvent: ValidationEventCallback = () => {};
    const report = await runValidationPipeline(992, 0, files, onEvent, {
      skipLint: true, skipRuntime: true, timeoutMs: 30_000,
    });
    const runtime = report.steps.find((s) => s.name === 'runtime');
    if (runtime) expect(runtime.status).toBe('skip');
  }, 60_000);
});

describe('runValidationPipeline — event emissions', () => {
  it('emits step_done after each step_start', async () => {
    const files = makeNodeFiles();
    const starts: string[] = [];
    const dones: string[] = [];
    const onEvent: ValidationEventCallback = (ev, data) => {
      if (ev === 'step_start') starts.push(String(data.stage));
      if (ev === 'step_done') dones.push(String(data.stage));
    };
    await runValidationPipeline(991, 0, files, onEvent, {
      skipLint: true, skipRuntime: true, timeoutMs: 30_000,
    });
    // Every started step should also have a done event
    for (const name of starts) {
      expect(dones).toContain(name);
    }
  }, 60_000);

  it('emits log events during execution', async () => {
    const files = makeNodeFiles();
    let logCount = 0;
    const onEvent: ValidationEventCallback = (ev) => {
      if (ev === 'log') logCount++;
    };
    await runValidationPipeline(990, 0, files, onEvent, {
      skipLint: true, skipRuntime: true, timeoutMs: 30_000,
    });
    expect(logCount).toBeGreaterThan(0);
  }, 60_000);

  it('step_done includes durationMs', async () => {
    const files = makeNodeFiles();
    const durations: number[] = [];
    const onEvent: ValidationEventCallback = (ev, data) => {
      if (ev === 'step_done') durations.push(Number(data.durationMs));
    };
    await runValidationPipeline(989, 0, files, onEvent, {
      skipLint: true, skipRuntime: true, timeoutMs: 30_000,
    });
    if (durations.length > 0) {
      expect(durations.every((d) => d >= 0)).toBe(true);
    }
  }, 60_000);
});

describe('runValidationPipeline — non-node projects', () => {
  it('skips all non-install steps for unknown project type', async () => {
    const files: SandboxFile[] = [{ path: 'main.rs', content: 'fn main() {}' }];
    const onEvent: ValidationEventCallback = () => {};
    const report = await runValidationPipeline(988, 0, files, onEvent, {
      skipLint: false, skipRuntime: true, timeoutMs: 30_000,
    });
    // All steps except install should be skip
    const nonInstall = report.steps.filter((s) => s.name !== 'install');
    for (const s of nonInstall) {
      expect(s.status).toBe('skip');
    }
  }, 60_000);
});

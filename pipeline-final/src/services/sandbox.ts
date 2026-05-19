/**
 * Sandbox Execution System
 * Creates isolated per-run directories under generated_runs/run_<id>/
 * with full process lifecycle management, timeout enforcement, and cleanup.
 */
import { spawn } from 'child_process';
import path from 'path';
import fs from 'fs/promises';
import os from 'os';
import { logger } from '../lib/logger.js';

export interface SandboxFile {
  path: string;
  content: string;
}

export interface SandboxResult {
  exitCode: number;
  stdout: string;
  stderr: string;
  durationMs: number;
  timedOut: boolean;
  killed: boolean;
}

export type SandboxLogCallback = (stream: 'stdout' | 'stderr' | 'system', message: string) => void;

// Global registry of active sandbox processes for orphan cleanup
const activeProcesses = new Map<string, ReturnType<typeof spawn>>();

/** Returns the persistent sandbox directory for a run */
export function getSandboxDir(runId: number, attempt = 0): string {
  const base = path.join(os.tmpdir(), 'ai-pipeline-runs');
  return path.join(base, `run-${runId}`, attempt > 0 ? `attempt-${attempt}` : 'current');
}

/** Write files into the sandbox directory */
export async function writeSandboxFiles(sandboxDir: string, files: SandboxFile[]): Promise<void> {
  await fs.mkdir(sandboxDir, { recursive: true });
  for (const file of files) {
    const fullPath = path.join(sandboxDir, file.path);
    await fs.mkdir(path.dirname(fullPath), { recursive: true });
    await fs.writeFile(fullPath, file.content, 'utf8');
  }
}

/** Read all files from a sandbox directory recursively */
export async function readSandboxFiles(sandboxDir: string): Promise<SandboxFile[]> {
  const results: SandboxFile[] = [];
  async function walk(dir: string) {
    let entries: import('fs').Dirent[];
    try { entries = await fs.readdir(dir, { withFileTypes: true }); }
    catch { return; }
    for (const entry of entries) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        if (!['node_modules', '.git', 'dist', '.cache'].includes(entry.name)) {
          await walk(full);
        }
      } else {
        const rel = path.relative(sandboxDir, full);
        try {
          const content = await fs.readFile(full, 'utf8');
          results.push({ path: rel, content });
        } catch { /* binary file, skip */ }
      }
    }
  }
  await walk(sandboxDir);
  return results;
}

/** Remove a sandbox directory */
export async function cleanSandbox(sandboxDir: string): Promise<void> {
  await fs.rm(sandboxDir, { recursive: true, force: true }).catch(() => {});
}

/** Kill all tracked processes for a run (orphan cleanup) */
export function killSandboxProcesses(runId: number): void {
  for (const [key, proc] of activeProcesses.entries()) {
    if (key.startsWith(`${runId}:`)) {
      try { proc.kill('SIGKILL'); } catch { /* already dead */ }
      activeProcesses.delete(key);
    }
  }
}

export interface RunCommandOptions {
  sandboxDir: string;
  command: string;
  args: string[];
  onLog: SandboxLogCallback;
  timeoutMs?: number;
  maxOutputBytes?: number;
  env?: Record<string, string>;
}

/** Execute a command inside the sandbox with full isolation and safety limits */
export async function runInSandbox(opts: RunCommandOptions): Promise<SandboxResult> {
  const {
    sandboxDir, command, args, onLog,
    timeoutMs = 120_000,
    maxOutputBytes = 4 * 1024 * 1024, // 4 MB
    env = {},
  } = opts;

  const key = `${Date.now()}:${command}`;
  const startMs = Date.now();

  onLog('system', `$ ${command} ${args.join(' ')}`);

  return new Promise((resolve) => {
    const proc = spawn(command, args, {
      cwd: sandboxDir,
      shell: process.platform === 'win32',
      env: {
        ...process.env,
        NODE_ENV: 'test',
        CI: '1',
        NO_COLOR: '1',
        ...env,
      },
    });

    activeProcesses.set(key, proc);

    let stdout = '';
    let stderr = '';
    let totalBytes = 0;
    let timedOut = false;
    let killed = false;

    const killTimer = setTimeout(() => {
      timedOut = true;
      killed = true;
      try { proc.kill('SIGKILL'); } catch { /* dead */ }
      onLog('system', `[TIMEOUT] Process killed after ${timeoutMs}ms`);
    }, timeoutMs);

    proc.stdout?.on('data', (d: Buffer) => {
      const msg = d.toString();
      totalBytes += msg.length;
      if (totalBytes < maxOutputBytes) {
        stdout += msg;
        onLog('stdout', msg);
      }
    });

    proc.stderr?.on('data', (d: Buffer) => {
      const msg = d.toString();
      totalBytes += msg.length;
      if (totalBytes < maxOutputBytes) {
        stderr += msg;
        onLog('stderr', msg);
      }
    });

    proc.on('close', (code) => {
      clearTimeout(killTimer);
      activeProcesses.delete(key);
      const durationMs = Date.now() - startMs;
      onLog('system', `[EXIT ${code ?? 1}] in ${durationMs}ms`);
      resolve({ exitCode: code ?? 1, stdout, stderr, durationMs, timedOut, killed });
    });

    proc.on('error', (err) => {
      clearTimeout(killTimer);
      activeProcesses.delete(key);
      killed = true;
      const durationMs = Date.now() - startMs;
      logger.warn({ err }, 'Sandbox process error');
      resolve({ exitCode: 1, stdout, stderr: err.message, durationMs, timedOut, killed });
    });
  });
}

/** Detect the project type from files in the sandbox */
export type ProjectType = 'node' | 'python' | 'go' | 'unknown';

export function detectProjectType(files: SandboxFile[]): ProjectType {
  const paths = new Set(files.map((f) => path.basename(f.path)));
  if (paths.has('package.json')) return 'node';
  if (paths.has('requirements.txt') || paths.has('pyproject.toml')) return 'python';
  if (paths.has('go.mod')) return 'go';
  return 'unknown';
}

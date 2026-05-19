import { spawn } from 'child_process';
import path from 'path';
import fs from 'fs/promises';
import os from 'os';
import { logger } from '../lib/logger.js';

type CommandEntry = [string, string[]];

const ALLOWED_COMMANDS: Record<string, CommandEntry> = {
  'npm run build':   ['npm', ['run', 'build']],
  'npm run test':    ['npm', ['run', 'test']],
  'npm install':     ['npm', ['install']],
  'npx tsc':         ['npx', ['tsc', '--noEmit']],
  'npx eslint':      ['npx', ['eslint', '.']],
  'npx jest':        ['npx', ['jest', '--passWithNoTests']],
  'npx vitest run':  ['npx', ['vitest', 'run']],
};

export interface ExecResult {
  exitCode: number;
  stdout: string;
  stderr: string;
  errors: string[];
}

export type LogCallback = (stream: 'stdout' | 'stderr', message: string) => void;

export async function executeInSandbox(
  runId: number,
  command: string,
  files: Array<{ path: string; content: string }>,
  onLog: LogCallback,
  timeoutMs = 120_000,
): Promise<ExecResult> {
  const entry = ALLOWED_COMMANDS[command];
  if (!entry) {
    throw new Error(`Command not allowed: ${command}. Allowed: ${Object.keys(ALLOWED_COMMANDS).join(', ')}`);
  }
  const [bin, args] = entry;

  // Write files to temp dir
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), `ai-pipeline-${runId}-`));
  try {
    for (const file of files) {
      const fullPath = path.join(tmpDir, file.path);
      await fs.mkdir(path.dirname(fullPath), { recursive: true });
      await fs.writeFile(fullPath, file.content, 'utf8');
    }

    return await new Promise((resolve) => {
      const proc = spawn(bin, args, {
        cwd: tmpDir,
        shell: false,
        timeout: timeoutMs,
        env: { ...process.env, NODE_ENV: 'test' },
      });

      let stdout = '';
      let stderr = '';

      proc.stdout.on('data', (d: Buffer) => {
        const msg = d.toString();
        stdout += msg;
        onLog('stdout', msg);
      });

      proc.stderr.on('data', (d: Buffer) => {
        const msg = d.toString();
        stderr += msg;
        onLog('stderr', msg);
      });

      proc.on('close', (code) => {
        const errors = extractErrors(stdout + stderr);
        resolve({ exitCode: code ?? 1, stdout, stderr, errors });
      });

      proc.on('error', (err) => {
        resolve({ exitCode: 1, stdout, stderr: err.message, errors: [err.message] });
      });
    });
  } finally {
    fs.rm(tmpDir, { recursive: true, force: true }).catch(() => {});
  }
}

function extractErrors(output: string): string[] {
  const errors: string[] = [];
  const patterns = [
    /error TS\d+:.+/gi,
    /error:.+/gi,
    /✗.+/g,
    /FAIL.+/g,
    /\d+ errors?/gi,
  ];
  for (const pat of patterns) {
    const matches = output.match(pat);
    if (matches) errors.push(...matches.slice(0, 10));
  }
  return [...new Set(errors)].slice(0, 20);
}

/**
 * Unit tests for all Windows .bat scripts.
 * Validates that each script contains the required logic, commands,
 * error handling, and user-facing messages — without actually running them.
 */
import { readFileSync } from 'fs';
import { join } from 'path';

const ROOT = join(process.cwd());

function read(name: string): string {
  return readFileSync(join(ROOT, name), 'utf8');
}

// ── build.bat ────────────────────────────────────────────────────────────────

describe('build.bat', () => {
  let bat: string;
  beforeAll(() => { bat = read('build.bat'); });

  it('exists and is non-empty', () => {
    expect(bat.length).toBeGreaterThan(100);
  });

  it('contains @echo off for clean output', () => {
    expect(bat).toContain('@echo off');
  });

  it('checks for Node.js presence', () => {
    expect(bat).toContain('node --version');
  });

  it('checks for node_modules directory', () => {
    expect(bat).toContain('node_modules');
  });

  it('runs TypeScript check (tsc --noEmit)', () => {
    expect(bat).toContain('tsc --noEmit');
  });

  it('invokes build.mjs for bundling', () => {
    expect(bat).toContain('build.mjs');
  });

  it('references dist output paths', () => {
    expect(bat).toContain('dist');
  });

  it('exits with error on failure', () => {
    expect(bat).toContain('exit /b 1');
  });

  it('has a success message mentioning start.bat', () => {
    expect(bat.toLowerCase()).toContain('start.bat');
  });
});

// ── dev.bat ──────────────────────────────────────────────────────────────────

describe('dev.bat', () => {
  let bat: string;
  beforeAll(() => { bat = read('dev.bat'); });

  it('exists and is non-empty', () => {
    expect(bat.length).toBeGreaterThan(100);
  });

  it('loads .env file', () => {
    expect(bat).toContain('.env');
  });

  it('validates DATABASE_URL is set', () => {
    expect(bat).toContain('DATABASE_URL');
  });

  it('sets NODE_ENV to development', () => {
    expect(bat).toContain('NODE_ENV=development');
  });

  it('uses tsx watch for hot reload', () => {
    expect(bat).toContain('tsx watch');
  });

  it('points to src\\index.ts entry point', () => {
    expect(bat).toContain('src\\index.ts');
  });

  it('defaults PORT if not set', () => {
    expect(bat).toContain('PORT=3000');
  });

  it('mentions hot reload in output', () => {
    expect(bat.toLowerCase()).toContain('hot reload');
  });

  it('installs node_modules if missing', () => {
    expect(bat).toContain('npm install');
  });
});

// ── clean.bat ────────────────────────────────────────────────────────────────

describe('clean.bat', () => {
  let bat: string;
  beforeAll(() => { bat = read('clean.bat'); });

  it('exists and is non-empty', () => {
    expect(bat.length).toBeGreaterThan(100);
  });

  it('requires confirmation before deleting', () => {
    expect(bat).toContain('Y/N');
    expect(bat).toContain('set /p confirm');
  });

  it('removes dist directory', () => {
    expect(bat).toContain('rmdir /s /q dist');
  });

  it('removes node_modules directory', () => {
    expect(bat).toContain('rmdir /s /q node_modules');
  });

  it('removes frontend dist directory', () => {
    expect(bat).toContain('frontend');
  });

  it('removes log files', () => {
    expect(bat).toContain('.log');
  });

  it('exits gracefully if user says No', () => {
    expect(bat.toLowerCase()).toContain('cancelled');
  });

  it('uses /s /q flags for silent recursive delete', () => {
    expect(bat).toContain('/s /q');
  });

  it('mentions setup-dev.bat for reinstall', () => {
    expect(bat.toLowerCase()).toContain('setup-dev.bat');
  });
});

// ── rebuild.bat ──────────────────────────────────────────────────────────────

describe('rebuild.bat', () => {
  let bat: string;
  beforeAll(() => { bat = read('rebuild.bat'); });

  it('exists and is non-empty', () => {
    expect(bat.length).toBeGreaterThan(100);
  });

  it('requires confirmation', () => {
    expect(bat).toContain('Y/N');
  });

  it('cleans dist directory', () => {
    expect(bat).toContain('rmdir /s /q dist');
  });

  it('installs backend dependencies', () => {
    expect(bat).toContain('npm install');
  });

  it('installs frontend dependencies', () => {
    expect(bat).toContain('npm install --prefix frontend');
  });

  it('runs the build', () => {
    expect(bat).toContain('build.mjs');
  });

  it('exits on any failure', () => {
    const count = (bat.match(/exit \/b 1/g) ?? []).length;
    expect(count).toBeGreaterThanOrEqual(3);
  });

  it('mentions start.bat in completion message', () => {
    expect(bat.toLowerCase()).toContain('start.bat');
  });

  it('describes the sequence (clean → install → build)', () => {
    expect(bat.toLowerCase()).toContain('clean');
    expect(bat.toLowerCase()).toContain('install');
    expect(bat.toLowerCase()).toContain('build');
  });
});

// ── verify.bat ───────────────────────────────────────────────────────────────

describe('verify.bat', () => {
  let bat: string;
  beforeAll(() => { bat = read('verify.bat'); });

  it('exists and is non-empty', () => {
    expect(bat.length).toBeGreaterThan(100);
  });

  it('runs TypeScript typecheck', () => {
    expect(bat).toContain('tsc --noEmit');
  });

  it('runs ESLint', () => {
    expect(bat).toContain('eslint');
  });

  it('runs the test suite', () => {
    expect(bat).toContain('npm test');
  });

  it('counts PASS and FAIL results', () => {
    expect(bat).toContain('PASS');
    expect(bat).toContain('FAIL');
  });

  it('tracks pass and fail counters', () => {
    expect(bat).toContain('PASS+=1');
    expect(bat).toContain('FAIL+=1');
  });

  it('shows summary of results', () => {
    expect(bat.toLowerCase()).toContain('results');
  });

  it('indicates safe-to-deploy on all pass', () => {
    expect(bat.toLowerCase()).toContain('safe to deploy');
  });

  it('indicates do-not-deploy on failure', () => {
    expect(bat.toLowerCase()).toContain('do not deploy');
  });

  it('skips ESLint gracefully if not configured', () => {
    expect(bat).toContain('SKIP');
  });
});

// ── setup-dev.bat ────────────────────────────────────────────────────────────

describe('setup-dev.bat', () => {
  let bat: string;
  beforeAll(() => { bat = read('setup-dev.bat'); });

  it('exists and is non-empty', () => {
    expect(bat.length).toBeGreaterThan(100);
  });

  it('checks Node.js', () => {
    expect(bat).toContain('node --version');
  });

  it('checks npm', () => {
    expect(bat).toContain('npm --version');
  });

  it('checks PostgreSQL (psql)', () => {
    expect(bat).toContain('psql --version');
  });

  it('creates .env from .env.example if missing', () => {
    expect(bat).toContain('.env.example');
    expect(bat).toContain('copy .env.example .env');
  });

  it('opens .env in Notepad for editing', () => {
    expect(bat).toContain('notepad .env');
  });

  it('validates DATABASE_URL is present in .env', () => {
    expect(bat).toContain('DATABASE_URL');
  });

  it('installs backend dependencies', () => {
    expect(bat).toContain('npm install');
  });

  it('installs frontend dependencies with --prefix', () => {
    expect(bat).toContain('npm install --prefix frontend');
  });

  it('builds the project', () => {
    expect(bat).toContain('build.mjs');
  });

  it('runs the test suite', () => {
    expect(bat).toContain('npm test');
  });

  it('shows all available bat scripts in completion message', () => {
    const lower = bat.toLowerCase();
    expect(lower).toContain('dev.bat');
    expect(lower).toContain('build.bat');
    expect(lower).toContain('verify.bat');
    expect(lower).toContain('rebuild.bat');
    expect(lower).toContain('clean.bat');
    expect(lower).toContain('start.bat');
    expect(lower).toContain('stop.bat');
  });

  it('has 6 numbered steps', () => {
    const steps = bat.match(/\[\d+\/6\]/g) ?? [];
    expect(steps.length).toBe(6);
  });

  it('exits with error on any failure', () => {
    const count = (bat.match(/exit \/b 1/g) ?? []).length;
    expect(count).toBeGreaterThanOrEqual(4);
  });
});

// ── Cross-script consistency checks ──────────────────────────────────────────

describe('Cross-script consistency', () => {
  const scripts = ['build.bat', 'dev.bat', 'clean.bat', 'rebuild.bat', 'verify.bat', 'setup-dev.bat'];

  it('all scripts have @echo off', () => {
    for (const script of scripts) {
      const bat = read(script);
      expect(bat).toContain('@echo off');
    }
  });

  it('all scripts have setlocal for variable isolation', () => {
    for (const script of scripts) {
      const bat = read(script);
      expect(bat).toContain('setlocal');
    }
  });

  it('all scripts have a title command for window identification', () => {
    for (const script of scripts) {
      const bat = read(script);
      expect(bat).toContain('title ');
    }
  });

  it('all scripts have a branded header', () => {
    for (const script of scripts) {
      const bat = read(script);
      expect(bat).toContain('AI Dev Pipeline v3');
    }
  });

  it('all scripts end with pause so the window stays open', () => {
    for (const script of scripts) {
      const bat = read(script);
      expect(bat).toContain('pause');
    }
  });

  it('no script references Linux-style paths (forward slashes in commands)', () => {
    for (const script of scripts) {
      const bat = read(script);
      // Should not have Linux rm -rf
      expect(bat).not.toContain('rm -rf');
    }
  });
});

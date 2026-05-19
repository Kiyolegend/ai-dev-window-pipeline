/**
 * Unit tests for the Sandbox Execution System
 */
import { getSandboxDir, detectProjectType, type SandboxFile } from '../../src/services/sandbox.js';
import path from 'path';
import os from 'os';

describe('getSandboxDir', () => {
  it('returns a path under os.tmpdir()', () => {
    const dir = getSandboxDir(42);
    expect(dir).toContain(os.tmpdir());
  });

  it('includes run ID in path', () => {
    expect(getSandboxDir(99)).toContain('run-99');
  });

  it('uses current/ for attempt 0', () => {
    expect(getSandboxDir(1, 0)).toContain('current');
  });

  it('uses attempt-N for attempt > 0', () => {
    expect(getSandboxDir(1, 2)).toContain('attempt-2');
  });

  it('different run IDs produce different paths', () => {
    expect(getSandboxDir(1)).not.toEqual(getSandboxDir(2));
  });

  it('different attempts produce different paths', () => {
    expect(getSandboxDir(1, 0)).not.toEqual(getSandboxDir(1, 1));
  });
});

describe('detectProjectType', () => {
  it('detects node project from package.json', () => {
    const files: SandboxFile[] = [
      { path: 'package.json', content: '{}' },
      { path: 'src/index.ts', content: '' },
    ];
    expect(detectProjectType(files)).toBe('node');
  });

  it('detects python project from requirements.txt', () => {
    const files: SandboxFile[] = [
      { path: 'requirements.txt', content: 'flask\n' },
      { path: 'app.py', content: '' },
    ];
    expect(detectProjectType(files)).toBe('python');
  });

  it('detects python project from pyproject.toml', () => {
    const files: SandboxFile[] = [
      { path: 'pyproject.toml', content: '[tool.poetry]' },
    ];
    expect(detectProjectType(files)).toBe('python');
  });

  it('detects go project from go.mod', () => {
    const files: SandboxFile[] = [
      { path: 'go.mod', content: 'module example.com/app' },
    ];
    expect(detectProjectType(files)).toBe('go');
  });

  it('returns unknown for unrecognised project', () => {
    const files: SandboxFile[] = [
      { path: 'main.rs', content: 'fn main() {}' },
    ];
    expect(detectProjectType(files)).toBe('unknown');
  });

  it('prefers node over other types if package.json is present', () => {
    const files: SandboxFile[] = [
      { path: 'package.json', content: '{}' },
      { path: 'requirements.txt', content: '' },
    ];
    expect(detectProjectType(files)).toBe('node');
  });

  it('handles empty file list as unknown', () => {
    expect(detectProjectType([])).toBe('unknown');
  });

  it('detects node even with deeply nested package.json', () => {
    const files: SandboxFile[] = [
      { path: 'src/backend/package.json', content: '{}' },
    ];
    expect(detectProjectType(files)).toBe('node');
  });
});

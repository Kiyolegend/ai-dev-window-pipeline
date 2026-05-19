import esbuild from 'esbuild';
import { execSync } from 'child_process';
import fs from 'fs';

console.log('Building backend...');
await esbuild.build({
  entryPoints: ['src/index.ts'],
  bundle: true,
  platform: 'node',
  target: 'node18',
  format: 'esm',
  outfile: 'dist/index.mjs',
  packages: 'external',
  sourcemap: true,
  banner: { js: '// AI Dev Pipeline v3\n' }
});

console.log('Building frontend...');
execSync('npx vite build', { cwd: 'frontend', stdio: 'inherit' });
fs.cpSync('frontend/dist', 'dist/public', { recursive: true });
console.log('Build complete.');

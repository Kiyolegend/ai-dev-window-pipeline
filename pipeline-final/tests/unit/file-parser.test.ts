import { parseFilesFromOutput, detectLanguage } from '../../src/services/file-parser.js';

describe('detectLanguage', () => {
  const cases: [string, string][] = [
    ['src/index.ts', 'typescript'],
    ['App.tsx', 'typescript'],
    ['main.js', 'javascript'],
    ['setup.py', 'python'],
    ['schema.sql', 'sql'],
    ['openapi.yaml', 'yaml'],
    ['docker-compose.yml', 'yaml'],
    ['Dockerfile', 'dockerfile'],
    ['start.bat', 'batch'],
    ['deploy.sh', 'bash'],
    ['README.md', 'markdown'],
    ['config.json', 'json'],
    ['styles.css', 'css'],
    ['unknown.xyz', 'text'],
  ];

  test.each(cases)('%s → %s', (path, expected) => {
    expect(detectLanguage(path)).toBe(expected);
  });
});

describe('parseFilesFromOutput', () => {
  it('parses a single <file> block', () => {
    const output = '<file path="src/index.ts">const x = 1;</file>';
    const files = parseFilesFromOutput(output);
    expect(files).toHaveLength(1);
    expect(files[0].path).toBe('src/index.ts');
    expect(files[0].content).toBe('const x = 1;');
    expect(files[0].language).toBe('typescript');
  });

  it('parses multiple <file> blocks', () => {
    const output = `
<file path="a.ts">content a</file>
some text
<file path="b.py">content b</file>
    `;
    const files = parseFilesFromOutput(output);
    expect(files).toHaveLength(2);
    expect(files[0].path).toBe('a.ts');
    expect(files[1].path).toBe('b.py');
  });

  it('parses multiline file content', () => {
    const content = 'line1\nline2\nline3';
    const output = `<file path="multi.ts">${content}</file>`;
    const files = parseFilesFromOutput(output);
    expect(files[0].content).toBe(content);
  });

  it('trims whitespace around content', () => {
    const output = '<file path="a.ts">\n  code here\n</file>';
    const files = parseFilesFromOutput(output);
    expect(files[0].content).toBe('code here');
  });

  it('returns empty array for no matches', () => {
    expect(parseFilesFromOutput('no files here')).toHaveLength(0);
    expect(parseFilesFromOutput('')).toHaveLength(0);
  });

  it('handles file tags with extra attributes', () => {
    const output = '<file path="src/app.ts" lang="typescript">export {};</file>';
    const files = parseFilesFromOutput(output);
    expect(files[0].path).toBe('src/app.ts');
  });

  it('does not duplicate files already found via <file> tags in fenced block fallback', () => {
    const output = `
<file path="src/index.ts">const a = 1;</file>

\`\`\`typescript
// src/index.ts
const a = 1;
\`\`\`
    `;
    const files = parseFilesFromOutput(output);
    const paths = files.map((f) => f.path);
    expect(paths.filter((p) => p === 'src/index.ts')).toHaveLength(1);
  });
});

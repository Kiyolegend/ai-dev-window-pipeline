export interface ParsedFile {
  path: string;
  content: string;
  language: string;
}

const EXT_TO_LANG: Record<string, string> = {
  ts: 'typescript', tsx: 'typescript', js: 'javascript', jsx: 'javascript',
  py: 'python', rb: 'ruby', go: 'go', rs: 'rust', java: 'java',
  cs: 'csharp', cpp: 'cpp', c: 'c', h: 'c',
  json: 'json', yaml: 'yaml', yml: 'yaml', toml: 'toml',
  sql: 'sql', graphql: 'graphql', md: 'markdown',
  html: 'html', css: 'css', scss: 'scss',
  sh: 'bash', bat: 'batch', ps1: 'powershell',
  dockerfile: 'dockerfile', env: 'dotenv',
};

export function detectLanguage(filePath: string): string {
  const lower = filePath.toLowerCase();
  if (lower === 'dockerfile' || lower.endsWith('/dockerfile')) return 'dockerfile';
  const ext = lower.split('.').pop() ?? '';
  return EXT_TO_LANG[ext] ?? 'text';
}

export function parseFilesFromOutput(output: string): ParsedFile[] {
  const files: ParsedFile[] = [];
  // Match <file path="...">...</file> blocks (multiline)
  const fileRegex = /<file\s+path="([^"]+)"[^>]*>([\s\S]*?)<\/file>/gi;
  let match: RegExpExecArray | null;
  while ((match = fileRegex.exec(output)) !== null) {
    const path = match[1].trim();
    const content = match[2].trim();
    files.push({ path, content, language: detectLanguage(path) });
  }

  // Also try fenced code blocks with filename comments: ```lang\n// filename.ext
  const fenceRegex = /```(\w+)\n\/\/\s+(.+\.\w+)\n([\s\S]*?)```/g;
  const existingPaths = new Set(files.map((f) => f.path));
  while ((match = fenceRegex.exec(output)) !== null) {
    const path = match[2].trim();
    if (!existingPaths.has(path)) {
      files.push({ path, content: match[3].trim(), language: match[1] });
      existingPaths.add(path);
    }
  }

  return files;
}

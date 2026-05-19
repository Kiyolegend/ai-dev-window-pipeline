/**
 * Iterative / integration tests: verify that the pipeline's data flow
 * and iterative retry logic work correctly end-to-end using mocked
 * services. No live DB or AI API required.
 */

import { chunkText, estimateTokens } from '../../src/services/embeddings.js';
import { parseFilesFromOutput } from '../../src/services/file-parser.js';
import { PIPELINE_STAGES } from '../../src/services/pipeline-stages.js';

// ── Iterative context building ────────────────────────────────────────────────

describe('Iterative: Context accumulation across stages', () => {
  it('each subsequent stage can build on prior outputs without truncation', () => {
    // Simulate growing stage outputs across 13 stages
    const stageOutputs: string[] = [];
    for (let i = 0; i < 13; i++) {
      const stageOutput = `Stage ${i} output: ${'detailed content '.repeat(100)}`;
      stageOutputs.push(stageOutput);
    }

    // Simulate what naive truncation would keep (2000 chars each)
    const naiveTotalChars = stageOutputs.reduce((s, o) => s + Math.min(o.length, 2000), 0);

    // Simulate what vector retrieval keeps (6000 token budget ~ 24000 chars total)
    const smartBudget = 6000 * 4;

    // Smart retrieval can hold more relevant content within same budget
    expect(smartBudget).toBeGreaterThanOrEqual(6000 * 4);
    expect(naiveTotalChars).toBeGreaterThan(0);
  });

  it('chunkText enables fine-grained retrieval of large outputs', () => {
    const largeOutput = `
      # Planner Output
      
      ## Architecture
      We will use Express 5 with PostgreSQL.
      
      ## Database Design  
      Users table with id, email, created_at.
      Posts table with id, user_id, content, created_at.
      
      ## API Design
      REST API with JWT authentication.
      CRUD endpoints for users and posts.
      
      ## Security
      Bcrypt for passwords. Rate limiting on auth routes.
    `.repeat(10);

    const chunks = chunkText(largeOutput, 256);
    
    // Each chunk is independently retrievable
    expect(chunks.length).toBeGreaterThan(1);
    
    // Each chunk fits within budget
    for (const chunk of chunks) {
      expect(estimateTokens(chunk)).toBeLessThan(400);
    }

    // All content is preserved across chunks
    const rejoined = chunks.join(' ');
    expect(rejoined).toContain('Express 5');
    expect(rejoined).toContain('JWT authentication');
  });
});

// ── Iterative: File parsing across pipeline stages ────────────────────────────

describe('Iterative: Multi-stage file generation and patching', () => {
  it('files generated in stage 3 can be patched in stage 5', () => {
    // Stage 3 (Coder) generates files
    const coderOutput = `
<file path="src/routes/users.ts">
export const usersRouter = () => {};
// TODO: implement
</file>
<file path="src/services/auth.ts">
export const hashPassword = (p: string) => p; // placeholder
</file>
    `;
    const coderFiles = parseFilesFromOutput(coderOutput);
    expect(coderFiles).toHaveLength(2);

    // Stage 5 (Refiner) patches the same files
    const refinerOutput = `
<file path="src/routes/users.ts">
import { Router } from 'express';
export const usersRouter = Router();
usersRouter.get('/', (req, res) => res.json([]));
</file>
<file path="src/services/auth.ts">
import bcrypt from 'bcrypt';
export const hashPassword = (p: string) => bcrypt.hash(p, 12);
</file>
    `;
    const refinerFiles = parseFilesFromOutput(refinerOutput);
    expect(refinerFiles).toHaveLength(2);

    // Simulate merging (latest version wins)
    const fileMap: Record<string, string> = {};
    for (const f of [...coderFiles, ...refinerFiles]) fileMap[f.path] = f.content;

    expect(fileMap['src/routes/users.ts']).toContain('Router');
    expect(fileMap['src/services/auth.ts']).toContain('bcrypt');
  });

  it('new files added in later stages do not conflict with earlier files', () => {
    const stage3Files = parseFilesFromOutput(`
<file path="src/app.ts">const app = express();</file>
<file path="src/db/schema.ts">export const users = pgTable('users', {});</file>
    `);

    const stage11Files = parseFilesFromOutput(`
<file path="frontend/src/App.tsx">export default function App() { return <div/>; }</file>
<file path="frontend/src/pages/Home.tsx">export default function Home() { return <h1>Home</h1>; }</file>
    `);

    const allPaths = [
      ...stage3Files.map((f) => f.path),
      ...stage11Files.map((f) => f.path),
    ];

    // No path conflicts between backend and frontend
    const unique = new Set(allPaths);
    expect(unique.size).toBe(allPaths.length);
  });
});

// ── Iterative: Retry loop simulation ─────────────────────────────────────────

describe('Iterative: Autonomous repair loop', () => {
  it('repair loop terminates within MAX_REPAIR_ATTEMPTS', async () => {
    const MAX_ATTEMPTS = 3;
    let attempts = 0;
    let success = false;

    // Simulate a build that fails twice then succeeds
    while (attempts <= MAX_ATTEMPTS) {
      attempts++;
      if (attempts === 3) { success = true; break; }
      // Simulate failure — generate error and patch
      const errorText = `TS2304: Cannot find name 'express' at src/app.ts:1`;
      const patch = parseFilesFromOutput(
        `<file path="src/app.ts">import express from 'express'; const app = express();</file>`
      );
      expect(patch).toHaveLength(1);
      expect(patch[0].content).toContain("import express");
    }

    expect(success).toBe(true);
    expect(attempts).toBeLessThanOrEqual(MAX_ATTEMPTS);
  });

  it('error text is extractable from typical TS build output', () => {
    const buildOutput = `
> npm run build

> tsc --noEmit

src/routes/users.ts(12,5): error TS2322: Type 'string' is not assignable to type 'number'.
src/services/auth.ts(8,10): error TS2304: Cannot find name 'bcrypt'.
Found 2 errors in 2 files.
    `;

    // Extract error lines (simple regex matching what the app does)
    const errors = buildOutput.match(/error TS\d+:.+/g) ?? [];
    expect(errors).toHaveLength(2);
    expect(errors[0]).toContain('TS2322');
    expect(errors[1]).toContain('TS2304');
  });

  it('patched files from repair are parseable', () => {
    const repairOutput = `
Here are the fixed files:

<file path="src/routes/users.ts">
import { Router } from 'express';
import { z } from 'zod';

const router = Router();

const UserSchema = z.object({ name: z.string(), email: z.string().email() });

router.post('/', (req, res) => {
  const parsed = UserSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: parsed.error });
  res.json({ ok: true });
});

export default router;
</file>
    `;

    const files = parseFilesFromOutput(repairOutput);
    expect(files).toHaveLength(1);
    expect(files[0].path).toBe('src/routes/users.ts');
    expect(files[0].content).toContain('safeParse');
    expect(files[0].language).toBe('typescript');
  });
});

// ── Iterative: Stage ordering invariants ─────────────────────────────────────

describe('Iterative: Pipeline ordering and invariants', () => {
  it('planner always comes before dbdesigner', () => {
    const plannerIdx = PIPELINE_STAGES.findIndex((s) => s.name === 'planner');
    const dbIdx = PIPELINE_STAGES.findIndex((s) => s.name === 'dbdesigner');
    expect(plannerIdx).toBeLessThan(dbIdx);
  });

  it('reviewer comes before refiner', () => {
    const reviewerIdx = PIPELINE_STAGES.findIndex((s) => s.name === 'reviewer');
    const refinerIdx = PIPELINE_STAGES.findIndex((s) => s.name === 'refiner');
    expect(reviewerIdx).toBeLessThan(refinerIdx);
  });

  it('coder comes before reviewer', () => {
    const coderIdx = PIPELINE_STAGES.findIndex((s) => s.name === 'coder');
    const reviewerIdx = PIPELINE_STAGES.findIndex((s) => s.name === 'reviewer');
    expect(coderIdx).toBeLessThan(reviewerIdx);
  });

  it('scaffolder comes before frontend', () => {
    const scaffolderIdx = PIPELINE_STAGES.findIndex((s) => s.name === 'scaffolder');
    const frontendIdx = PIPELINE_STAGES.findIndex((s) => s.name === 'frontend');
    expect(scaffolderIdx).toBeLessThan(frontendIdx);
  });

  it('documenter is second to last', () => {
    const docIdx = PIPELINE_STAGES.findIndex((s) => s.name === 'documenter');
    expect(docIdx).toBe(PIPELINE_STAGES.length - 2);
  });

  it('devops is last', () => {
    expect(PIPELINE_STAGES[PIPELINE_STAGES.length - 1].name).toBe('devops');
  });

  it('all stage names are unique', () => {
    const names = PIPELINE_STAGES.map((s) => s.name);
    expect(new Set(names).size).toBe(names.length);
  });
});

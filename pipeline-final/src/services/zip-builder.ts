import archiver from 'archiver';
import { Writable } from 'stream';
import { getDb } from '../db/index.js';
import { schema } from '../db/index.js';
import { eq, desc } from 'drizzle-orm';

export async function buildZip(runId: number): Promise<Buffer> {
  const db = getDb();
  const run = await db.select().from(schema.runs).where(eq(schema.runs.id, runId)).limit(1);
  if (!run.length) throw new Error(`Run ${runId} not found`);

  const [files, stages, validationRuns, validationErrors, analytics] = await Promise.all([
    db.select().from(schema.stageFiles).where(eq(schema.stageFiles.runId, runId)),
    db.select().from(schema.stages).where(eq(schema.stages.runId, runId)),
    db.select().from(schema.validationRuns)
      .where(eq(schema.validationRuns.runId, runId))
      .orderBy(desc(schema.validationRuns.attempt)),
    db.select().from(schema.validationErrors)
      .where(eq(schema.validationErrors.runId, runId))
      .orderBy(desc(schema.validationErrors.createdAt)),
    db.select().from(schema.validationAnalytics)
      .where(eq(schema.validationAnalytics.runId, runId))
      .limit(1),
  ]);

  const chunks: Buffer[] = [];
  const archive = archiver('zip', { zlib: { level: 9 } });
  const sink = new Writable({
    write(chunk, _enc, cb) { chunks.push(Buffer.from(chunk)); cb(); },
  });

  archive.pipe(sink);

  // Add generated source files
  for (const file of files) {
    archive.append(file.content, { name: file.filePath });
  }

  // Add pipeline report
  const report = await buildMarkdownReport(run[0], stages);
  archive.append(report, { name: 'AI-PIPELINE-REPORT.md' });

  // Add validation report if available
  if (validationRuns.length > 0) {
    const valReport = buildValidationReport(run[0], validationRuns, validationErrors, analytics[0] ?? null);
    archive.append(valReport, { name: 'VALIDATION-REPORT.md' });
  }

  // Add repair history if any repairs happened
  const repairs = validationRuns.filter((v) => v.attempt > 0);
  if (repairs.length > 0) {
    const repairReport = buildRepairHistoryReport(repairs, validationErrors);
    archive.append(repairReport, { name: 'REPAIR-HISTORY.md' });
  }

  // Add validation errors as machine-readable JSON
  if (validationErrors.length > 0) {
    archive.append(JSON.stringify(validationErrors, null, 2), { name: 'validation-errors.json' });
  }

  await archive.finalize();
  await new Promise<void>((res) => sink.on('finish', res));
  return Buffer.concat(chunks);
}

export async function buildMarkdownReport(
  run: { id: number; name: string; description: string; createdAt: Date | null },
  stages: Array<{ name: string; status: string; output: string | null; completedAt: Date | null }>,
): Promise<string> {
  const lines: string[] = [
    `# ${run.name}`,
    '',
    `**Description:** ${run.description}`,
    `**Generated:** ${run.createdAt?.toISOString() ?? 'unknown'}`,
    '',
    '---',
    '',
    '## Pipeline Stage Outputs',
    '',
  ];

  for (const stage of stages) {
    lines.push(`## ${stage.name} — ${stage.status}`);
    if (stage.output) lines.push(stage.output);
    else lines.push('_No output_');
    lines.push('');
    lines.push('---');
    lines.push('');
  }

  return lines.join('\n');
}

function buildValidationReport(
  run: { id: number; name: string },
  validationRuns: Array<{
    attempt: number; overallStatus: string; totalDurationMs: number | null;
    totalErrors: number | null; stepSummary: unknown; completedAt: Date | null;
  }>,
  errors: Array<{ attempt: number; stage: string; file: string | null; line: number | null; error: string; severity: string }>,
  analytics: {
    installDurationMs: number | null; buildDurationMs: number | null;
    testDurationMs: number | null; typecheckDurationMs: number | null;
    repairAttempts: number | null; finalStatus: string;
  } | null,
): string {
  const latest = validationRuns[0];
  const lines = [
    `# Validation Report — ${run.name}`,
    '',
    `**Final Status:** ${latest?.overallStatus?.toUpperCase() ?? 'UNKNOWN'}`,
    `**Total Attempts:** ${validationRuns.length}`,
    `**Total Duration:** ${latest?.totalDurationMs ?? 0}ms`,
    `**Generated:** ${new Date().toISOString()}`,
    '',
    '---',
    '',
  ];

  if (analytics) {
    lines.push('## Timing Breakdown');
    lines.push('');
    lines.push(`| Step | Duration |`);
    lines.push(`|------|----------|`);
    if (analytics.installDurationMs) lines.push(`| Install | ${analytics.installDurationMs}ms |`);
    if (analytics.typecheckDurationMs) lines.push(`| TypeCheck | ${analytics.typecheckDurationMs}ms |`);
    if (analytics.buildDurationMs) lines.push(`| Build | ${analytics.buildDurationMs}ms |`);
    if (analytics.testDurationMs) lines.push(`| Tests | ${analytics.testDurationMs}ms |`);
    lines.push('');
  }

  for (const vRun of validationRuns) {
    lines.push(`## Attempt ${vRun.attempt} — ${vRun.overallStatus?.toUpperCase()}`);
    lines.push('');

    const steps = (vRun.stepSummary as Array<{ name: string; status: string; durationMs: number; errorCount: number }>) ?? [];
    if (steps.length > 0) {
      lines.push('| Step | Status | Duration | Errors |');
      lines.push('|------|--------|----------|--------|');
      for (const s of steps) {
        const icon = s.status === 'pass' ? '✅' : s.status === 'fail' ? '❌' : s.status === 'skip' ? '⏭' : '⏳';
        lines.push(`| ${s.name} | ${icon} ${s.status} | ${s.durationMs}ms | ${s.errorCount} |`);
      }
      lines.push('');
    }

    const attemptErrors = errors.filter((e) => e.attempt === vRun.attempt);
    if (attemptErrors.length > 0) {
      lines.push(`### Errors (${attemptErrors.length})`);
      lines.push('');
      for (const e of attemptErrors.slice(0, 50)) {
        const loc = e.file ? `\`${e.file}${e.line ? `:${e.line}` : ''}\`` : '';
        lines.push(`- **[${e.stage}]** ${e.error} ${loc}`);
      }
      lines.push('');
    }
    lines.push('---');
    lines.push('');
  }

  return lines.join('\n');
}

function buildRepairHistoryReport(
  repairs: Array<{
    attempt: number; overallStatus: string; totalDurationMs: number | null;
    totalErrors: number | null; repairedFiles: unknown;
  }>,
  errors: Array<{ attempt: number; stage: string; file: string | null; error: string }>,
): string {
  const lines = [
    '# Repair History',
    '',
    `The AI pipeline autonomously repaired ${repairs.length} time(s).`,
    '',
  ];

  for (const r of repairs) {
    const repairedFiles = (r.repairedFiles as string[]) ?? [];
    const attemptErrors = errors.filter((e) => e.attempt === r.attempt - 1);

    lines.push(`## Repair Attempt ${r.attempt}`);
    lines.push('');
    lines.push(`**Errors found:** ${r.totalErrors ?? attemptErrors.length}`);
    lines.push(`**Files patched:** ${repairedFiles.length}`);
    lines.push(`**Duration:** ${r.totalDurationMs ?? 0}ms`);
    lines.push(`**Post-repair status:** ${r.overallStatus}`);
    lines.push('');

    if (repairedFiles.length > 0) {
      lines.push('**Patched files:**');
      for (const f of repairedFiles) lines.push(`  - \`${f}\``);
      lines.push('');
    }

    if (attemptErrors.length > 0) {
      lines.push('**Errors that triggered this repair:**');
      for (const e of attemptErrors.slice(0, 10)) {
        lines.push(`  - [${e.stage}] ${e.error}${e.file ? ` in \`${e.file}\`` : ''}`);
      }
      lines.push('');
    }
    lines.push('---');
    lines.push('');
  }

  return lines.join('\n');
}

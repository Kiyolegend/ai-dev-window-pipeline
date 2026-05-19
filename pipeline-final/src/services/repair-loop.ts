/**
 * Autonomous Repair Loop
 * When validation fails, feeds structured errors into the Refiner stage,
 * patches only the affected files, and re-runs validation.
 * Max 3 repair attempts. Preserves successful files between attempts.
 */
import { getDb } from '../db/index.js';
import { schema } from '../db/index.js';
import { eq, and } from 'drizzle-orm';
import { runValidationPipeline, type ValidationReport, type ValidationEventCallback } from './validator.js';
import { formatErrorsForRepair } from './error-parser.js';
import { retrieveRelevantContext, formatContextBlock } from './context-retrieval.js';
import { streamCompletion } from './ai.js';
import { parseFilesFromOutput } from './file-parser.js';
import { indexError, indexContent } from './vector-memory.js';
import { PIPELINE_STAGES } from './pipeline-stages.js';
import { getSandboxDir, writeSandboxFiles, cleanSandbox } from './sandbox.js';
import { logger } from '../lib/logger.js';
import type { SandboxFile } from './sandbox.js';

export interface RepairLoopResult {
  finalReport: ValidationReport;
  attempts: ValidationReport[];
  repairHistory: RepairAttempt[];
  finalFiles: SandboxFile[];
  success: boolean;
}

export interface RepairAttempt {
  attempt: number;
  errorCount: number;
  patchedFiles: string[];
  repairPrompt: string;
  repairOutput: string;
  durationMs: number;
}

const MAX_REPAIR_ATTEMPTS = 3;

export async function runRepairLoop(
  runId: number,
  runName: string,
  runDescription: string,
  onEvent: ValidationEventCallback,
  options: {
    skipLint?: boolean;
    skipRuntime?: boolean;
    timeoutMs?: number;
  } = {},
): Promise<RepairLoopResult> {
  const db = getDb();

  // Get current files from DB
  const getFiles = async (): Promise<SandboxFile[]> => {
    const rows = await db
      .select()
      .from(schema.stageFiles)
      .where(eq(schema.stageFiles.runId, runId));
    return rows.map((r) => ({ path: r.filePath, content: r.content }));
  };

  const attempts: ValidationReport[] = [];
  const repairHistory: RepairAttempt[] = [];
  let currentAttempt = 0;

  // Initial validation run
  onEvent('log', { stream: 'system', message: `[RepairLoop] Starting validation for run ${runId}` });
  let files = await getFiles();
  let report = await runValidationPipeline(runId, currentAttempt, files, onEvent, options);
  attempts.push(report);

  // Store validation analytics
  await storeValidationAnalytics(runId, report);

  // If already passing, return immediately
  if (report.overallStatus === 'pass') {
    onEvent('log', { stream: 'system', message: '[RepairLoop] All validation checks passed on first attempt!' });
    return { finalReport: report, attempts, repairHistory, finalFiles: files, success: true };
  }

  // Repair loop
  while (report.overallStatus === 'fail' && currentAttempt < MAX_REPAIR_ATTEMPTS) {
    currentAttempt++;
    onEvent('log', {
      stream: 'system',
      message: `[RepairLoop] Attempt ${currentAttempt}/${MAX_REPAIR_ATTEMPTS} — ${report.allErrors.length} errors to fix`,
    });

    const repairStart = Date.now();

    // Index errors into vector memory for context retrieval
    const errorSummary = formatErrorsForRepair(report.allErrors, currentAttempt);
    await indexError(runId, errorSummary, currentAttempt).catch(() => {});

    // Also index as retrievable memory
    await indexContent(errorSummary, {
      runId,
      stageId: undefined,
      stageName: 'validation',
      artifactType: 'error',
    }).catch(() => {});

    // Get repair from Refiner with memory-aware context
    const refinerDef = PIPELINE_STAGES.find((s) => s.name === 'refiner')!;
    const ctx = await retrieveRelevantContext(runId, 'refiner', runDescription, { tokenBudget: 4000 });
    const contextBlock = formatContextBlock(ctx);

    // Build file listing for context (only error-affected files)
    const errorFiles = new Set(report.allErrors.map((e) => e.file).filter(Boolean) as string[]);
    const fileContext = files
      .filter((f) => errorFiles.has(f.path))
      .map((f) => `<file path="${f.path}">\n${f.content.slice(0, 3000)}\n</file>`)
      .join('\n\n');

    const repairPrompt = [
      `PROJECT: ${runName}`,
      '',
      errorSummary,
      '',
      contextBlock,
      '',
      `AFFECTED FILES:\n${fileContext || 'See errors above for file paths.'}`,
      '',
      'INSTRUCTIONS: Fix all errors listed above. Output ONLY the corrected files using <file path="...">...</file> format.',
      'Do not add placeholder comments. Do not change unaffected logic. Be minimal and precise.',
    ].join('\n');

    let repairOutput = '';
    let patchedFiles: Array<{ path: string; content: string; language: string | null }> = [];

    await streamCompletion(
      [
        { role: 'system', content: refinerDef.systemPrompt },
        { role: 'user', content: repairPrompt },
      ],
      {
        onChunk: (t) => {
          repairOutput += t;
          onEvent('log', { stream: 'repair', message: t });
        },
        onDone: async (full) => {
          repairOutput = full;
          patchedFiles = parseFilesFromOutput(full);

          // Update DB with patched files
          for (const pf of patchedFiles) {
            const existing = await db
              .select()
              .from(schema.stageFiles)
              .where(and(eq(schema.stageFiles.runId, runId), eq(schema.stageFiles.filePath, pf.path)))
              .limit(1);

            if (existing.length > 0) {
              await db
                .update(schema.stageFiles)
                .set({ content: pf.content })
                .where(and(eq(schema.stageFiles.runId, runId), eq(schema.stageFiles.filePath, pf.path)));
            } else {
              const [stage] = await db.select().from(schema.stages)
                .where(eq(schema.stages.runId, runId)).limit(1);
              if (stage) {
                await db.insert(schema.stageFiles).values({
                  stageId: stage.id,
                  runId,
                  filePath: pf.path,
                  content: pf.content,
                  language: pf.language,
                }).onConflictDoNothing();
              }
            }
          }

          logger.info({ runId, attempt: currentAttempt, patched: patchedFiles.length }, 'Repair applied');
        },
        onError: (err) => {
          logger.error({ err, runId, attempt: currentAttempt }, 'Repair stream failed');
        },
      },
    );

    const repairDuration = Date.now() - repairStart;

    repairHistory.push({
      attempt: currentAttempt,
      errorCount: report.allErrors.length,
      patchedFiles: patchedFiles.map((f) => f.path),
      repairPrompt: repairPrompt.slice(0, 2000),
      repairOutput: repairOutput.slice(0, 4000),
      durationMs: repairDuration,
    });

    onEvent('log', {
      stream: 'system',
      message: `[RepairLoop] Patched ${patchedFiles.length} files in ${repairDuration}ms. Re-running validation...`,
    });

    // Re-fetch files and re-validate
    files = await getFiles();

    // Clean old sandbox to avoid stale files
    const oldDir = getSandboxDir(runId, currentAttempt - 1);
    await cleanSandbox(oldDir).catch(() => {});

    report = await runValidationPipeline(runId, currentAttempt, files, onEvent, options);
    attempts.push(report);
    report.repairedFiles = patchedFiles.map((f) => f.path);

    await storeValidationAnalytics(runId, report);

    if (report.overallStatus === 'pass') break;
  }

  const success = report.overallStatus === 'pass';

  onEvent('log', {
    stream: 'system',
    message: success
      ? `[RepairLoop] PASSED after ${currentAttempt} repair attempt(s)`
      : `[RepairLoop] FAILED after ${MAX_REPAIR_ATTEMPTS} attempts — ${report.allErrors.length} errors remain`,
  });

  return { finalReport: report, attempts, repairHistory, finalFiles: files, success };
}

async function storeValidationAnalytics(runId: number, report: ValidationReport): Promise<void> {
  const db = getDb();
  try {
    const existing = await db
      .select()
      .from(schema.validationRuns)
      .where(and(
        eq(schema.validationRuns.runId, runId),
        eq(schema.validationRuns.attempt, report.attempt),
      ))
      .limit(1);

    const payload = {
      runId,
      attempt: report.attempt,
      projectType: report.projectType,
      overallStatus: report.overallStatus,
      totalDurationMs: report.totalDurationMs,
      totalErrors: report.allErrors.length,
      repairedFiles: report.repairedFiles,
      stepSummary: report.steps.map((s) => ({
        name: s.name,
        status: s.status,
        durationMs: s.durationMs,
        errorCount: s.errors.length,
      })),
      completedAt: report.completedAt,
    };

    if (existing.length > 0) {
      await db.update(schema.validationRuns).set(payload)
        .where(eq(schema.validationRuns.id, existing[0].id));
    } else {
      await db.insert(schema.validationRuns).values(payload);
    }

    // Store individual errors
    if (report.allErrors.length > 0) {
      await db.insert(schema.validationErrors).values(
        report.allErrors.map((e) => ({
          runId,
          attempt: report.attempt,
          stage: e.stage,
          file: e.file,
          line: e.line,
          column: e.column,
          error: e.error,
          command: e.command,
          exitCode: e.exitCode,
          errorCode: e.errorCode,
          severity: e.severity,
        }))
      ).onConflictDoNothing();
    }
  } catch (err) {
    logger.warn({ err }, 'Failed to store validation analytics');
  }
}

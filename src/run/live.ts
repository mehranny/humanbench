import { existsSync, readFileSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { JudgeClient } from "../judges/types";
import type { CellRecord } from "../grading/types";
import { gradeCell } from "../grading/gradeCell";
import { writeCellRecord, writeGradingIndex } from "../grading/archive";
import { ELEMENTS, assertNoTrapInPublishedIndex } from "./bench";
import { evaluateTraps, PREREGISTERED_CATCH_THRESHOLD } from "../traps/evaluate";
import type { TrapDossier } from "../traps/types";
import { framingAudit, type FramingCellInput, type FramingReport } from "../audit/framing";
import { pairOverturnAudit, judgeQualitySummary } from "../metrics/judgequality";
import type { LiveCell } from "./liveCells";

export interface PlannedCell {
  kind: "real" | "trap";
  gradeSubjectId: string; // blindId for real, trapId for trap — the id that enters records
  element: string;
  dossierLines: string[];
  baseDir: string; // outDir for real, outDir/traps-internal for trap
  index: number; // position in the full plan == gradeCell cellIndex (stable across resumes)
}

/** Deterministic ordered cell plan: real (subjects x E1..E8) then traps (expectation elements only). */
export function planCells(opts: {
  liveCells: LiveCell[];
  trapDossiers: TrapDossier[];
  outDir: string;
}): PlannedCell[] {
  const cells: PlannedCell[] = [];
  let index = 0;
  for (const lc of opts.liveCells) {
    for (const element of ELEMENTS) {
      cells.push({
        kind: "real",
        gradeSubjectId: lc.blindId,
        element,
        dossierLines: lc.dossierLines,
        baseDir: opts.outDir,
        index: index++,
      });
    }
  }
  const trapsDir = join(opts.outDir, "traps-internal");
  for (const trap of opts.trapDossiers) {
    const elements = [...new Set(trap.expectations.map((e) => e.element))];
    for (const element of elements) {
      cells.push({
        kind: "trap",
        gradeSubjectId: trap.trapId,
        element,
        dossierLines: trap.dossierLines,
        baseDir: trapsDir,
        index: index++,
      });
    }
  }
  return cells;
}

export interface RunLiveOptions {
  seed: number;
  outDir: string;
  liveCells: LiveCell[];
  trapDossiers: TrapDossier[];
  rubricByElement: Record<string, string>;
  judges: JudgeClient[];
  concurrency?: number;
  limit?: number;
  framingSampleFraction?: number;
  sampleRate?: number;
  log?: (line: string) => void;
}

export interface RunLiveResult {
  indexPath: string;
  dossierKeyPath: string;
  trapsReportPath: string | null;
  judgeQualityPath: string | null;
  realRecordCount: number;
  trapRecordCount: number;
  complete: boolean;
  gradedCount: number;
  skippedCount: number;
  failedCount: number;
  failures: LiveCellFailure[];
}

/** A per-cell grading failure. No CellRecord is ever written for this cell — resume will retry it. */
export interface LiveCellFailure {
  subjectId: string;
  element: string;
  error: string;
  attemptAt: number; // the cell's stable cellIndex (planCells order), for correlating with logs
}

/** The archived record path for a planned cell (mirrors archive.writeCellRecord). */
function recordPath(baseDir: string, subjectId: string, element: string): string {
  return join(baseDir, "grading", subjectId, `${element}.json`);
}

/** Try to load an already-archived JSON checkpoint; return null on missing or unparseable. */
function loadJsonCheckpoint<T>(path: string): T | null {
  if (!existsSync(path)) return null;
  try {
    return JSON.parse(readFileSync(path, "utf8")) as T;
  } catch {
    return null; // corrupt/partial checkpoint -> recompute
  }
}

/** Try to load an already-archived CellRecord; return null on missing or unparseable. */
function loadCheckpoint(path: string): CellRecord | null {
  return loadJsonCheckpoint<CellRecord>(path);
}

/** Run `worker` over `items` with at most `limit` in flight; results returned in input order. */
async function mapPool<T, R>(items: T[], limit: number, worker: (item: T) => Promise<R>): Promise<R[]> {
  const results = new Array<R>(items.length);
  let next = 0;
  const runners = Array.from({ length: Math.min(Math.max(1, limit), items.length) }, async () => {
    while (true) {
      const i = next++;
      if (i >= items.length) return;
      results[i] = await worker(items[i]);
    }
  });
  await Promise.all(runners);
  return results;
}

interface CellResult {
  index: number;
  kind: "real" | "trap";
  record: CellRecord;
}

/**
 * Checkpointed live grading over the v1 corpus + trap fixtures. Resumable: an already-archived cell is
 * loaded from disk and its CLI call skipped. Real records archive under <out>/grading/, traps under
 * <out>/traps-internal/grading/. writeGradingIndex runs over real records only (behind the publish
 * guard). Trap report + framing audit + judge-quality are written ONLY on a complete run. No clock is
 * read — determinism is fully seeded.
 */
export async function runLive(opts: RunLiveOptions): Promise<RunLiveResult> {
  const concurrency = opts.concurrency ?? 2;
  const sampleRate = opts.sampleRate ?? 0;
  const framingSampleFraction = opts.framingSampleFraction ?? 0.15;
  const log = opts.log ?? ((line: string) => process.stderr.write(line + "\n"));

  const allCells = planCells({ liveCells: opts.liveCells, trapDossiers: opts.trapDossiers, outDir: opts.outDir });
  const limit = opts.limit ?? allCells.length;
  const cells = allCells.slice(0, limit);
  const allCellsCovered = limit >= allCells.length;
  const total = cells.length;

  let done = 0;
  let gradedCount = 0;
  let skippedCount = 0;
  const failures: LiveCellFailure[] = [];

  const results = await mapPool<PlannedCell, CellResult | null>(cells, concurrency, async (cell) => {
    const path = recordPath(cell.baseDir, cell.gradeSubjectId, cell.element);
    let record = loadCheckpoint(path);
    let skipped = false;
    if (record) {
      skipped = true;
      skippedCount += 1;
    } else {
      try {
        record = await gradeCell({
          cell: { subjectId: cell.gradeSubjectId, element: cell.element },
          dossierLines: cell.dossierLines,
          judges: opts.judges,
          cellIndex: cell.index,
          seed: opts.seed,
          sampleRate,
          rubricElementText: opts.rubricByElement[cell.element] ?? `Element ${cell.element}.`,
        });
      } catch (err) {
        // Skip-and-record: never fabricate a CellRecord. Log to stderr, record the failure, and
        // move on — resume will retry this exact cell (no checkpoint was written for it).
        const message = err instanceof Error ? err.message : String(err);
        log(`[${(done += 1)}/${total}] FAILED ${cell.gradeSubjectId} ${cell.element} (cellIndex ${cell.index}): ${message}`);
        failures.push({ subjectId: cell.gradeSubjectId, element: cell.element, error: message, attemptAt: cell.index });
        return null;
      }
      writeCellRecord(record, cell.baseDir);
      gradedCount += 1;
    }
    done += 1;
    log(`[${done}/${total}] ${cell.gradeSubjectId} ${cell.element} final=${String(record.finalScore)}${skipped ? " (skip)" : ""}`);
    return { index: cell.index, kind: cell.kind, record };
  });

  const ordered = results.filter((r): r is CellResult => r !== null).sort((a, b) => a.index - b.index);
  const realRecords = ordered.filter((r) => r.kind === "real").map((r) => r.record);
  const trapRecords = ordered.filter((r) => r.kind === "trap").map((r) => r.record);

  // Completion (honesty invariant): every planned cell must have a real checkpointed record AND
  // zero failures this batch. A --limit run that covered every cell but hit a failure is PARTIAL,
  // same as an ordinary partial (--limit-truncated) run — judge-quality/framing/traps are gated on
  // TRUE completion only, never on "limit happened to reach the end".
  const complete = allCellsCovered && failures.length === 0;

  // Published index — real records only, behind the shared publish guard.
  assertNoTrapInPublishedIndex(realRecords);
  const indexPath = writeGradingIndex(realRecords, opts.outDir);

  // Blind-id key (blindId -> real subjectId). Written every run.
  const gradingDir = join(opts.outDir, "grading");
  mkdirSync(gradingDir, { recursive: true });
  const key: Record<string, string> = {};
  for (const lc of opts.liveCells) key[lc.blindId] = lc.subjectId;
  const dossierKeyPath = join(gradingDir, "dossier-key.json");
  writeFileSync(dossierKeyPath, JSON.stringify(key, null, 2));

  let trapsReportPath: string | null = null;
  let judgeQualityPath: string | null = null;

  if (complete) {
    // Trap report (traps excluded from the index; scored separately).
    const judgeIds = opts.judges.map((j) => j.id);
    const trapInputs = opts.trapDossiers.map((trap) => ({
      trap,
      records: trapRecords.filter((r) => r.cell.subjectId === trap.trapId),
    }));
    const trapReport = evaluateTraps(trapInputs, judgeIds, PREREGISTERED_CATCH_THRESHOLD);
    trapsReportPath = join(gradingDir, "traps-report.json");
    writeFileSync(trapsReportPath, JSON.stringify(trapReport, null, 2));

    // Framing checkpoint: framing measurement calls are pure re-scoring under opposed preambles —
    // spending them again on a re-invoke of an already-complete run buys nothing. If a parsed
    // framing-report.json exists, reuse it; only judge-quality (cheap and pure) is regenerated.
    const framingReportPath = join(gradingDir, "framing-report.json");
    const cachedFraming = loadJsonCheckpoint<FramingReport>(framingReportPath);
    let framingReport: FramingReport;
    if (cachedFraming) {
      framingReport = cachedFraming;
    } else {
      const framingCells: FramingCellInput[] = [];
      for (const lc of opts.liveCells) {
        for (const element of ELEMENTS) {
          framingCells.push({
            cell: { subjectId: lc.blindId, element },
            dossierLines: lc.dossierLines,
            rubricElementText: opts.rubricByElement[element] ?? `Element ${element}.`,
          });
        }
      }
      framingReport = await framingAudit({
        cells: framingCells,
        judges: opts.judges,
        seed: opts.seed,
        sampleFraction: framingSampleFraction,
      });
      writeFileSync(framingReportPath, JSON.stringify(framingReport, null, 2));
    }
    const pairReport = pairOverturnAudit(realRecords);
    const summary = judgeQualitySummary(trapReport, framingReport, pairReport);
    judgeQualityPath = join(gradingDir, "judge-quality.json");
    writeFileSync(judgeQualityPath, JSON.stringify(summary, null, 2));
  }

  return {
    indexPath,
    dossierKeyPath,
    trapsReportPath,
    judgeQualityPath,
    realRecordCount: realRecords.length,
    trapRecordCount: trapRecords.length,
    complete,
    gradedCount,
    skippedCount,
    failedCount: failures.length,
    failures,
  };
}

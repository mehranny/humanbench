import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { JudgeClient, JudgeCallOptions, JudgeResponse } from "../judges/types";
import type { CellRecord } from "../grading/types";
import { gradeCell } from "../grading/gradeCell";
import { writeCellRecord, writeGradingIndex } from "../grading/archive";
import { evaluateTraps, PREREGISTERED_CATCH_THRESHOLD } from "../traps/evaluate";
import type { TrapDossier } from "../traps/types";
import { framingAudit, type FramingCellInput } from "../audit/framing";
import { pairOverturnAudit, judgeQualitySummary } from "../metrics/judgequality";
import { buildDossiers, type ChannelSummary, type SubjectDossierInput } from "./dossier";
import type { Subject } from "./subjects";

export const ELEMENTS = ["E1", "E2", "E3", "E4", "E5", "E6", "E7", "E8"] as const;

/**
 * Deterministic mock judge for --dry-run: returns "na" for scorer calls (an "na" score with no
 * citations passes checkCitations, so no cite-check re-ask fires), empty objections for examiner
 * calls, and {rulings:[], finalScore:"na"} for adjudicator calls. modelVersion is always recorded
 * (O1). Fully hermetic: no keys, no network, no wall-clock.
 */
export function makeDryRunJudge(id: string): JudgeClient {
  return {
    id,
    model: `${id}-dryrun`,
    call(opts: JudgeCallOptions): Promise<JudgeResponse> {
      const required = Array.isArray(opts.schema.required) ? (opts.schema.required as string[]) : [];
      let json: unknown;
      if (required.includes("objections")) {
        json = { objections: [] };
      } else if (required.includes("rulings")) {
        json = { rulings: [], finalScore: "na" };
      } else {
        json = { score: "na", citations: [], justification: "insufficient evidence (dry-run mock)" };
      }
      return Promise.resolve({ json, modelVersion: `${id}-dryrun`, raw: {} });
    },
  };
}

/** One deterministic OBSERVED line per subject, for the hermetic dry-run (no network). */
export function dryRunChannelSummaries(subject: Subject): ChannelSummary[] {
  return [
    {
      channel: "github",
      observed: true,
      element: "E4",
      confidence: "M",
      date: "2026-07-12",
      text: `Deterministic dry-run telemetry proxy for ${subject.id} (no network, no keys).`,
    },
  ];
}

export interface RunBenchOptions {
  seed: number;
  dryRun: boolean;
  outDir: string;
  subjects: Subject[];
  trapDossiers: TrapDossier[];
  rubricByElement: Record<string, string>;
  judges: JudgeClient[];
  now: Date;
  sampleRate?: number;
  framingSampleFraction?: number;
  /** Live harvest hook (required when dryRun is false). */
  harvest?: (subject: Subject, now: Date, token?: string) => Promise<ChannelSummary[]>;
  githubToken?: string;
}

export interface BenchResult {
  indexPath: string;
  trapsReportPath: string;
  judgeQualityPath: string;
  dossierKeyPath: string;
  realRecordCount: number;
  trapRecordCount: number;
}

interface GradableUnit {
  subjectId: string;
  dossierLines: string[];
  isTrap: boolean;
}

export async function runBench(opts: RunBenchOptions): Promise<BenchResult> {
  const sampleRate = opts.sampleRate ?? 0;
  const framingSampleFraction = opts.framingSampleFraction ?? 0.15;

  // 1. Harvest -> per-subject channel summaries.
  const dossierInputs: SubjectDossierInput[] = [];
  for (const subject of opts.subjects) {
    let summaries: ChannelSummary[];
    if (opts.dryRun) {
      summaries = dryRunChannelSummaries(subject);
    } else {
      if (!opts.harvest) throw new Error("live run requires opts.harvest (or pass dryRun: true)");
      summaries = await opts.harvest(subject, opts.now, opts.githubToken);
    }
    dossierInputs.push({ subjectId: subject.id, summaries });
  }

  // 2. Blinded dossiers + key (real subjects only).
  const { dossiers, key } = buildDossiers(dossierInputs, opts.seed);

  // 3. Gradable units: real (blind id) + traps (subjectId = trapId; never enters the prompt, so
  //    blinding is structurally intact — buildScorerPrompt uses only cell.element + dossierLines).
  const units: GradableUnit[] = [
    ...dossiers.map((d) => ({ subjectId: d.blindId, dossierLines: d.lines, isTrap: false })),
    ...opts.trapDossiers.map((t) => ({ subjectId: t.trapId, dossierLines: t.dossierLines, isTrap: true })),
  ];

  // 4. Grade every unit x element.
  const realRecords: CellRecord[] = [];
  const trapRecords: CellRecord[] = [];
  let cellIndex = 0;
  for (const unit of units) {
    for (const element of ELEMENTS) {
      const record = await gradeCell({
        cell: { subjectId: unit.subjectId, element },
        dossierLines: unit.dossierLines,
        judges: opts.judges,
        cellIndex,
        seed: opts.seed,
        sampleRate,
        rubricElementText: opts.rubricByElement[element] ?? `Element ${element}.`,
      });
      cellIndex += 1;
      if (unit.isTrap) trapRecords.push(record);
      else realRecords.push(record);
    }
  }

  // 5. Archive EVERY record (real under grading/, traps under traps-internal/grading/).
  for (const r of realRecords) writeCellRecord(r, opts.outDir);
  const trapsInternalDir = join(opts.outDir, "traps-internal");
  for (const r of trapRecords) writeCellRecord(r, trapsInternalDir);

  // 6. PUBLISH GUARD — no trap- record may reach the published index.
  for (const r of realRecords) {
    if (r.cell.subjectId.startsWith("trap-")) {
      throw new Error(
        `publish guard: trap record ${r.cell.subjectId}/${r.cell.element} reached the published index`,
      );
    }
  }
  const indexPath = writeGradingIndex(realRecords, opts.outDir);

  // 7. Trap report (traps EXCLUDED from the index; scored separately).
  const judgeIds = opts.judges.map((j) => j.id);
  const trapInputs = opts.trapDossiers.map((trap) => ({
    trap,
    records: trapRecords.filter((r) => r.cell.subjectId === trap.trapId),
  }));
  const trapReport = evaluateTraps(trapInputs, judgeIds, PREREGISTERED_CATCH_THRESHOLD);
  const gradingDir = join(opts.outDir, "grading");
  mkdirSync(gradingDir, { recursive: true });
  const trapsReportPath = join(gradingDir, "traps-report.json");
  writeFileSync(trapsReportPath, JSON.stringify(trapReport, null, 2));

  // 8. Framing audit (real cells) + pair audit + fused judge-quality summary.
  const framingCells: FramingCellInput[] = [];
  for (const d of dossiers) {
    for (const element of ELEMENTS) {
      framingCells.push({
        cell: { subjectId: d.blindId, element },
        dossierLines: d.lines,
        rubricElementText: opts.rubricByElement[element] ?? `Element ${element}.`,
      });
    }
  }
  const framingReport = await framingAudit({
    cells: framingCells,
    judges: opts.judges,
    seed: opts.seed,
    sampleFraction: framingSampleFraction,
  });
  const pairReport = pairOverturnAudit(realRecords);
  const summary = judgeQualitySummary(trapReport, framingReport, pairReport);
  const judgeQualityPath = join(gradingDir, "judge-quality.json");
  writeFileSync(judgeQualityPath, JSON.stringify(summary, null, 2));

  // 9. Blind-id key.
  const dossierKeyPath = join(gradingDir, "dossier-key.json");
  writeFileSync(dossierKeyPath, JSON.stringify(key, null, 2));

  return {
    indexPath,
    trapsReportPath,
    judgeQualityPath,
    dossierKeyPath,
    realRecordCount: realRecords.length,
    trapRecordCount: trapRecords.length,
  };
}

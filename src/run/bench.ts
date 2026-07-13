import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { JudgeClient, JudgeCallOptions, JudgeResponse } from "../judges/types";
import type { CellRecord, ElementScore } from "../grading/types";
import { gradeCell, elementScoreToWire } from "../grading/gradeCell";
import { writeCellRecord, writeGradingIndex } from "../grading/archive";
import { evaluateTraps, PREREGISTERED_CATCH_THRESHOLD } from "../traps/evaluate";
import type { TrapDossier } from "../traps/types";
import { framingAudit, type FramingCellInput } from "../audit/framing";
import { pairOverturnAudit, judgeQualitySummary } from "../metrics/judgequality";
import { buildDossiers, type ChannelSummary, type SubjectDossierInput } from "./dossier";
import type { Subject } from "./subjects";

export const ELEMENTS = ["E1", "E2", "E3", "E4", "E5", "E6", "E7", "E8"] as const;

/**
 * Publish guard (honesty invariant): no trap- record may reach the published index. Throws on the
 * first offender. Shared by runBench and runLive — do not duplicate this check.
 */
export function assertNoTrapInPublishedIndex(records: CellRecord[]): void {
  for (const r of records) {
    if (r.cell.subjectId.startsWith("trap-")) {
      throw new Error(
        `publish guard: trap record ${r.cell.subjectId}/${r.cell.element} reached the published index`,
      );
    }
  }
}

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

/**
 * Deterministic per-(judgeId, element) score table for makeVariedDryRunJudge. Hand-picked (not a
 * hash) so the fixture reliably exercises both a material disagreement (reconciliation) and an
 * agreed 4/5 (challenge → examiner → challenge adjudicator), verified by simulation against the
 * seed=42 role assignment used in bench.test.ts's varied-judge integration test. Falls back to a
 * stable hash for any judgeId/element not in the table (e.g. a 4th judge, or elements beyond E1-E8).
 */
const VARIED_SCORE_TABLE: Record<string, Record<string, ElementScore>> = {
  E1: { claude: 4, gpt: 4, gemini: 1 },
  E2: { claude: 1, gpt: 3, gemini: 5 },
  E3: { claude: 5, gpt: 5, gemini: 2 },
  E4: { claude: 2, gpt: 2, gemini: 4 },
  E5: { claude: 3, gpt: 1, gemini: 3 },
  E6: { claude: 1, gpt: 5, gemini: 1 },
  E7: { claude: "na", gpt: 4, gemini: 4 },
  E8: { claude: 4, gpt: 1, gemini: "na" },
};

function hashScoreFallback(judgeId: string, element: string): ElementScore {
  const key = `${judgeId}:${element}`;
  let h = 0;
  for (let i = 0; i < key.length; i++) h = (h * 31 + key.charCodeAt(i)) | 0;
  const table: ElementScore[] = [1, 2, 3, 4, 5, "na"];
  return table[Math.abs(h) % table.length];
}

function variedScore(judgeId: string, element: string): ElementScore {
  return VARIED_SCORE_TABLE[element]?.[judgeId] ?? hashScoreFallback(judgeId, element);
}

/** Extract the element ("E1".."E8") named in a scorer/reconciler/examiner/challenge prompt. */
function extractElement(prompt: string): string {
  const m = prompt.match(/\bE[1-8]\b/);
  return m ? m[0] : "E1";
}

/**
 * Extract the rendered dossier lines from a gradeCell/framing prompt. All four prompt builders
 * (buildScorerPrompt, buildExaminerPrompt, buildReconcilePrompt, buildChallengePrompt) embed a
 * section starting with "DOSSIER" followed by the numbered lines, one per line, sections joined
 * by "\n\n" (numberedDossier itself joins lines with a single "\n").
 */
function extractDossierLines(prompt: string): string[] {
  const section = prompt.split("\n\n").find((s) => s.startsWith("DOSSIER"));
  if (!section) return [];
  return section.split("\n").slice(1);
}

/**
 * numberedDossier (gradeCell.ts) only prepends "N: " to lines that do NOT already start with
 * `\d+[.:]\s` (real-subject dossier lines from formatLine already start with "N. ", so they pass
 * through unchanged and rendered text === the original dossierLines entry; trap dossier lines have
 * no such prefix, so numberedDossier adds "N: ", which must be stripped back off to recover the
 * original text this mock must quote to satisfy checkCitations).
 */
function rawDossierLine(renderedLine: string): string {
  return renderedLine.replace(/^\d+:\s/, "");
}

/** A single valid citation (line 1) against whatever dossier the prompt embeds, or none. */
function firstCitation(prompt: string): { line: number; quote: string }[] {
  const lines = extractDossierLines(prompt);
  if (lines.length === 0) return [];
  const raw = rawDossierLine(lines[0]);
  if (raw.trim() === "") return [];
  return [{ line: 1, quote: raw }];
}

/**
 * A second deterministic dry-run judge whose scorer/adjudicator scores are a pure function of
 * (judgeId, element) — see VARIED_SCORE_TABLE. Unlike makeDryRunJudge (all-"na", used for the
 * hermetic CLI path), this judge produces real spread: some element/judge pairs materially
 * disagree (exercising the reconciler) and some agree at 4 or 5 (exercising the examiner +
 * challenge adjudicator via the "high-score" challenge gate). Citations always land on dossier
 * line 1 with the exact original line text, so cite-check never voids a score. The examiner
 * always raises one objection citing line 1 (also always cite-check-valid), so any triggered
 * challenge always reaches the challenge adjudicator.
 */
export function makeVariedDryRunJudge(id: string): JudgeClient {
  return {
    id,
    model: `${id}-varied-dryrun`,
    call(opts: JudgeCallOptions): Promise<JudgeResponse> {
      const required = Array.isArray(opts.schema.required) ? (opts.schema.required as string[]) : [];
      const modelVersion = `${id}-varied-dryrun`;
      let json: unknown;
      if (required.includes("objections")) {
        const citations = firstCitation(opts.prompt);
        json = {
          objections:
            citations.length > 0
              ? [{ kind: "overcredit", claim: `deterministic varied-judge objection (${id})`, citations }]
              : [],
        };
      } else if (required.includes("rulings")) {
        const element = extractElement(opts.prompt);
        // Wire format (JSON schema over the API boundary): finalScore is a STRING ("1"-"5" | "na").
        json = { rulings: [], finalScore: elementScoreToWire(variedScore(id, element)) };
      } else {
        const element = extractElement(opts.prompt);
        const score = variedScore(id, element);
        const citations = score === "na" ? [] : firstCitation(opts.prompt);
        // Wire format (JSON schema over the API boundary): score is a STRING ("1"-"5" | "na").
        json = {
          score: elementScoreToWire(score),
          citations,
          justification: `deterministic varied score for ${id}/${element}`,
        };
      }
      return Promise.resolve({ json, modelVersion, raw: {} });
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
  /**
   * Optional sync override for per-subject channel summaries, taking priority over both the
   * dry-run default (dryRunChannelSummaries) and the live harvest hook. Exists so tests can
   * exercise the empty-dossier skip path (see "runBench — skips subjects with an empty
   * (deferred-only) dossier" in bench.test.ts) without wiring a full live harvest.
   */
  channelSummaries?: (subject: Subject) => ChannelSummary[];
}

export interface BenchResult {
  indexPath: string;
  trapsReportPath: string;
  judgeQualityPath: string;
  dossierKeyPath: string;
  realRecordCount: number;
  trapRecordCount: number;
  /** Subjects whose harvested channels yielded an empty dossier (e.g. only deferred channels
   * with no gradable evidence) and were skipped before any judge call. */
  skippedSubjects: { subjectId: string; reason: string }[];
}

interface GradableUnit {
  subjectId: string;
  dossierLines: string[];
  isTrap: boolean;
  /** Elements to grade for this unit: all of ELEMENTS for real subjects; for traps, only the
   * elements named in the trap's own expectations (a trap's other elements say nothing about the
   * trap, so grading them would be pure live-run cost with no calibration signal). */
  elements: readonly string[];
}

export async function runBench(opts: RunBenchOptions): Promise<BenchResult> {
  const sampleRate = opts.sampleRate ?? 0;
  const framingSampleFraction = opts.framingSampleFraction ?? 0.15;

  // 1. Harvest -> per-subject channel summaries. A subject whose channels yield an EMPTY dossier
  //    (e.g. only deferred channels — x/openalex/blog harvesters not yet implemented) has no
  //    gradable evidence: skip it here, before any judge call, rather than burning live judge
  //    calls grading an all-blank dossier.
  const dossierInputs: SubjectDossierInput[] = [];
  const skippedSubjects: { subjectId: string; reason: string }[] = [];
  for (const subject of opts.subjects) {
    let summaries: ChannelSummary[];
    if (opts.channelSummaries) {
      summaries = opts.channelSummaries(subject);
    } else if (opts.dryRun) {
      summaries = dryRunChannelSummaries(subject);
    } else {
      if (!opts.harvest) throw new Error("live run requires opts.harvest (or pass dryRun: true)");
      summaries = await opts.harvest(subject, opts.now, opts.githubToken);
    }
    if (summaries.length === 0) {
      const reason = "only deferred channels; no gradable evidence";
      console.error(`skipping subject "${subject.id}": ${reason}`);
      skippedSubjects.push({ subjectId: subject.id, reason });
      continue;
    }
    dossierInputs.push({ subjectId: subject.id, summaries });
  }

  // 2. Blinded dossiers + key (real subjects only).
  const { dossiers, key } = buildDossiers(dossierInputs, opts.seed);

  // 3. Gradable units: real (blind id) + traps (subjectId = trapId; never enters the prompt, so
  //    blinding is structurally intact — buildScorerPrompt uses only cell.element + dossierLines).
  const units: GradableUnit[] = [
    ...dossiers.map((d) => ({ subjectId: d.blindId, dossierLines: d.lines, isTrap: false, elements: ELEMENTS })),
    ...opts.trapDossiers.map((t) => ({
      subjectId: t.trapId,
      dossierLines: t.dossierLines,
      isTrap: true,
      elements: [...new Set(t.expectations.map((e) => e.element))],
    })),
  ];

  // 4. Grade every unit x element.
  const realRecords: CellRecord[] = [];
  const trapRecords: CellRecord[] = [];
  let cellIndex = 0;
  for (const unit of units) {
    for (const element of unit.elements) {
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
  assertNoTrapInPublishedIndex(realRecords);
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
    skippedSubjects,
  };
}

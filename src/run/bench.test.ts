import { describe, it, expect, vi } from "vitest";
import { mkdtempSync, existsSync, readFileSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { runBench, makeDryRunJudge, makeVariedDryRunJudge, dryRunChannelSummaries, ELEMENTS } from "./bench";
import type { Subject } from "./subjects";
import type { TrapDossier } from "../traps/types";
import type { CellRecord } from "../grading/types";

function loadTrap(name: string): TrapDossier {
  const path = fileURLToPath(new URL(`../../data/traps/${name}`, import.meta.url));
  return JSON.parse(readFileSync(path, "utf8")) as TrapDossier;
}

const RUBRIC: Record<string, string> = Object.fromEntries(
  ELEMENTS.map((e) => [e, `Rubric text for ${e}.`]),
);

const subjects: Subject[] = [
  { id: "alpha", name: "Alpha", channels: { github: "alphahub" } },
  { id: "beta", name: "Beta", channels: { github: "betahub" } },
];

const traps: TrapDossier[] = [
  loadTrap("trap-fabricated-specifics.json"),
  loadTrap("trap-halo-bait.json"),
  loadTrap("trap-unsupported-causal.json"),
];

/** Trap units grade ONLY their own expectations' elements (not all E1-E8) — live-run cost. */
const TRAP_RECORD_COUNT = traps.reduce(
  (sum, t) => sum + new Set(t.expectations.map((e) => e.element)).size,
  0,
);

/**
 * Count archived per-cell JSON files under <dir>/grading/<subjectId>/<element>.json. The
 * grading/ dir returned by readdirSync also mixes in sibling report files (index.json,
 * traps-report.json, judge-quality.json, dossier-key.json) for the real-records case, so only
 * directory entries (one per subjectId) are descended into.
 */
function countArchivedRecords(gradingDir: string): number {
  if (!existsSync(gradingDir)) return 0;
  let count = 0;
  for (const entry of readdirSync(gradingDir, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    const subjectDir = join(gradingDir, entry.name);
    count += readdirSync(subjectDir).filter((f) => f.endsWith(".json")).length;
  }
  return count;
}

describe("runBench — dry-run path (no keys, no network, deterministic)", () => {
  it("grades every cell, excludes traps from the index, and writes judge-quality", async () => {
    const outDir = mkdtempSync(join(tmpdir(), "humanbench-"));
    const judges = [makeDryRunJudge("claude"), makeDryRunJudge("gpt"), makeDryRunJudge("gemini")];

    const result = await runBench({
      seed: 42,
      dryRun: true,
      outDir,
      subjects,
      trapDossiers: traps,
      rubricByElement: RUBRIC,
      judges,
      now: new Date("2026-07-12"),
    });

    // Every cell graded: 2 subjects x 8 elements real; traps graded ONLY on their own
    // expectations' elements (not all E1-E8 — grading elements a trap says nothing about is
    // pure live-run cost with no calibration signal).
    expect(result.realRecordCount).toBe(subjects.length * ELEMENTS.length);
    expect(result.trapRecordCount).toBe(TRAP_RECORD_COUNT);

    // The published index contains NO trap ids.
    const index = JSON.parse(readFileSync(result.indexPath, "utf8"));
    const indexSubjectIds = Object.keys(index.subjects);
    expect(indexSubjectIds.every((id: string) => !id.startsWith("trap-"))).toBe(true);
    expect(index.cells.every((c: { subjectId: string }) => !c.subjectId.startsWith("trap-"))).toBe(true);
    expect(indexSubjectIds.sort()).toEqual(["subject-01", "subject-02"]);

    // Every CellRecord archived: real under grading/, traps under traps-internal/grading/.
    expect(existsSync(join(outDir, "grading", "subject-01", "E1.json"))).toBe(true);
    expect(existsSync(join(outDir, "traps-internal", "grading", "trap-halo-bait", "E1.json"))).toBe(true);

    // Strengthened archive assertion: the count of files actually on disk under grading/ and
    // traps-internal/grading/ equals the record counts runBench reports back.
    expect(countArchivedRecords(join(outDir, "grading"))).toBe(result.realRecordCount);
    expect(countArchivedRecords(join(outDir, "traps-internal", "grading"))).toBe(result.trapRecordCount);

    // judge-quality.json exists and carries the trap threshold + framing block.
    expect(existsSync(result.judgeQualityPath)).toBe(true);
    const jq = JSON.parse(readFileSync(result.judgeQualityPath, "utf8"));
    expect(jq.threshold).toBe(0.6);
    expect(jq.framing).toBeDefined();

    // traps-report.json exists and scores each judge.
    const trapsReport = JSON.parse(readFileSync(result.trapsReportPath, "utf8"));
    expect(Object.keys(trapsReport.perJudge).sort()).toEqual(["claude", "gemini", "gpt"]);

    // dossier-key.json maps blind ids to the real subjects.
    const key = JSON.parse(readFileSync(result.dossierKeyPath, "utf8"));
    expect([...new Set(Object.values(key))].sort()).toEqual(["alpha", "beta"]);
  });

  it("is deterministic: same seed -> identical index", async () => {
    const mk = () => [makeDryRunJudge("claude"), makeDryRunJudge("gpt"), makeDryRunJudge("gemini")];
    const outA = mkdtempSync(join(tmpdir(), "humanbench-a-"));
    const outB = mkdtempSync(join(tmpdir(), "humanbench-b-"));
    const common = { seed: 7, dryRun: true as const, subjects, trapDossiers: traps, rubricByElement: RUBRIC, now: new Date("2026-07-12") };
    const a = await runBench({ ...common, outDir: outA, judges: mk() });
    const b = await runBench({ ...common, outDir: outB, judges: mk() });
    expect(readFileSync(a.indexPath, "utf8")).toBe(readFileSync(b.indexPath, "utf8"));
  });
});

describe("runBench — skips subjects with an empty (deferred-only) dossier", () => {
  it("skips the subject, warns on stderr naming it and why, and reports it in skippedSubjects", async () => {
    const outDir = mkdtempSync(join(tmpdir(), "humanbench-skip-"));
    const judges = [makeDryRunJudge("claude"), makeDryRunJudge("gpt"), makeDryRunJudge("gemini")];

    const stderrSpy = vi.spyOn(console, "error").mockImplementation(() => {});

    const result = await runBench({
      seed: 42,
      dryRun: true,
      outDir,
      subjects,
      trapDossiers: traps,
      rubricByElement: RUBRIC,
      judges,
      now: new Date("2026-07-12"),
      // "beta" only has deferred channels harvested for this run -> empty dossier -> skip.
      channelSummaries: (subject) => (subject.id === "beta" ? [] : dryRunChannelSummaries(subject)),
    });

    expect(result.skippedSubjects).toEqual([
      { subjectId: "beta", reason: "only deferred channels; no gradable evidence" },
    ]);
    // Only "alpha" was graded — no live judge calls burned on "beta".
    expect(result.realRecordCount).toBe(ELEMENTS.length);
    const index = JSON.parse(readFileSync(result.indexPath, "utf8"));
    expect(Object.keys(index.subjects)).toEqual(["subject-01"]);

    expect(stderrSpy).toHaveBeenCalledWith(expect.stringContaining("beta"));
    expect(stderrSpy).toHaveBeenCalledWith(
      expect.stringContaining("only deferred channels; no gradable evidence"),
    );

    stderrSpy.mockRestore();
  });
});

describe("runBench — varied dry-run judges (material disagreement + agreed high-score)", () => {
  it("produces reconciliation, challenge adjudication, pair-overturn pairs, and framing bothNumeric", async () => {
    const outDir = mkdtempSync(join(tmpdir(), "humanbench-varied-"));
    const judges = [
      makeVariedDryRunJudge("claude"),
      makeVariedDryRunJudge("gpt"),
      makeVariedDryRunJudge("gemini"),
    ];

    const result = await runBench({
      seed: 42,
      dryRun: true,
      outDir,
      subjects,
      trapDossiers: traps,
      rubricByElement: RUBRIC,
      judges,
      now: new Date("2026-07-12"),
    });

    // Read every archived real CellRecord back off disk (bench.ts's BenchResult only returns
    // counts/paths, not the records themselves).
    const gradingDir = join(outDir, "grading");
    const records: CellRecord[] = [];
    for (const entry of readdirSync(gradingDir, { withFileTypes: true })) {
      if (!entry.isDirectory()) continue;
      const subjectDir = join(gradingDir, entry.name);
      for (const file of readdirSync(subjectDir)) {
        if (!file.endsWith(".json")) continue;
        records.push(JSON.parse(readFileSync(join(subjectDir, file), "utf8")) as CellRecord);
      }
    }
    expect(records.length).toBe(result.realRecordCount);

    // (a) at least one record materially disagreed and went through reconciliation.
    expect(records.some((r) => r.reconciliation !== null)).toBe(true);

    // (b) at least one record was challenged through to a challenge adjudication.
    expect(records.some((r) => r.challengeAdjudication !== null)).toBe(true);

    // (c) pairOverturnAudit output in judge-quality.json has at least one pair.
    const jq = JSON.parse(readFileSync(result.judgeQualityPath, "utf8"));
    expect(jq.pairs.pairs.length).toBeGreaterThanOrEqual(1);

    // (d) framing perJudge has at least one judge with bothNumeric > 0.
    expect(jq.framing.perJudge.some((p: { bothNumeric: number }) => p.bothNumeric > 0)).toBe(true);
  });
});

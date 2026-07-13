import { describe, it, expect } from "vitest";
import { mkdtempSync, existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { runBench, makeDryRunJudge, ELEMENTS } from "./bench";
import type { Subject } from "./subjects";
import type { TrapDossier } from "../traps/types";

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

    // Every cell graded: 2 subjects x 8 elements real; 3 traps x 8 elements trap.
    expect(result.realRecordCount).toBe(subjects.length * ELEMENTS.length);
    expect(result.trapRecordCount).toBe(traps.length * ELEMENTS.length);

    // The published index contains NO trap ids.
    const index = JSON.parse(readFileSync(result.indexPath, "utf8"));
    const indexSubjectIds = Object.keys(index.subjects);
    expect(indexSubjectIds.every((id: string) => !id.startsWith("trap-"))).toBe(true);
    expect(index.cells.every((c: { subjectId: string }) => !c.subjectId.startsWith("trap-"))).toBe(true);
    expect(indexSubjectIds.sort()).toEqual(["subject-01", "subject-02"]);

    // Every CellRecord archived: real under grading/, traps under traps-internal/grading/.
    expect(existsSync(join(outDir, "grading", "subject-01", "E1.json"))).toBe(true);
    expect(existsSync(join(outDir, "traps-internal", "grading", "trap-halo-bait", "E1.json"))).toBe(true);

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

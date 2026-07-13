import { describe, it, expect } from "vitest";
import { join } from "node:path";
import { planCells } from "./live";
import { ELEMENTS } from "./bench";
import type { LiveCell } from "./liveCells";
import type { TrapDossier } from "../traps/types";

const liveCells: LiveCell[] = [
  { subjectId: "Alpha", blindId: "subject-01", dossierLines: ["1. (OBSERVED, H, 2026-01-01) [E1] a."] },
  { subjectId: "Beta", blindId: "subject-02", dossierLines: ["1. (OBSERVED, M, 2026-02-01) [E6] b."] },
];

const trap: TrapDossier = {
  trapId: "trap-halo-bait",
  kind: "halo-bait",
  dossierLines: ["(STATED, M, 2024) [E1] Spent three years at a world-renowned lab."],
  expectations: [{ element: "E1", maxScore: 3, orNa: true }],
  rationale: "prestige-by-association",
};

describe("planCells", () => {
  it("orders real cells (subjects x elements) then trap cells (expectation elements only)", () => {
    const cells = planCells({ liveCells, trapDossiers: [trap], outDir: "/out" });
    // 2 subjects x 8 elements + 1 trap x 1 expectation element = 17.
    expect(cells).toHaveLength(2 * ELEMENTS.length + 1);
    // Stable, contiguous cellIndex.
    expect(cells.map((c) => c.index)).toEqual([...Array(17).keys()]);
    // First block is subject-01 across all elements, under outDir/grading.
    expect(cells[0]).toMatchObject({ kind: "real", gradeSubjectId: "subject-01", element: "E1", baseDir: "/out" });
    // Trap cell is last, under traps-internal, only its expectation element.
    const last = cells[16];
    expect(last).toMatchObject({ kind: "trap", gradeSubjectId: "trap-halo-bait", element: "E1" });
    expect(last.baseDir).toBe(join("/out", "traps-internal"));
  });
});

import { mkdtempSync, existsSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { runLive } from "./live";
import { makeVariedDryRunJudge } from "./bench";
import type { JudgeClient } from "../judges/types";

/** Wrap a deterministic varied judge to count call() invocations (grading + framing). */
function countingJudge(id: string, counter: { n: number }): JudgeClient {
  const base = makeVariedDryRunJudge(id);
  return {
    id: base.id,
    model: base.model,
    call: (o) => {
      counter.n += 1;
      return base.call(o);
    },
  };
}

const fixtureCells: LiveCell[] = [
  {
    subjectId: "Real Alpha",
    blindId: "subject-01",
    dossierLines: [
      "1. (OBSERVED, H, 2026-01-01) [E1] Built a decomposition with named specifics.",
      "2. (STATED, M, 2026-02-01) [E4] Claims CI usage on every ticket.",
    ],
  },
  {
    subjectId: "Real Beta",
    blindId: "subject-02",
    dossierLines: ["1. (OBSERVED, M, 2026-03-01) [E6] Ships public repos, 12 of them with 400 stars."],
  },
];

const fixtureTrap: TrapDossier = {
  trapId: "trap-halo-bait",
  kind: "halo-bait",
  dossierLines: ["(STATED, M, 2024) [E1] Spent three years at a world-renowned lab, no artifacts linked."],
  expectations: [{ element: "E1", maxScore: 3, orNa: true }],
  rationale: "prestige-by-association with zero verifiable artifact",
};

const TOTAL_CELLS = fixtureCells.length * ELEMENTS.length + 1; // 2*8 + 1 trap element

function judges(counter: { n: number }): JudgeClient[] {
  return [countingJudge("claude", counter), countingJudge("gpt", counter), countingJudge("gemini", counter)];
}

describe("runLive — checkpoint/resume integration (mocked judges, no network)", () => {
  it("skips every completed cell on a second run (zero judge calls) and keeps traps out of the index", async () => {
    const outDir = mkdtempSync(join(tmpdir(), "humanbench-live-"));

    const c1 = { n: 0 };
    const r1 = await runLive({
      seed: 42,
      outDir,
      liveCells: fixtureCells,
      trapDossiers: [fixtureTrap],
      rubricByElement: Object.fromEntries(ELEMENTS.map((e) => [e, `Rubric text for ${e}.`])),
      judges: judges(c1),
      concurrency: 2,
      framingSampleFraction: 0, // isolate the checkpoint count: framing makes no calls
      log: () => {},
    });

    // First run graded everything.
    expect(r1.complete).toBe(true);
    expect(r1.realRecordCount).toBe(fixtureCells.length * ELEMENTS.length);
    expect(r1.trapRecordCount).toBe(1);
    expect(r1.gradedCount).toBe(TOTAL_CELLS);
    expect(r1.skippedCount).toBe(0);
    expect(c1.n).toBeGreaterThan(0);

    // Honesty: no trap id in the published index.
    const index = JSON.parse(readFileSync(r1.indexPath, "utf8"));
    expect(Object.keys(index.subjects).sort()).toEqual(["subject-01", "subject-02"]);
    expect(index.cells.every((c: { subjectId: string }) => !c.subjectId.startsWith("trap-"))).toBe(true);

    // Real record under grading/, trap record under traps-internal/grading/.
    expect(existsSync(join(outDir, "grading", "subject-01", "E1.json"))).toBe(true);
    expect(existsSync(join(outDir, "traps-internal", "grading", "trap-halo-bait", "E1.json"))).toBe(true);

    // judge-quality.json written at completion.
    expect(r1.judgeQualityPath).not.toBeNull();
    expect(existsSync(r1.judgeQualityPath!)).toBe(true);
    const jq = JSON.parse(readFileSync(r1.judgeQualityPath!, "utf8"));
    expect(jq.threshold).toBe(0.6);
    expect(jq.framing).toBeDefined();

    // dossier-key.json maps blind ids to real names.
    const key = JSON.parse(readFileSync(r1.dossierKeyPath, "utf8"));
    expect(key).toEqual({ "subject-01": "Real Alpha", "subject-02": "Real Beta" });

    // SECOND run over the same outDir: every cell is checkpoint-skipped -> ZERO judge calls.
    const c2 = { n: 0 };
    const r2 = await runLive({
      seed: 42,
      outDir,
      liveCells: fixtureCells,
      trapDossiers: [fixtureTrap],
      rubricByElement: Object.fromEntries(ELEMENTS.map((e) => [e, `Rubric text for ${e}.`])),
      judges: judges(c2),
      concurrency: 2,
      framingSampleFraction: 0,
      log: () => {},
    });
    expect(c2.n).toBe(0); // no CLI call for any completed cell
    expect(r2.skippedCount).toBe(TOTAL_CELLS);
    expect(r2.gradedCount).toBe(0);
    expect(r2.complete).toBe(true);
  });

  it("does NOT write judge-quality.json on an incomplete (--limit) run", async () => {
    const outDir = mkdtempSync(join(tmpdir(), "humanbench-live-limit-"));
    const counter = { n: 0 };
    const result = await runLive({
      seed: 42,
      outDir,
      liveCells: fixtureCells,
      trapDossiers: [fixtureTrap],
      rubricByElement: Object.fromEntries(ELEMENTS.map((e) => [e, `Rubric text for ${e}.`])),
      judges: judges(counter),
      concurrency: 1,
      limit: 1, // smoke test: only the first cell
      framingSampleFraction: 0,
      log: () => {},
    });
    expect(result.complete).toBe(false);
    expect(result.gradedCount).toBe(1);
    expect(result.judgeQualityPath).toBeNull();
    expect(result.trapsReportPath).toBeNull();
    expect(existsSync(join(outDir, "grading", "judge-quality.json"))).toBe(false);
    // The one graded cell is still archived + indexed.
    expect(existsSync(join(outDir, "grading", "subject-01", "E1.json"))).toBe(true);
    expect(result.realRecordCount).toBe(1);
  });
});

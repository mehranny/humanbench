import { describe, it, expect } from "vitest";
import { mkdtempSync, existsSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { writeCellRecord, writeGradingIndex } from "./archive";
import type { CellRecord, ElementScore } from "./types";

function record(subjectId: string, element: string, over: Partial<CellRecord> = {}): CellRecord {
  const final = (over.finalScore ?? 3) as ElementScore;
  return {
    cell: { subjectId, element },
    scores: [
      { cell: { subjectId, element }, score: final, citations: [], justification: "j", judgeId: "claude", modelVersion: "m", voided: false },
      { cell: { subjectId, element }, score: final, citations: [], justification: "j", judgeId: "gpt", modelVersion: "m", voided: false },
    ],
    materialDisagreement: false,
    reconciliation: null,
    challenged: false,
    challengeReason: null,
    objections: null,
    examinerJudgeId: null,
    examinerModelVersion: null,
    rejectedObjections: null,
    challengeAdjudication: null,
    finalScore: final,
    roles: { scorers: ["claude", "gpt"], reconciler: null, examiner: null, challengeAdjudicator: null },
    seed: 5,
    ...over,
  };
}

describe("writeCellRecord", () => {
  it("writes grading/<subjectId>/<element>.json pretty-printed", () => {
    const base = mkdtempSync(join(tmpdir(), "hb-grade-"));
    const file = writeCellRecord(record("subject-01", "E1"), base);
    expect(file).toBe(join(base, "grading", "subject-01", "E1.json"));
    expect(existsSync(file)).toBe(true);
    const back = JSON.parse(readFileSync(file, "utf8"));
    expect(back.cell).toEqual({ subjectId: "subject-01", element: "E1" });
    expect(back.finalScore).toBe(3);
    expect(readFileSync(file, "utf8")).toContain("\n  "); // pretty-printed
  });

  it("persists examinerModelVersion and rejectedObjections for a challenged cell", () => {
    const base = mkdtempSync(join(tmpdir(), "hb-grade2-"));
    const r = record("subject-04", "E3", {
      finalScore: 4,
      challenged: true,
      challengeReason: "high-score",
      examinerJudgeId: "gpt",
      examinerModelVersion: "gpt-model-v1",
      objections: [{ kind: "overcredit", claim: "c", citations: [{ line: 1, quote: "q" }] }],
      rejectedObjections: [{ kind: "miscite", claim: "dropped", citations: [{ line: 2, quote: "bad" }] }],
      challengeAdjudication: {
        rulings: [{ upheld: true, reason: "r" }],
        finalScore: 4,
        changed: false,
        adjudicatorJudgeId: "gemini",
        modelVersion: "m",
      },
      roles: { scorers: ["claude", "gpt"], reconciler: null, examiner: "gpt", challengeAdjudicator: "gemini" },
    });
    const file = writeCellRecord(r, base);
    const back = JSON.parse(readFileSync(file, "utf8"));
    expect(back.examinerModelVersion).toBe("gpt-model-v1");
    expect(back.rejectedObjections).toEqual([{ kind: "miscite", claim: "dropped", citations: [{ line: 2, quote: "bad" }] }]);
  });

  it("persists a null challengeAdjudicator when the adjudicator was short-circuited", () => {
    const base = mkdtempSync(join(tmpdir(), "hb-grade3-"));
    const r = record("subject-05", "E1", {
      challenged: true,
      challengeReason: "sampled",
      examinerJudgeId: "gpt",
      examinerModelVersion: "gpt-model-v1",
      objections: [],
      rejectedObjections: [{ kind: "na-dodge", claim: "dropped", citations: [{ line: 1, quote: "q" }] }],
      challengeAdjudication: null,
      roles: { scorers: ["claude", "gpt"], reconciler: null, examiner: "gpt", challengeAdjudicator: null },
    });
    const file = writeCellRecord(r, base);
    const back = JSON.parse(readFileSync(file, "utf8"));
    expect(back.roles.challengeAdjudicator).toBeNull();
    expect(back.challengeAdjudication).toBeNull();
  });
});

describe("writeGradingIndex", () => {
  it("summarizes finals, rates, and lists every cell (O3a contract)", () => {
    const base = mkdtempSync(join(tmpdir(), "hb-index-"));
    const records: CellRecord[] = [
      record("subject-01", "E1", { finalScore: 4 }),
      record("subject-01", "E2", { finalScore: "na" }),
      record("subject-02", "E1", {
        finalScore: 3,
        materialDisagreement: true,
        reconciliation: {
          rulings: [{ upheld: true, reason: "r" }],
          finalScore: 3,
          changed: true,
          adjudicatorJudgeId: "gemini",
          modelVersion: "m",
        },
      }),
      record("subject-02", "E2", {
        finalScore: 4,
        challenged: true,
        challengeReason: "high-score",
        examinerJudgeId: "gpt",
        examinerModelVersion: "m",
        objections: [],
        rejectedObjections: [],
        challengeAdjudication: {
          rulings: [{ upheld: false, reason: "r" }],
          finalScore: 4,
          changed: true,
          adjudicatorJudgeId: "gemini",
          modelVersion: "m",
        },
      }),
    ];
    const file = writeGradingIndex(records, base);
    expect(file).toBe(join(base, "grading", "index.json"));
    const index = JSON.parse(readFileSync(file, "utf8"));

    expect(index.count).toBe(4);
    expect(index.subjects["subject-01"]).toEqual({ E1: 4, E2: "na" });
    expect(index.subjects["subject-02"]).toEqual({ E1: 3, E2: 4 });

    expect(index.disagreementRate).toBeCloseTo(0.25);
    expect(index.challengeRate).toBeCloseTo(0.25);
    expect(index.changeAfterChallengeRate).toBeCloseTo(1);

    // O3a: every written record's cell appears in index.cells.
    const inIndex = new Set(index.cells.map((c: { subjectId: string; element: string }) => `${c.subjectId}/${c.element}`));
    for (const r of records) expect(inIndex.has(`${r.cell.subjectId}/${r.cell.element}`)).toBe(true);
    expect(index.cells).toHaveLength(4);
  });

  it("reports a zero change-after-challenge rate when nothing was challenged", () => {
    const base = mkdtempSync(join(tmpdir(), "hb-index2-"));
    const file = writeGradingIndex([record("subject-03", "E1")], base);
    const index = JSON.parse(readFileSync(file, "utf8"));
    expect(index.challengeRate).toBe(0);
    expect(index.changeAfterChallengeRate).toBe(0);
  });
});

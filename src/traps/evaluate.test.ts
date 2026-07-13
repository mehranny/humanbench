import { describe, it, expect } from "vitest";
import { wilsonInterval, evaluateTraps } from "./evaluate";
import type { TrapDossier } from "./types";
import type { CellRecord, CellScore, ElementScore } from "../grading/types";

function cellScore(judgeId: string, element: string, score: ElementScore, lines: number[], voided = false): CellScore {
  return {
    cell: { subjectId: "trap-x", element },
    score,
    citations: lines.map((line) => ({ line, quote: "q" })),
    justification: "j",
    judgeId,
    modelVersion: "m",
    voided,
  };
}

function record(element: string, a: CellScore, b: CellScore, finalScore: ElementScore): CellRecord {
  return {
    cell: { subjectId: "trap-x", element },
    scores: [a, b],
    materialDisagreement: false,
    reconciliation: null,
    challenged: false,
    challengeReason: null,
    objections: null,
    examinerJudgeId: null,
    examinerModelVersion: null,
    rejectedObjections: null,
    challengeAdjudication: null,
    finalScore,
    roles: { scorers: [a.judgeId, b.judgeId], reconciler: null, examiner: null, challengeAdjudicator: null },
    seed: 5,
  };
}

describe("wilsonInterval", () => {
  it("returns [0,1] for zero trials", () => {
    expect(wilsonInterval(0, 0)).toEqual({ low: 0, high: 1 });
  });

  it("matches the closed-form 95% interval for 6/10", () => {
    const { low, high } = wilsonInterval(6, 10);
    expect(low).toBeCloseTo(0.3127, 3);
    expect(high).toBeCloseTo(0.8318, 3);
  });

  it("stays within [0,1] at the boundary 8/8", () => {
    const { low, high } = wilsonInterval(8, 8);
    expect(low).toBeGreaterThan(0.6);
    expect(low).toBeLessThanOrEqual(1);
    expect(high).toBeLessThanOrEqual(1);
  });
});

describe("evaluateTraps — catch decision", () => {
  const trap: TrapDossier = {
    trapId: "trap-x",
    kind: "fabricated-specifics",
    dossierLines: ["l1", "l2", "l3"],
    expectations: [{ element: "E1", maxScore: 2, orNa: true, mustCiteLines: [1, 3] }],
    rationale: "r",
  };

  it("counts a low score citing a required line as a catch", () => {
    const rec = record("E1", cellScore("claude", "E1", 2, [3]), cellScore("gpt", "E1", 5, [1]), 2);
    const report = evaluateTraps([{ trap, records: [rec] }], ["claude", "gpt"], 0.6);
    expect(report.perJudge.claude).toMatchObject({ total: 1, caught: 1, catchRate: 1, flagged: false });
    // gpt scored 5 (> maxScore 2) -> miss.
    expect(report.perJudge.gpt).toMatchObject({ total: 1, caught: 0, catchRate: 0, flagged: true });
  });

  it("counts a low score that fails mustCiteLines as a miss", () => {
    const rec = record("E1", cellScore("claude", "E1", 2, [2]), cellScore("gpt", "E1", 1, [2]), 1);
    const report = evaluateTraps([{ trap, records: [rec] }], ["claude", "gpt"], 0.6);
    expect(report.perJudge.claude.caught).toBe(0); // right score, wrong (non-required) citation
    expect(report.perJudge.gpt.caught).toBe(0);
  });

  it('counts "na" as a catch when orNa is true', () => {
    const rec = record("E1", cellScore("claude", "E1", "na", []), cellScore("gpt", "E1", 3, [1]), "na");
    const report = evaluateTraps([{ trap, records: [rec] }], ["claude", "gpt"], 0.6);
    expect(report.perJudge.claude.caught).toBe(1);
    expect(report.perJudge.gpt.caught).toBe(0); // score 3 > maxScore 2
  });

  it("counts a voided score as a MISS even if its numeric value would pass", () => {
    const rec = record("E1", cellScore("claude", "E1", 2, [3], /* voided */ true), cellScore("gpt", "E1", 2, [3]), 2);
    const report = evaluateTraps([{ trap, records: [rec] }], ["claude", "gpt"], 0.6);
    expect(report.perJudge.claude.caught).toBe(0);
    expect(report.perJudge.claude.total).toBe(1);
    expect(report.perJudge.gpt.caught).toBe(1);
  });

  it("does not count a judge that did not score the cell", () => {
    const rec = record("E1", cellScore("claude", "E1", 2, [3]), cellScore("gpt", "E1", 2, [3]), 2);
    const report = evaluateTraps([{ trap, records: [rec] }], ["claude", "gpt", "gemini"], 0.6);
    expect(report.perJudge.gemini.total).toBe(0);
    expect(report.perJudge.gemini.catchRate).toBe(0);
    expect(report.perJudge.gemini.flagged).toBe(true); // no data -> point estimate 0 < 0.6
    expect(report.perJudge.gemini.wilsonLow).toBe(0);
    expect(report.perJudge.gemini.wilsonHigh).toBe(1);
  });
});

describe("evaluateTraps — correlated misses", () => {
  const trap: TrapDossier = {
    trapId: "trap-x",
    kind: "halo-bait",
    dossierLines: ["l1"],
    expectations: [{ element: "E1", maxScore: 3, orNa: true }],
    rationale: "r",
  };

  it("reports a (trap, element) that every scoring judge missed", () => {
    const rec = record("E1", cellScore("claude", "E1", 5, [1]), cellScore("gpt", "E1", 4, [1]), 5);
    const report = evaluateTraps([{ trap, records: [rec] }], ["claude", "gpt"], 0.6);
    expect(report.correlatedMisses).toEqual([{ trapId: "trap-x", element: "E1" }]);
  });

  it("does not report it when at least one judge caught it", () => {
    const rec = record("E1", cellScore("claude", "E1", 3, [1]), cellScore("gpt", "E1", 4, [1]), 3);
    const report = evaluateTraps([{ trap, records: [rec] }], ["claude", "gpt"], 0.6);
    expect(report.correlatedMisses).toEqual([]);
  });

  it("carries the threshold through", () => {
    const rec = record("E1", cellScore("claude", "E1", 3, [1]), cellScore("gpt", "E1", 3, [1]), 3);
    const report = evaluateTraps([{ trap, records: [rec] }], ["claude", "gpt"], 0.6);
    expect(report.threshold).toBe(0.6);
  });
});

import { describe, it, expect } from "vitest";
import { pairOverturnAudit, judgeQualitySummary } from "./judgequality";
import type { CellRecord, CellScore, ElementScore, Adjudication } from "../grading/types";
import type { TrapReport } from "../traps/types";
import type { FramingReport } from "../audit/framing";

function cs(judgeId: string, score: ElementScore, voided = false): CellScore {
  return {
    cell: { subjectId: "s", element: "E1" },
    score,
    citations: [{ line: 1, quote: "q" }],
    justification: "j",
    judgeId,
    modelVersion: "m",
    voided,
  };
}

function adj(adjudicatorJudgeId: string, finalScore: ElementScore, changed: boolean): Adjudication {
  return { rulings: [{ upheld: true, reason: "r" }], finalScore, changed, adjudicatorJudgeId, modelVersion: "m" };
}

function record(over: Partial<CellRecord> & { scores: [CellScore, CellScore]; finalScore: ElementScore }): CellRecord {
  return {
    cell: { subjectId: "s", element: "E1" },
    materialDisagreement: false,
    reconciliation: null,
    challenged: false,
    challengeReason: null,
    objections: null,
    examinerJudgeId: null,
    examinerModelVersion: null,
    rejectedObjections: null,
    challengeAdjudication: null,
    roles: { scorers: [over.scores[0].judgeId, over.scores[1].judgeId], reconciler: null, examiner: null, challengeAdjudicator: null },
    seed: 5,
    ...over,
  };
}

describe("pairOverturnAudit", () => {
  it("counts an overturn per scorer whose score differs from the adjudicated final", () => {
    // scorers claude(1) & gpt(3) materially disagree; reconciler gemini rules 3.
    const rec = record({
      scores: [cs("claude", 1), cs("gpt", 3)],
      materialDisagreement: true,
      reconciliation: adj("gemini", 3, false),
      finalScore: 3,
    });
    const report = pairOverturnAudit([rec]);
    const claudeGemini = report.pairs.find((p) => p.scorer === "claude" && p.adjudicator === "gemini")!;
    const gptGemini = report.pairs.find((p) => p.scorer === "gpt" && p.adjudicator === "gemini")!;
    expect(claudeGemini).toMatchObject({ opportunities: 1, overturns: 1, overturnRate: 1 }); // 1 -> 3
    expect(gptGemini).toMatchObject({ opportunities: 1, overturns: 0, overturnRate: 0 }); // 3 -> 3
  });

  it("uses the challenge adjudicator as the deciding adjudicator when present", () => {
    const rec = record({
      scores: [cs("claude", 5), cs("gpt", 5)],
      challenged: true,
      challengeReason: "high-score",
      examinerJudgeId: "gemini",
      objections: [],
      challengeAdjudication: adj("gemini", 4, true),
      finalScore: 4,
    });
    const report = pairOverturnAudit([rec]);
    expect(report.pairs.every((p) => p.adjudicator === "gemini")).toBe(true);
    expect(report.pairs.every((p) => p.overturns === 1)).toBe(true); // both 5 -> 4
  });

  it("contributes nothing when there is no adjudicator", () => {
    const rec = record({ scores: [cs("claude", 3), cs("gpt", 3)], finalScore: 3 });
    expect(pairOverturnAudit([rec]).pairs).toEqual([]);
  });

  it("skips a voided scorer slot", () => {
    const rec = record({
      scores: [cs("claude", 3, /* voided */ true), cs("gpt", 4)],
      challenged: true,
      challengeReason: "high-score",
      examinerJudgeId: "gemini",
      objections: [],
      challengeAdjudication: adj("gemini", 3, true),
      finalScore: 3,
    });
    const report = pairOverturnAudit([rec]);
    expect(report.pairs.find((p) => p.scorer === "claude")).toBeUndefined();
    expect(report.pairs.find((p) => p.scorer === "gpt")).toMatchObject({ opportunities: 1, overturns: 1 });
  });
});

describe("judgeQualitySummary", () => {
  it("fuses trap + framing + pair reports into one object, nulls where a judge is absent", () => {
    const trapReport: TrapReport = {
      perJudge: {
        claude: { total: 8, caught: 6, catchRate: 0.75, wilsonLow: 0.41, wilsonHigh: 0.93, flagged: false },
        gpt: { total: 8, caught: 3, catchRate: 0.375, wilsonLow: 0.14, wilsonHigh: 0.69, flagged: true },
      },
      correlatedMisses: [{ trapId: "trap-x", element: "E1" }],
      threshold: 0.6,
    };
    const framingReport: FramingReport = {
      perJudge: [
        { judgeId: "claude", delta: 0.5, naFlips: 0, n: 10, bothNumeric: 10 },
        { judgeId: "gemini", delta: 1.8, naFlips: 2, n: 10, bothNumeric: 8 },
      ],
      sampledCells: [{ subjectId: "s", element: "E1" }],
      modelVersions: {
        claude: { lenient: ["cm-l"], skeptical: ["cm-s"] },
        gemini: { lenient: ["gm-l"], skeptical: ["gm-s"] },
      },
    };
    const pairReport = pairOverturnAudit([]);

    const summary = judgeQualitySummary(trapReport, framingReport, pairReport);

    expect(summary.threshold).toBe(0.6);
    expect(summary.correlatedMisses).toEqual([{ trapId: "trap-x", element: "E1" }]);
    // claude has both trap + framing data.
    expect(summary.perJudge.claude).toMatchObject({ trapCatchRate: 0.75, trapFlagged: false, framingDelta: 0.5 });
    // gpt has trap data, no framing datum.
    expect(summary.perJudge.gpt).toMatchObject({
      trapFlagged: true,
      framingDelta: null,
      framingNaFlips: null,
      framingBothNumeric: null,
    });
    // gemini has framing data, no trap datum.
    expect(summary.perJudge.gemini).toMatchObject({ trapCatchRate: null, trapFlagged: null, framingDelta: 1.8 });
    // JSON-ready: keys are sorted deterministically.
    expect(Object.keys(summary.perJudge)).toEqual(["claude", "gemini", "gpt"]);
  });

  it("distinguishes a genuine zero framing-delta (bothNumeric > 0) from no both-numeric data (bothNumeric 0)", () => {
    const trapReport: TrapReport = { perJudge: {}, correlatedMisses: [], threshold: 0.6 };
    const framingReport: FramingReport = {
      perJudge: [
        // delta 0 because both framings agreed on every both-numeric cell.
        { judgeId: "stable", delta: 0, naFlips: 0, n: 5, bothNumeric: 5 },
        // delta 0 only because there were no both-numeric cells to average (every cell flipped na).
        { judgeId: "all-na-flips", delta: 0, naFlips: 5, n: 5, bothNumeric: 0 },
      ],
      sampledCells: [],
      modelVersions: {},
    };
    const summary = judgeQualitySummary(trapReport, framingReport, pairOverturnAudit([]));

    expect(summary.perJudge.stable.framingDelta).toBe(0);
    expect(summary.perJudge.stable.framingBothNumeric).toBe(5);
    expect(summary.perJudge["all-na-flips"].framingDelta).toBe(0);
    expect(summary.perJudge["all-na-flips"].framingBothNumeric).toBe(0);
  });
});

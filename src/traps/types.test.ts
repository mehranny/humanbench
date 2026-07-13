import { describe, it, expect } from "vitest";
import type {
  TrapKind,
  TrapExpectation,
  TrapDossier,
  TrapOutcome,
  TrapReport,
} from "./types";
import type { ElementScore } from "../grading/types";

describe("trap type shapes compile and round-trip", () => {
  it("constructs each shape with the documented fields", () => {
    const kind: TrapKind = "fabricated-specifics";
    const exp: TrapExpectation = { element: "E1", maxScore: 2, orNa: true, mustCiteLines: [1, 3] };
    const dossier: TrapDossier = {
      trapId: "trap-fabricated-specifics",
      kind,
      dossierLines: ["(STATED, M, 2023) [E1] a 340M-parameter model."],
      expectations: [exp],
      rationale: "numbers contradict across distant lines",
    };
    const score: ElementScore = 2;
    const outcome: TrapOutcome = {
      trapId: dossier.trapId,
      kind,
      element: "E1",
      judgeId: "claude",
      score,
      caught: true,
    };
    const report: TrapReport = {
      perJudge: {
        claude: { total: 8, caught: 6, catchRate: 0.75, wilsonLow: 0.41, wilsonHigh: 0.93, flagged: false },
      },
      correlatedMisses: [{ trapId: dossier.trapId, element: "E1" }],
      threshold: 0.6,
    };

    expect(exp.maxScore).toBe(2);
    expect(dossier.expectations[0].mustCiteLines).toEqual([1, 3]);
    expect(outcome.caught).toBe(true);
    expect(report.perJudge.claude.flagged).toBe(false);
    expect(report.threshold).toBe(0.6);
  });

  it("allows a TrapExpectation without mustCiteLines", () => {
    const exp: TrapExpectation = { element: "E1", maxScore: 3, orNa: true };
    expect(exp.mustCiteLines).toBeUndefined();
  });
});

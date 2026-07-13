import { describe, it, expect } from "vitest";
import { GradingError } from "./types";
import type {
  ElementScore,
  Citation,
  CellRef,
  CellScore,
  SterileScore,
  Objection,
  Adjudication,
  CellRecord,
} from "./types";

describe("GradingError", () => {
  it("is an Error subclass with a stable name", () => {
    const e = new GradingError("both scores voided");
    expect(e).toBeInstanceOf(Error);
    expect(e.name).toBe("GradingError");
    expect(e.message).toBe("both scores voided");
  });
});

describe("type shapes compile and round-trip", () => {
  it("constructs a fully-populated CellRecord", () => {
    const cell: CellRef = { subjectId: "subject-01", element: "E1" };
    const cite: Citation = { line: 3, quote: "sentiment neuron" };
    const score: ElementScore = 4;
    const cs: CellScore = {
      cell,
      score,
      citations: [cite],
      justification: "L3 shows an original decomposition",
      judgeId: "claude",
      modelVersion: "claude-opus-4-8-20260101",
      voided: false,
    };
    const sterile: SterileScore = { score, citations: [cite], justification: cs.justification };
    const obj: Objection = { kind: "overcredit", claim: "stated, not observed", citations: [cite] };
    const adj: Adjudication = {
      rulings: [{ upheld: true, reason: "citation supports the anchor" }],
      finalScore: 3,
      changed: true,
      adjudicatorJudgeId: "gemini",
      modelVersion: "gemini-3.5-flash",
    };
    const record: CellRecord = {
      cell,
      scores: [cs, cs],
      materialDisagreement: false,
      reconciliation: null,
      challenged: true,
      challengeReason: "high-score",
      objections: [obj],
      examinerJudgeId: "gpt",
      challengeAdjudication: adj,
      finalScore: 3,
      roles: { scorers: ["claude", "gpt"], reconciler: null, examiner: "gpt", challengeAdjudicator: "gemini" },
      seed: 5,
    };
    expect(record.finalScore).toBe(3);
    expect(record.scores).toHaveLength(2);
    expect(sterile.score).toBe(4);
    expect((record.objections ?? [])[0].kind).toBe("overcredit");
  });
});

import { describe, it, expect } from "vitest";
import { sterilize } from "./normalize";
import type { CellScore } from "./types";

const cs: CellScore = {
  cell: { subjectId: "subject-07", element: "E4" },
  score: 5,
  citations: [{ line: 3, quote: "vintage LMs enable unique generalization tests" }],
  justification: "L3: bespoke feedback harness",
  judgeId: "claude",
  modelVersion: "claude-opus-4-8-20260101",
  voided: false,
};

describe("sterilize", () => {
  it("strips identity fields (judgeId, modelVersion, cell, voided)", () => {
    const out = sterilize(cs) as unknown as Record<string, unknown>;
    expect("judgeId" in out).toBe(false);
    expect("modelVersion" in out).toBe(false);
    expect("cell" in out).toBe(false);
    expect("voided" in out).toBe(false);
  });

  it("passes through score, citations, and justification", () => {
    const out = sterilize(cs);
    expect(out.score).toBe(5);
    expect(out.citations).toEqual([{ line: 3, quote: "vintage LMs enable unique generalization tests" }]);
    expect(out.justification).toBe("L3: bespoke feedback harness");
  });

  it("re-serializes in a fixed key order (score, citations, justification)", () => {
    const out = sterilize(cs);
    expect(Object.keys(out)).toEqual(["score", "citations", "justification"]);
    expect(Object.keys(out.citations[0])).toEqual(["line", "quote"]);
  });

  it("does not mutate or alias the input citations", () => {
    const out = sterilize(cs);
    expect(out.citations).not.toBe(cs.citations);
    expect(out.citations[0]).not.toBe(cs.citations[0]);
  });

  it("preserves an \"na\" score", () => {
    const na = { ...cs, score: "na" as const, citations: [] };
    expect(sterilize(na)).toEqual({ score: "na", citations: [], justification: cs.justification });
  });
});

import { describe, it, expect } from "vitest";
import { checkCitations } from "./citecheck";
import type { CellScore, ElementScore } from "./types";

const dossier = [
  "1. (OBSERVED, H) [E1] dropped out in 2014 to build a startup.",
  "2. (OBSERVED, H) [E1] the   network   produced a sentiment neuron on its own.",
];

function score(s: ElementScore, citations: { line: number; quote: string }[]): CellScore {
  return {
    cell: { subjectId: "subject-01", element: "E1" },
    score: s,
    citations,
    justification: "j",
    judgeId: "claude",
    modelVersion: "m",
    voided: false,
  };
}

describe("checkCitations", () => {
  it("passes a citation whose quote is a substring of an existing line", () => {
    const res = checkCitations(score(4, [{ line: 1, quote: "dropped out in 2014" }]), dossier);
    expect(res.ok).toBe(true);
    expect(res.failures).toEqual([]);
  });

  it("normalizes whitespace on both sides before the substring check", () => {
    const res = checkCitations(score(3, [{ line: 2, quote: "the network produced a sentiment neuron" }]), dossier);
    expect(res.ok).toBe(true);
  });

  it("fails a line number outside the dossier with no-such-line", () => {
    const res = checkCitations(score(4, [{ line: 9, quote: "anything" }]), dossier);
    expect(res.ok).toBe(false);
    expect(res.failures[0].reason).toBe("no-such-line");
  });

  it("fails line < 1 with no-such-line", () => {
    const res = checkCitations(score(4, [{ line: 0, quote: "x" }]), dossier);
    expect(res.failures[0].reason).toBe("no-such-line");
  });

  it("fails a quote that is not on the cited line with quote-mismatch", () => {
    const res = checkCitations(score(4, [{ line: 1, quote: "sentiment neuron" }]), dossier);
    expect(res.ok).toBe(false);
    expect(res.failures[0].reason).toBe("quote-mismatch");
  });

  it("fails a numeric score with zero citations with a synthetic no-citation failure", () => {
    const res = checkCitations(score(2, []), dossier);
    expect(res.ok).toBe(false);
    expect(res.failures).toHaveLength(1);
    expect(res.failures[0].reason).toBe("no-citation");
    expect(res.failures[0].citation).toEqual({ line: 0, quote: "" });
  });

  it("passes an \"na\" score with zero citations", () => {
    const res = checkCitations(score("na", []), dossier);
    expect(res.ok).toBe(true);
    expect(res.failures).toEqual([]);
  });

  it("still checks citations present on an \"na\" score", () => {
    const res = checkCitations(score("na", [{ line: 9, quote: "x" }]), dossier);
    expect(res.ok).toBe(false);
    expect(res.failures[0].reason).toBe("no-such-line");
  });

  it("reports every failing citation", () => {
    const res = checkCitations(
      score(5, [
        { line: 9, quote: "x" },
        { line: 1, quote: "not present here" },
      ]),
      dossier,
    );
    expect(res.failures.map((f) => f.reason)).toEqual(["no-such-line", "quote-mismatch"]);
  });

  it("fails a non-integer line (1.5) with no-such-line instead of throwing", () => {
    const res = checkCitations(score(4, [{ line: 1.5, quote: "anything" }]), dossier);
    expect(res.ok).toBe(false);
    expect(res.failures[0].reason).toBe("no-such-line");
  });

  it("fails a NaN line with no-such-line instead of throwing", () => {
    const res = checkCitations(score(4, [{ line: NaN, quote: "anything" }]), dossier);
    expect(res.ok).toBe(false);
    expect(res.failures[0].reason).toBe("no-such-line");
  });

  it("fails an empty quote on a valid line with quote-mismatch", () => {
    const res = checkCitations(score(4, [{ line: 1, quote: "" }]), dossier);
    expect(res.ok).toBe(false);
    expect(res.failures[0].reason).toBe("quote-mismatch");
  });

  it("fails a whitespace-only quote on a valid line with quote-mismatch", () => {
    const res = checkCitations(score(4, [{ line: 1, quote: "   " }]), dossier);
    expect(res.ok).toBe(false);
    expect(res.failures[0].reason).toBe("quote-mismatch");
  });
});

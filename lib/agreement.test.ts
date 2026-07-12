import { readFileSync } from "node:fs";
import { describe, it, expect } from "vitest";
import { pairwiseAgreement, disagreements, type Judgment } from "./agreement";

describe("real judgments smoke test", () => {
  it("has 3 judges x 13 subjects x 8 elements and plausible agreement", () => {
    const js = JSON.parse(readFileSync(new URL("../data/judgments.json", import.meta.url), "utf8"));
    expect(js.length).toBe(3 * 13 * 8);
    const rows = pairwiseAgreement(js);
    const overall = rows.reduce((a, r) => a + r.within1 * r.n, 0) / rows.reduce((a, r) => a + r.n, 0);
    expect(overall).toBeGreaterThan(0.5); // judges agreeing less than a coin flip means something is broken
  });
});

const j = (judge: string, subject: string, element: string, score: number | null): Judgment =>
  ({ judge, subject, element, score, justification: `${judge}-${subject}` });

describe("pairwiseAgreement", () => {
  it("computes exact and within-1 rates per judge pair per element on the 1-5 scale", () => {
    const js = [
      j("fable", "S1", "E2", 4), j("codex", "S1", "E2", 4),
      j("fable", "S2", "E2", 3), j("codex", "S2", "E2", 5),
    ];
    const [row] = pairwiseAgreement(js);
    expect(row.pair.sort()).toEqual(["codex", "fable"]);
    expect(row.element).toBe("E2");
    expect(row.exact).toBe(0.5);
    expect(row.within1).toBe(0.5); // |3-5|=2 not within 1
    expect(row.n).toBe(2);
  });
  it("skips cells where either judge said n/a", () => {
    const js = [j("fable", "S1", "E2", 4), j("codex", "S1", "E2", null)];
    expect(pairwiseAgreement(js)).toEqual([]);
  });
});

describe("disagreements", () => {
  it("sorts by max-min spread descending and carries justifications", () => {
    const js = [
      j("fable", "S1", "E2", 5), j("codex", "S1", "E2", 2), j("gemini", "S1", "E2", 4),
      j("fable", "S2", "E3", 3), j("codex", "S2", "E3", 3), j("gemini", "S2", "E3", 4),
    ];
    const d = disagreements(js);
    expect(d[0].subject).toBe("S1");
    expect(d[0].spread).toBe(3);
    expect(d[0].justifications.fable).toBe("fable-S1");
  });
  it("handles hyphenated subject IDs correctly (e.g. subject-01)", () => {
    const js = [
      j("judge1", "subject-01", "E2", 5),
      j("judge2", "subject-01", "E2", 2),
    ];
    const d = disagreements(js);
    expect(d).toHaveLength(1);
    expect(d[0].subject).toBe("subject-01");
    expect(d[0].element).toBe("E2");
    expect(d[0].spread).toBe(3);
  });
});

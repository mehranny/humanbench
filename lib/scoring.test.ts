import { readFileSync } from "node:fs";
import { describe, it, expect } from "vitest";
import { claimMass, elementScores, type Claim } from "./scoring";

const c = (over: Partial<Claim>): Claim => ({
  id: "c1", person: "A", element: "E2", claim: "x", quote: "q",
  sourceUrl: "https://x", date: "2026-01-01",
  claimType: "OBSERVED", confidence: "H", verified: true, ...over,
});

describe("claimMass", () => {
  it("weights confidence H/M/L as 3/2/1", () => {
    expect(claimMass(c({ confidence: "H" }))).toBe(3);
    expect(claimMass(c({ confidence: "M" }))).toBe(2);
    expect(claimMass(c({ confidence: "L" }))).toBe(1);
  });
  it("multiplies claim type OBSERVED/STATED/THIRD_PARTY as 1.0/0.6/0.4", () => {
    expect(claimMass(c({ claimType: "STATED" }))).toBeCloseTo(1.8);
    expect(claimMass(c({ claimType: "THIRD_PARTY" }))).toBeCloseTo(1.2);
  });
});

describe("elementScores", () => {
  it("normalizes to 100 for the max scorer per element and scales others", () => {
    const claims = [
      c({ id: "1", person: "A" }), c({ id: "2", person: "A" }), // mass 6
      c({ id: "3", person: "B" }),                                // mass 3
    ];
    const s = elementScores(claims);
    expect(s.A.E2).toBe(100);
    expect(s.B.E2).toBe(50);
  });
  it("returns null (n/a) when a person has no verified claims for an element", () => {
    const s = elementScores([c({ person: "A", element: "E2" }), c({ id: "2", person: "B", element: "E3" })]);
    expect(s.A.E3).toBeNull();
    expect(s.B.E2).toBeNull();
  });
  it("ignores unverified claims entirely", () => {
    const s = elementScores([c({ verified: false }), c({ id: "2", person: "B" })]);
    expect(s.A?.E2 ?? null).toBeNull();
    expect(s.B.E2).toBe(100);
  });
});

describe("real claims smoke test", () => {
  it("produces a full-coverage row for Karpathy and n/a cells for Radford E3/E7/E8", () => {
    const claims = JSON.parse(readFileSync(new URL("../data/claims.json", import.meta.url), "utf8"));
    const s = elementScores(claims);
    for (const el of ["E1","E2","E3","E4","E5","E6","E7","E8"]) expect(s.Karpathy[el]).not.toBeNull();
    expect(s.Radford.E3).toBeNull();
    expect(s.Radford.E7).toBeNull();
    expect(s.Radford.E8).toBeNull();
  });
});

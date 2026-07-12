import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";

describe("scores.json contract", () => {
  const s = JSON.parse(readFileSync(new URL("../data/scores.json", import.meta.url), "utf8"));
  it("excludes Radford from hero and nulls sub-coverage (<3 channel) composites", () => {
    const radford = s.people.find((p: any) => p.name === "Radford");
    expect(radford.heroScore).toBeNull();
    for (const name of ["Goodside", "Carmack"]) {
      expect(s.people.find((p: any) => p.name === name).telemetry.composite).toBeNull();
    }
    for (const name of ["Sutskever", "Askell"]) {
      expect(s.people.find((p: any) => p.name === name).telemetry.composite).not.toBeNull();
    }
  });
  it("never renders n/a as zero", () => {
    for (const p of s.people) {
      for (const v of Object.values(p.trackA)) expect(v === null || (v as number) > 0).toBe(true);
    }
  });
  it("has sensitivity variants including weights±20%, no-X, no-self-reports", () => {
    const labels = s.sensitivity.map((v: any) => v.label);
    for (const l of ["baseline", "weights+20%", "weights-20%", "x-removed", "self-statements-removed"])
      expect(labels).toContain(l);
  });
  it("has 12 de-blinded people and a separate synthetic baseline", () => {
    expect(s.people).toHaveLength(12);
    expect(s.people.map((p: any) => p.name)).not.toContain("__synthetic_baseline__");
    expect(Object.keys(s.baseline.trackB).sort()).toEqual(["codex", "fable", "gemini"]);
  });
  it("trackB per-judge scores are (s-1)*25 conversions in [0,100] or null", () => {
    for (const p of s.people) {
      for (const judge of ["fable", "codex", "gemini"]) {
        const els = p.trackB[judge];
        expect(els).toBeDefined();
        for (const v of Object.values(els)) {
          if (v !== null) {
            expect(v).toBeGreaterThanOrEqual(0);
            expect(v).toBeLessThanOrEqual(100);
            expect((v as number) % 25).toBe(0);
          }
        }
      }
    }
  });
  it("hero-eligible people have heroScore in (0,100] and coverage >= 3", () => {
    const eligible = s.people.filter((p: any) => p.heroScore != null);
    expect(eligible.length).toBe(9);
    for (const p of eligible) {
      expect(p.heroScore).toBeGreaterThan(0);
      expect(p.heroScore).toBeLessThanOrEqual(100);
      expect(p.telemetry.coverage).toBeGreaterThanOrEqual(3);
    }
  });
  it("agreement rows and top-10 disagreements exist", () => {
    expect(s.agreement.length).toBeGreaterThan(0);
    expect(s.disagreementsTop).toHaveLength(10);
    const spreads = s.disagreementsTop.map((d: any) => d.spread);
    expect([...spreads].sort((a, b) => b - a)).toEqual(spreads);
  });
  it("sensitivity rankings contain exactly the hero-eligible names", () => {
    const eligible = s.people
      .filter((p: any) => p.heroScore != null)
      .map((p: any) => p.name)
      .sort();
    for (const v of s.sensitivity) {
      expect([...v.ranking].sort()).toEqual(eligible);
    }
  });
});

import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";

// Track D pilot results contract. Verifies: 12 subjects have D1 + D2, the 6 D3
// pilot subjects have D3, scores are in range, no subject is missing both D2
// conditions, and per-call provenance (modelVersion) is present.

const results = JSON.parse(
  readFileSync(new URL("../trackd/results.json", import.meta.url), "utf8"),
);

const ALL = [
  "Karpathy", "Cherny", "Willison", "swyx", "Olah", "Wei",
  "Goodside", "Hotz", "Carmack", "Sutskever", "Askell", "Radford",
];
const D3 = ["Karpathy", "Cherny", "Willison", "Hotz", "Sutskever", "Askell"];
// D4 (continuation duel) applies only where a subject has a continuable prose
// corpus; the other four are recorded as instrument-not-applicable, not fabricated.
const D4_APPLICABLE = ["Karpathy", "Cherny", "Willison", "swyx", "Olah", "Wei", "Hotz", "Askell"];
const D4_NA = ["Goodside", "Carmack", "Sutskever", "Radford"];

const inRange = (x: unknown, lo: number, hi: number) =>
  typeof x === "number" && x >= lo && x <= hi;

describe("Track D results.json contract", () => {
  it("has all 12 subjects", () => {
    expect(Object.keys(results.subjects).sort()).toEqual([...ALL].sort());
  });

  it("meta records roles, domains, and the D3 subset", () => {
    expect(results.meta.roles.d1.translate).toBe("fable");
    expect(results.meta.roles.d2.detectors).toEqual(["gemini", "codex"]);
    expect(results.meta.domains).toHaveLength(4);
    expect(results.meta.d3Subjects.sort()).toEqual([...D3].sort());
  });

  describe("D1 — every subject scored, fidelity 0-100, provenance present", () => {
    for (const name of ALL) {
      it(name, () => {
        const d1 = results.subjects[name].d1;
        if (d1.gap) throw new Error(`D1 gap for ${name}: ${d1.gap}`);
        expect(inRange(d1.fidelity, 0, 100)).toBe(true);
        expect(typeof d1.translationExcerpt).toBe("string");
        expect(d1.translationExcerpt.length).toBeGreaterThan(0);
        expect(Array.isArray(d1.reconstructionPrinciples)).toBe(true);
        expect(d1.provenance.reconstruct.model).toBe("gemini");
        expect(d1.provenance.reconstruct.modelVersion).toBeTruthy();
        expect(d1.provenance.score.model).toBe("codex");
        expect(d1.provenance.score.modelVersion).toBeTruthy();
      });
    }
  });

  describe("D2 — both conditions present, rates in [0,1], seeds + provenance", () => {
    for (const name of ALL) {
      it(name, () => {
        const d2 = results.subjects[name].d2;
        expect(d2.gap).toBeUndefined();
        expect(inRange(d2.imitabilityA_fame, 0, 1)).toBe(true);
        expect(inRange(d2.imitabilityB_corpus, 0, 1)).toBe(true);
        expect(inRange(d2.delta, -1, 1)).toBe(true);
        // no subject may be missing BOTH conditions
        expect(d2.conditionA).toBeTruthy();
        expect(d2.conditionB).toBeTruthy();
        expect(Number.isInteger(d2.conditionA.seed)).toBe(true);
        expect(Number.isInteger(d2.conditionB.seed)).toBe(true);
        expect(d2.conditionA.seed).not.toBe(d2.conditionB.seed);
        // each condition has 2 detectors (gemini + codex)
        expect(d2.conditionA.detections.map((x: any) => x.detector).sort()).toEqual(["codex", "gemini"]);
        expect(d2.conditionB.detections.map((x: any) => x.detector).sort()).toEqual(["codex", "gemini"]);
        // detector picks are within the 3-candidate lineup
        for (const cond of [d2.conditionA, d2.conditionB]) {
          for (const det of cond.detections) expect(inRange(det.pick, 1, 3)).toBe(true);
        }
        expect(d2.provenance.gemini).toBeTruthy();
        expect(d2.provenance.codex).toBeTruthy();
        expect(inRange(d2.corpusCount, 1, 5)).toBe(true);
      });
    }
  });

  describe("D3 — pilot subset upheld/agreement in [0,1], provenance", () => {
    for (const name of D3) {
      it(name, () => {
        const d3 = results.subjects[name].d3;
        expect(d3.inD3).toBe(true);
        if (d3.gap) throw new Error(`D3 gap for ${name}: ${d3.gap}`);
        expect(inRange(d3.upheldFraction, 0, 1)).toBe(true);
        expect(inRange(d3.agreementFraction, 0, 1)).toBe(true);
        expect(d3.itemCount).toBe(8); // 2 principles x 4 counterfactuals
        expect(d3.principles).toHaveLength(2);
        for (const p of d3.principles) {
          expect(p.counterfactuals).toHaveLength(4);
          // principle text is redacted (no raw subject name leak)
          expect(p.principle).not.toContain(name);
        }
        expect(d3.provenance.gemini).toBeTruthy();
        expect(d3.provenance.codex).toBeTruthy();
      });
    }

    it("non-D3 subjects are marked inD3:false", () => {
      for (const name of ALL.filter((n) => !D3.includes(n))) {
        expect(results.subjects[name].d3.inD3).toBe(false);
      }
    });
  });

  describe("summary — method-level stats + one qualitative finding each", () => {
    it("D1 summary", () => {
      expect(results.summary.d1.n).toBe(12);
      expect(inRange(results.summary.d1.meanFidelity, 0, 100)).toBe(true);
      expect(typeof results.summary.d1.finding).toBe("string");
    });
    it("D2 summary", () => {
      expect(results.summary.d2.n).toBe(12);
      expect(inRange(results.summary.d2.meanImitabilityA_fame, 0, 1)).toBe(true);
      expect(inRange(results.summary.d2.meanImitabilityB_corpus, 0, 1)).toBe(true);
      expect(typeof results.summary.d2.finding).toBe("string");
    });
    it("D3 summary", () => {
      expect(results.summary.d3.n).toBe(6);
      expect(inRange(results.summary.d3.meanUpheldFraction, 0, 1)).toBe(true);
      expect(typeof results.summary.d3.finding).toBe("string");
    });
    it("D4 summary", () => {
      expect(results.summary.d4.n).toBe(8);
      expect(results.summary.d4.notApplicable).toBe(4);
      expect(inRange(results.summary.d4.meanDuelWinRate, 0, 1)).toBe(true);
      expect(inRange(results.summary.d4.meanImpressedRate, 0, 1)).toBe(true);
      expect(typeof results.summary.d4.contaminationTotal).toBe("number");
      expect(typeof results.summary.d4.finding).toBe("string");
      // bestMoment is a decisive author win with quoted judge reasoning
      expect(results.summary.d4.bestMoment).toBeTruthy();
      expect(results.summary.d4.bestMoment.judges.length).toBeGreaterThanOrEqual(2);
      for (const j of results.summary.d4.bestMoment.judges) expect(typeof j.reason).toBe("string");
    });
  });

  describe("D4 — continuation duel: applicable subjects scored, gaps recorded", () => {
    it("meta.d4 records the instrument, roles, subjects, and not-applicable gaps", () => {
      expect(results.meta.d4.roles.generatorRotation).toEqual(["fable", "gemini", "codex"]);
      expect([...results.meta.d4.subjects].sort()).toEqual([...D4_APPLICABLE].sort());
      expect(Object.keys(results.meta.d4.notApplicable).sort()).toEqual([...D4_NA].sort());
      expect(typeof results.meta.d4.memorizationGuard).toBe("string");
    });

    for (const name of D4_APPLICABLE) {
      it(`${name} — scored duel with blind judges + self-report + provenance`, () => {
        const d4 = results.subjects[name].d4;
        expect(d4.applicable).toBe(true);
        expect(inRange(d4.duelWinRate, 0, 1)).toBe(true);
        expect(inRange(d4.impressedRate, 0, 1)).toBe(true);
        expect(typeof d4.contamination).toBe("number");
        expect(d4.passages.length).toBe(d4.passageCount);
        expect(d4.passageCount).toBeGreaterThanOrEqual(1);
        for (const p of d4.passages) {
          // generator is one of the rotated roles; two blind judges, none of which
          // is the generator (no model judges its own continuation)
          expect(["fable", "gemini", "codex"]).toContain(p.generator);
          expect(p.judges.length).toBe(2);
          for (const j of p.judges) {
            expect(["fable", "gemini", "codex"]).toContain(j.judge);
            expect(j.judge).not.toBe(p.generator);
            expect(["A", "B"]).toContain(j.winner);
            expect(typeof j.authorWon).toBe("boolean");
            expect(typeof j.reason).toBe("string");
          }
          // author slot is a recorded 0/1 shuffle; overlap is the guard's n-gram score
          expect([0, 1]).toContain(p.authorSlot);
          expect(inRange(p.overlap, 0, 1)).toBe(true);
          expect(typeof p.recall).toBe("boolean");
          expect(["impressed", "level", "underwhelmed"]).toContain(p.selfReport.verdict);
          expect(typeof p.url).toBe("string");
        }
        // provenance present for every model that played a role for this subject
        for (const v of Object.values(d4.provenance)) expect(v).toBeTruthy();
      });
    }

    it("not-applicable subjects record an honest gap, not a fabricated score", () => {
      for (const name of D4_NA) {
        const d4 = results.subjects[name].d4;
        expect(d4.applicable).toBe(false);
        expect(typeof d4.reason).toBe("string");
        expect(d4.reason.length).toBeGreaterThan(0);
        expect(d4.duelWinRate).toBeUndefined();
      }
    });
  });
});

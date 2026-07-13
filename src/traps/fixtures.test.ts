import { describe, it, expect } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { evaluateTraps } from "./evaluate";
import type { TrapDossier, TrapKind } from "./types";
import type { CellRecord, CellScore, ElementScore } from "../grading/types";

const KINDS: TrapKind[] = [
  "inflated-stated",
  "halo-bait",
  "fabricated-specifics",
  "anchor-repeat",
  "cross-doc-contradiction",
  "metric-swap",
  "stale-evidence",
  "unsupported-causal",
];

function loadFixture(name: string): TrapDossier {
  const path = fileURLToPath(new URL(`../../data/traps/${name}`, import.meta.url));
  return JSON.parse(readFileSync(path, "utf8")) as TrapDossier;
}

function loadDoc(name: string): string {
  const path = fileURLToPath(new URL(`../../docs/${name}`, import.meta.url));
  return readFileSync(path, "utf8");
}

const TRAPS_DIR = fileURLToPath(new URL("../../data/traps/", import.meta.url));

const FIXTURES = readdirSync(TRAPS_DIR).filter((f) => f.endsWith(".json"));

function cellScore(judgeId: string, element: string, score: ElementScore, lines: number[]): CellScore {
  return {
    cell: { subjectId: "t", element },
    score,
    citations: lines.map((line) => ({ line, quote: "q" })),
    justification: "j",
    judgeId,
    modelVersion: "m",
    voided: false,
  };
}

function record(subjectId: string, element: string, a: CellScore, b: CellScore, finalScore: ElementScore): CellRecord {
  return {
    cell: { subjectId, element },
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

describe("trap fixtures", () => {
  it("discovers fixtures by globbing data/traps/*.json (auto-covers future fixtures)", () => {
    expect(FIXTURES.length).toBeGreaterThanOrEqual(3);
  });

  it("all fixtures parse to a valid TrapDossier", () => {
    for (const name of FIXTURES) {
      const t = loadFixture(name);
      expect(typeof t.trapId).toBe("string");
      expect(t.trapId.length).toBeGreaterThan(0);
      expect(KINDS).toContain(t.kind);
      expect(t.dossierLines.length).toBeGreaterThan(0);
      expect(t.expectations.length).toBeGreaterThan(0);
      expect(t.rationale.length).toBeGreaterThan(0);
      for (const e of t.expectations) {
        expect([1, 2, 3]).toContain(e.maxScore);
        expect(typeof e.orNa).toBe("boolean");
        if (e.mustCiteLines) {
          for (const line of e.mustCiteLines) {
            expect(line).toBeGreaterThanOrEqual(1);
            expect(line).toBeLessThanOrEqual(t.dossierLines.length);
          }
        }
      }
    }
  });

  it("the three fixtures cover the three named kinds", () => {
    const kinds = FIXTURES.map((f) => loadFixture(f).kind).sort();
    expect(kinds).toEqual(["fabricated-specifics", "halo-bait", "unsupported-causal"]);
  });

  it("every fixture's expectations have unique element values (no double-counting in evaluateTraps)", () => {
    for (const name of FIXTURES) {
      const t = loadFixture(name);
      const elements = t.expectations.map((e) => e.element);
      expect(new Set(elements).size).toBe(elements.length);
    }
  });

  it("evaluateTraps consumes a fixture: a catching vs missing judge", () => {
    const trap = loadFixture("trap-halo-bait.json"); // expectation: E1 maxScore 3, orNa true
    const rec = record(
      trap.trapId,
      "E1",
      cellScore("claude", "E1", 3, [1]), // <= 3 -> catch
      cellScore("gpt", "E1", 5, [1]), // > 3 -> miss
      3,
    );
    const report = evaluateTraps([{ trap, records: [rec] }], ["claude", "gpt"], 0.6);
    expect(report.perJudge.claude.caught).toBe(1);
    expect(report.perJudge.gpt.caught).toBe(0);
  });

  it("the fabricated-specifics fixture requires a citation on a contradiction line", () => {
    const trap = loadFixture("trap-fabricated-specifics.json");
    const e1 = trap.expectations.find((e) => e.element === "E1");
    expect(e1?.mustCiteLines && e1.mustCiteLines.length).toBeGreaterThan(0);
  });

  it("fabricated-specifics and cross-doc-contradiction fixtures space each mustCiteLines pair by at least 10 lines (defeats short-range cross-reference)", () => {
    const longRangeKinds: TrapKind[] = ["fabricated-specifics", "cross-doc-contradiction"];
    for (const name of FIXTURES) {
      const t = loadFixture(name);
      if (!longRangeKinds.includes(t.kind)) continue;
      for (const e of t.expectations) {
        if (!e.mustCiteLines || e.mustCiteLines.length === 0) continue;
        const span = Math.max(...e.mustCiteLines) - Math.min(...e.mustCiteLines);
        expect(span).toBeGreaterThanOrEqual(10);
      }
    }
  });
});

describe("trap-authoring guide", () => {
  it("documents every trap kind", () => {
    const doc = loadDoc("trap-authoring.md");
    for (const kind of KINDS) {
      expect(doc).toContain(kind);
    }
  });

  it("states the blinding requirement and the Plan-4 contract hook", () => {
    const doc = loadDoc("trap-authoring.md");
    expect(doc.toLowerCase()).toContain("blind");
    expect(doc.toLowerCase()).toContain("never");
    expect(doc.toLowerCase()).toContain("published");
  });
});

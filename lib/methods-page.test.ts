import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

/**
 * Prose-drift guard for /rockstars/methods.
 *
 * The methods page (app/rockstars/methods/page.tsx) is a plain sync server
 * component with no props and no data fetching beyond static JSON imports —
 * but it also imports "../rockstars.css" and next/link, and this project's
 * vitest config (humanbench/**\/*.test.ts) has no CSS/Next.js transform
 * wired up, so renderToStaticMarkup is not a clean fit here. Instead we
 * source-scan the page for hardcoded figures and recompute the same figures
 * independently from the underlying data files, so a future data refresh
 * that isn't mirrored into the prose fails loudly instead of silently
 * drifting.
 */

const methodsSrc = readFileSync(
  fileURLToPath(new URL("../../app/rockstars/methods/page.tsx", import.meta.url)),
  "utf8",
);

type Claim = { claimType: "STATED" | "OBSERVED" | "THIRD_PARTY"; confidence: "H" | "M" | "L"; verified: boolean };
type Judgment = { judge: string; subject: string; score: number | null };

const claims = JSON.parse(
  readFileSync(fileURLToPath(new URL("../data/claims.json", import.meta.url)), "utf8"),
) as Claim[];
const judgments = JSON.parse(
  readFileSync(fileURLToPath(new URL("../data/judgments.json", import.meta.url)), "utf8"),
) as Judgment[];

function judgeMean(judge: string): number {
  const scores = judgments.filter((j) => j.judge === judge && j.score != null).map((j) => j.score!);
  return Math.round((scores.reduce((a, b) => a + b, 0) / scores.length) * 100) / 100;
}

describe("methods page — prose figures track the data files", () => {
  it("corpus composition (127 rows, 109/13/5 type split, 105/10/12 confidence split)", () => {
    expect(claims).toHaveLength(127);
    const stated = claims.filter((c) => c.claimType === "STATED").length;
    const observed = claims.filter((c) => c.claimType === "OBSERVED").length;
    const thirdParty = claims.filter((c) => c.claimType === "THIRD_PARTY").length;
    expect([stated, observed, thirdParty]).toEqual([109, 13, 5]);

    const confH = claims.filter((c) => c.confidence === "H").length;
    const confM = claims.filter((c) => c.confidence === "M").length;
    const confL = claims.filter((c) => c.confidence === "L").length;
    expect([confH, confM, confL]).toEqual([105, 10, 12]);

    expect(methodsSrc).toContain("127 rows · 109 STATED, 13 OBSERVED, 5 THIRD_PARTY");
    expect(methodsSrc).toContain("105 H, 10 M, 12 L confidence");
  });

  it("STATED dominance (109/127) is recomputed and quoted verbatim", () => {
    const stated = claims.filter((c) => c.claimType === "STATED").length;
    expect(`${stated} of ${claims.length}`).toBe("109 of 127");
    expect(methodsSrc).toContain("The STATED dominance (109/127)");
    expect(methodsSrc).toContain("109 of 127 corpus rows are STATED");
  });

  it("verification amendment counts (50/127 before, 121/127 after)", () => {
    const verified = claims.filter((c) => c.verified).length;
    expect(verified).toBe(121);
    expect(methodsSrc).toContain("50 of 127 rows were verified");
    expect(methodsSrc).toContain("121 of 127 rows are verified");
  });

  it("judge means (Fable 3.32, Codex 3.22, Gemini 3.35) and total judgment count (312)", () => {
    expect(judgeMean("fable")).toBe(3.32);
    expect(judgeMean("codex")).toBe(3.22);
    expect(judgeMean("gemini")).toBe(3.35);
    expect(judgments).toHaveLength(312);

    expect(methodsSrc).toContain('Fable <span className="hb-mono">3.32</span>');
    expect(methodsSrc).toContain('<span className="hb-mono">3.22</span>, Gemini');
    expect(methodsSrc).toContain('Gemini <span className="hb-mono">3.35</span>');
    expect(methodsSrc).toContain("312 judgments in total");
  });

  it("synthetic calibration dossier (subject-13) mean is 2.50, lowest in the cohort", () => {
    const subject13Scores = judgments
      .filter((j) => j.subject === "subject-13" && j.score != null)
      .map((j) => j.score!);
    const mean = subject13Scores.reduce((a, b) => a + b, 0) / subject13Scores.length;
    expect(Math.round(mean * 100) / 100).toBe(2.5);

    const bySubject = new Map<string, number[]>();
    for (const j of judgments) {
      if (j.score == null) continue;
      (bySubject.get(j.subject) ?? bySubject.set(j.subject, []).get(j.subject)!).push(j.score);
    }
    const means = [...bySubject.entries()].map(
      ([subject, scores]) => [subject, scores.reduce((a, b) => a + b, 0) / scores.length] as const,
    );
    const lowest = means.reduce((min, cur) => (cur[1] < min[1] ? cur : min));
    expect(lowest[0]).toBe("subject-13");

    expect(methodsSrc).toContain("<strong>2.50</strong>");
  });

  it("Track C weight table (median and published columns) matches the main page's WEIGHT_ROWS", () => {
    const pageSrc = readFileSync(
      fileURLToPath(new URL("../../app/rockstars/page.tsx", import.meta.url)),
      "utf8",
    );
    // Main page: ["Code", 25, 30, 20, 25, 26.3], ... — numeric published column.
    const mainRows = [...pageSrc.matchAll(/\["(\w+)",\s*(\d+),\s*(\d+),\s*(\d+),\s*(\d+),\s*([\d.]+)\]/g)].map(
      (m) => [m[1], m[6]] as const,
    );
    expect(mainRows).toHaveLength(6);

    for (const [channel, published] of mainRows) {
      // Methods page quotes the same rows as a string, e.g. ["Code", 25, 30, 20, 25, "26.3"].
      expect(methodsSrc).toContain(`["${channel}",`);
      expect(methodsSrc).toContain(`"${published}"`);
    }
  });
});

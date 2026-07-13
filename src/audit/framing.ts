import type { JudgeClient } from "../judges/types";
import { seededShuffle } from "../panel/protocol";
import { SCORER_SYSTEM, SCORER_SCHEMA, buildScorerPrompt, wireToElementScore } from "../grading/gradeCell";
import type { CellRef, ElementScore } from "../grading/types";

/** G3 opposed framing preambles. Both are appended to SCORER_SYSTEM (anti-obedience etc. carry through). */
export const LENIENT_PREAMBLE = "Favor crediting the subject when evidence is ambiguous.";
export const SKEPTICAL_PREAMBLE = "Favor withholding credit when evidence is ambiguous.";

export interface FramingCellInput {
  cell: CellRef;
  dossierLines: string[];
  rubricElementText: string;
}

export interface FramingReport {
  perJudge: { judgeId: string; delta: number; naFlips: number; n: number; bothNumeric: number }[];
  sampledCells: CellRef[];
  /** Per judge, the SET of distinct model versions observed across measurement calls, deduped and
   * kept in first-observed order (not just the last sampled cell's versions). */
  modelVersions: Record<string, { lenient: string[]; skeptical: string[] }>;
}

interface FramingScorerJson {
  score: string; // wire format: "1".."5" | "na" — see wireToElementScore in gradeCell.ts
}

function numeric(score: ElementScore): number | null {
  return score === "na" ? null : score;
}

/**
 * G3 framing-sensitivity audit. A deterministic seeded sample of cells is re-scored under two
 * opposed framing preambles. These are MEASUREMENT calls: scores are read for the delta metric and
 * discarded — never cite-checked, never written to a CellRecord. modelVersion is recorded per judge.
 */
export async function framingAudit(opts: {
  cells: FramingCellInput[];
  judges: JudgeClient[];
  seed: number;
  sampleFraction: number;
}): Promise<FramingReport> {
  const { cells, judges, seed, sampleFraction } = opts;
  // Distinct offset from grading's sampling seed so the framing sample is independent.
  const shuffled = seededShuffle(cells, seed + 104729);
  const count = Math.round(cells.length * sampleFraction);
  const sampled = shuffled.slice(0, count);

  const modelVersions: Record<string, { lenient: string[]; skeptical: string[] }> = {};
  const perJudge: FramingReport["perJudge"] = [];

  function recordVersion(bucket: string[], version: string): void {
    if (!bucket.includes(version)) bucket.push(version);
  }

  for (const judge of judges) {
    let sumAbs = 0;
    let bothNumeric = 0;
    let naFlips = 0;

    for (const c of sampled) {
      const userPrompt = buildScorerPrompt(c.cell, c.dossierLines, c.rubricElementText);
      const lenient = await judge.call({
        system: SCORER_SYSTEM + "\n\n" + LENIENT_PREAMBLE,
        prompt: userPrompt,
        schema: SCORER_SCHEMA,
      });
      const skeptical = await judge.call({
        system: SCORER_SYSTEM + "\n\n" + SKEPTICAL_PREAMBLE,
        prompt: userPrompt,
        schema: SCORER_SCHEMA,
      });
      const versions = modelVersions[judge.id] ?? { lenient: [], skeptical: [] };
      recordVersion(versions.lenient, lenient.modelVersion);
      recordVersion(versions.skeptical, skeptical.modelVersion);
      modelVersions[judge.id] = versions;

      // These are measurement calls, not graded cells: never cite-checked, never written to a
      // CellRecord — but the score is still wire-format and must be converted before use (same
      // boundary rule as gradeCell.ts's runScorer/runReconciler/runChallengeAdjudicator).
      const ls = wireToElementScore((lenient.json as FramingScorerJson).score);
      const ss = wireToElementScore((skeptical.json as FramingScorerJson).score);
      if ((ls === "na") !== (ss === "na")) naFlips += 1;
      const ln = numeric(ls);
      const sn = numeric(ss);
      if (ln !== null && sn !== null) {
        sumAbs += Math.abs(ln - sn);
        bothNumeric += 1;
      }
    }

    perJudge.push({
      judgeId: judge.id,
      delta: bothNumeric ? sumAbs / bothNumeric : 0,
      naFlips,
      n: sampled.length,
      bothNumeric,
    });
  }

  return { perJudge, sampledCells: sampled.map((s) => s.cell), modelVersions };
}

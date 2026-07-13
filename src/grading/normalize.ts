import type { CellScore, SterileScore } from "./types";

/**
 * G1 identity blinding: reduce a CellScore to the sterile fields a downstream role
 * (reconciler / examiner / challenge adjudicator) may see. judgeId, modelVersion, cell,
 * and voided are dropped; score / citations / justification are re-serialized in a fixed
 * key order so no stylistic marker leaks. Pure; returns fresh objects.
 */
export function sterilize(score: CellScore): SterileScore {
  return {
    score: score.score,
    citations: score.citations.map((c) => ({ line: c.line, quote: c.quote })),
    justification: score.justification,
  };
}

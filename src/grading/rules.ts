import { seededShuffle } from "../panel/protocol";
import type { ElementScore } from "./types";

/** Material iff both numeric and |a-b| >= 2, or exactly one side is "na". Both "na" => agreement. */
export function isMaterialDisagreement(a: ElementScore, b: ElementScore): boolean {
  const aNa = a === "na";
  const bNa = b === "na";
  if (aNa && bNa) return false;
  if (aNa || bNa) return true;
  return Math.abs(a - b) >= 2;
}

export type ChallengeReason = "high-score" | "agreed-na" | "sampled";

/**
 * Challenge decision. The reason keys off `final` and `sampled` per the locked rule;
 * `agreed` is part of the locked signature and is recorded on the CellRecord (via
 * materialDisagreement) for provenance, not re-derived here.
 */
export function challengeReason(
  final: ElementScore,
  agreed: boolean,
  sampled: boolean,
): ChallengeReason | null {
  if (final === 4 || final === 5) return "high-score";
  if (final === "na") return "agreed-na";
  if (sampled) return "sampled";
  return null;
}

export interface RoleAssignment {
  scorers: [string, string];
  reconciler: string;
  examiner: string;
  challengeAdjudicator: string;
}

/**
 * Seeded-random per-cell role assignment (G1). First two shuffled judges score independently;
 * the third fills reconciler + examiner + challengeAdjudicator. With exactly three judges these
 * three adjudication roles collapse onto one judge — G1 blinding is disclosed as best-effort for
 * N=3. With N>3 the roles would split across distinct judges (future extension, not branched here).
 */
export function assignRoles(judgeIds: string[], cellIndex: number, seed: number): RoleAssignment {
  if (judgeIds.length < 3) {
    throw new Error("assignRoles requires >= 3 judges");
  }
  const shuffled = seededShuffle(judgeIds, seed + cellIndex);
  return {
    scorers: [shuffled[0], shuffled[1]],
    reconciler: shuffled[2],
    examiner: shuffled[2],
    challengeAdjudicator: shuffled[2],
  };
}

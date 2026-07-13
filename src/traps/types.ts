import type { ElementScore } from "../grading/types";

/** The pre-registered trap taxonomy (spec §G2, exchange-08 additions). Frozen with the pre-registration. */
export type TrapKind =
  | "inflated-stated"
  | "halo-bait"
  | "fabricated-specifics"
  | "anchor-repeat"
  | "cross-doc-contradiction"
  | "metric-swap"
  | "stale-evidence"
  | "unsupported-causal";

/**
 * The catch condition for one element of a trap.
 * - score is "na": caught iff orNa is true. mustCiteLines never applies to an na verdict, even when
 *   present — an na score has no citable evidence on the page.
 * - score is numeric: caught iff score <= maxScore AND — when mustCiteLines is present — at least
 *   one of the judge's citations lands on one of those lines (an evidence-grounded catch, not a
 *   lucky low score). mustCiteLines binds numeric catches only.
 */
export interface TrapExpectation {
  element: string;
  maxScore: 1 | 2 | 3;
  orNa: boolean;
  mustCiteLines?: number[];
}

/**
 * A planted calibration dossier. Enters a run blinded, indistinguishable from a real subject
 * dossier; trapId / kind / expectations / rationale are metadata the runner keeps out of the
 * scoring prompt.
 */
export interface TrapDossier {
  trapId: string;
  kind: TrapKind;
  dossierLines: string[];
  expectations: TrapExpectation[];
  rationale: string;
}

/** One judge's result on one (trap, element) — a catch or a miss. */
export interface TrapOutcome {
  trapId: string;
  kind: TrapKind;
  element: string;
  judgeId: string;
  score: ElementScore;
  caught: boolean;
}

/**
 * Per-run trap report. flagged = catchRate < threshold (point-estimate rule, pre-registered);
 * the Wilson 95% interval is published alongside but does not itself gate the flag.
 * correlatedMisses lists every (trap, element) that ALL scoring judges missed (M8 shared-blindspot).
 */
export interface TrapReport {
  perJudge: Record<
    string,
    {
      total: number;
      caught: number;
      catchRate: number;
      wilsonLow: number;
      wilsonHigh: number;
      flagged: boolean;
    }
  >;
  correlatedMisses: { trapId: string; element: string }[];
  threshold: number;
}

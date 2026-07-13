import type { CellRecord } from "../grading/types";
import type { TrapReport } from "../traps/types";
import type { FramingReport } from "../audit/framing";

export interface PairStat {
  scorer: string;
  adjudicator: string;
  opportunities: number;
  overturns: number;
  overturnRate: number;
}

export interface PairReport {
  pairs: PairStat[];
}

/**
 * Per ordered (scorer -> deciding-adjudicator) pair: how often the adjudicated finalScore differed
 * from that scorer's own score. The deciding adjudicator is the challenge adjudicator if present,
 * else the reconciler; a record with neither contributes nothing. Voided scorer slots are skipped
 * (a voided score is not a real opinion). Detects reciprocal leniency / targeting (spec §G1).
 */
export function pairOverturnAudit(records: CellRecord[]): PairReport {
  const map = new Map<string, PairStat>();

  for (const r of records) {
    const adjudicator =
      r.challengeAdjudication?.adjudicatorJudgeId ?? r.reconciliation?.adjudicatorJudgeId ?? null;
    if (!adjudicator) continue;

    for (const s of r.scores) {
      if (s.voided) continue;
      if (s.judgeId === adjudicator) continue; // no self-pairs (never happens at N=3)
      const key = `${s.judgeId}::${adjudicator}`;
      let stat = map.get(key);
      if (!stat) {
        stat = { scorer: s.judgeId, adjudicator, opportunities: 0, overturns: 0, overturnRate: 0 };
        map.set(key, stat);
      }
      stat.opportunities += 1;
      if (r.finalScore !== s.score) stat.overturns += 1;
    }
  }

  const pairs = [...map.values()].map((p) => ({
    ...p,
    overturnRate: p.opportunities ? p.overturns / p.opportunities : 0,
  }));
  pairs.sort((a, b) =>
    a.scorer === b.scorer ? a.adjudicator.localeCompare(b.adjudicator) : a.scorer.localeCompare(b.scorer),
  );
  return { pairs };
}

export interface JudgeQualityPerJudge {
  trapTotal: number | null;
  trapCatchRate: number | null;
  trapWilsonLow: number | null;
  trapWilsonHigh: number | null;
  trapFlagged: boolean | null;
  framingDelta: number | null;
  framingNaFlips: number | null;
  framingN: number | null;
  /** framingReport.perJudge[].bothNumeric; null when the judge has no framing entry. Published
   * alongside framingDelta so a delta of 0 backed by real both-numeric cells is distinguishable
   * from a delta of 0 with no both-numeric data at all (e.g. every sampled cell na-flipped). */
  framingBothNumeric: number | null;
}

export interface JudgeQualitySummary {
  threshold: number;
  traps: TrapReport;
  framing: FramingReport;
  pairs: PairReport;
  perJudge: Record<string, JudgeQualityPerJudge>;
  correlatedMisses: { trapId: string; element: string }[];
}

/**
 * Fuse the trap, framing, and pair reports into one JSON-ready object. perJudge unions the judge ids
 * from both the trap report and the framing report; a source that has no datum for a judge yields
 * null for that source's fields. Keys are sorted for deterministic serialization. Pure.
 */
export function judgeQualitySummary(
  trapReport: TrapReport,
  framingReport: FramingReport,
  pairReport: PairReport,
): JudgeQualitySummary {
  const framingById = new Map(framingReport.perJudge.map((p) => [p.judgeId, p]));
  const ids = [
    ...new Set([...Object.keys(trapReport.perJudge), ...framingReport.perJudge.map((p) => p.judgeId)]),
  ].sort();

  const perJudge: Record<string, JudgeQualityPerJudge> = {};
  for (const id of ids) {
    const t = trapReport.perJudge[id];
    const f = framingById.get(id);
    perJudge[id] = {
      trapTotal: t ? t.total : null,
      trapCatchRate: t ? t.catchRate : null,
      trapWilsonLow: t ? t.wilsonLow : null,
      trapWilsonHigh: t ? t.wilsonHigh : null,
      trapFlagged: t ? t.flagged : null,
      framingDelta: f ? f.delta : null,
      framingNaFlips: f ? f.naFlips : null,
      framingN: f ? f.n : null,
      framingBothNumeric: f ? f.bothNumeric : null,
    };
  }

  return {
    threshold: trapReport.threshold,
    traps: trapReport,
    framing: framingReport,
    pairs: pairReport,
    perJudge,
    correlatedMisses: trapReport.correlatedMisses,
  };
}

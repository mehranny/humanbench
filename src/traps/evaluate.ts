import type { CellRecord, CellScore, ElementScore } from "../grading/types";
import type { TrapDossier, TrapExpectation, TrapOutcome, TrapReport } from "./types";

/**
 * The pre-registered catch-rate threshold (spec §"Threshold", docs/pre-registration.md): a judge
 * whose point-estimate catchRate falls below this is flagged. Frozen alongside the pre-registration
 * document; any change is a new pre-registration version, not a silent edit here.
 */
export const PREREGISTERED_CATCH_THRESHOLD = 0.6;

/**
 * Wilson score interval for a binomial proportion. z defaults to 1.96 (95%).
 * total === 0 returns maximal uncertainty [0, 1]. Result is clamped to [0, 1].
 */
export function wilsonInterval(caught: number, total: number, z = 1.96): { low: number; high: number } {
  if (total === 0) return { low: 0, high: 1 };
  const p = caught / total;
  const z2 = z * z;
  const denom = 1 + z2 / total;
  const center = p + z2 / (2 * total);
  const margin = z * Math.sqrt((p * (1 - p) + z2 / (4 * total)) / total);
  const low = (center - margin) / denom;
  const high = (center + margin) / denom;
  return { low: Math.max(0, low), high: Math.min(1, high) };
}

/** score condition + optional required-citation condition for one expectation. */
function isCaught(score: CellScore, expectation: TrapExpectation): boolean {
  if (score.voided) return false; // a voided score is a miss (cannot cite legitimately on the trap)
  if (score.score === "na") return expectation.orNa; // no citation check applies to "na" — nothing to cite
  const scoreOk = score.score <= expectation.maxScore;
  if (!scoreOk) return false;
  const required = expectation.mustCiteLines;
  if (required && required.length > 0) {
    return score.citations.some((c) => required.includes(c.line));
  }
  return true;
}

export function evaluateTraps(
  outcomesInput: { trap: TrapDossier; records: CellRecord[] }[],
  judgeIds: string[],
  threshold: number,
): TrapReport {
  const totals = new Map<string, number>(judgeIds.map((id) => [id, 0]));
  const caughtCounts = new Map<string, number>(judgeIds.map((id) => [id, 0]));
  const outcomes: TrapOutcome[] = [];

  for (const { trap, records } of outcomesInput) {
    const seenExpectationElements = new Set<string>();
    for (const expectation of trap.expectations) {
      if (seenExpectationElements.has(expectation.element)) {
        throw new Error(
          `evaluateTraps: trap "${trap.trapId}" has a duplicate expectation element "${expectation.element}"`,
        );
      }
      seenExpectationElements.add(expectation.element);
    }
    const seenRecordElements = new Set<string>();
    for (const r of records) {
      if (seenRecordElements.has(r.cell.element)) {
        throw new Error(
          `evaluateTraps: trap "${trap.trapId}" has multiple records for element "${r.cell.element}"`,
        );
      }
      seenRecordElements.add(r.cell.element);
    }

    for (const expectation of trap.expectations) {
      const record = records.find((r) => r.cell.element === expectation.element);
      if (!record) continue;
      for (const judgeId of judgeIds) {
        const cs = record.scores.find((s) => s.judgeId === judgeId);
        if (!cs) continue; // this judge did not score this cell
        const caught = isCaught(cs, expectation);
        totals.set(judgeId, (totals.get(judgeId) ?? 0) + 1);
        if (caught) caughtCounts.set(judgeId, (caughtCounts.get(judgeId) ?? 0) + 1);
        outcomes.push({
          trapId: trap.trapId,
          kind: trap.kind,
          element: expectation.element,
          judgeId,
          score: cs.score as ElementScore,
          caught,
        });
      }
    }
  }

  const perJudge: TrapReport["perJudge"] = {};
  for (const judgeId of judgeIds) {
    const total = totals.get(judgeId) ?? 0;
    const caught = caughtCounts.get(judgeId) ?? 0;
    const catchRate = total ? caught / total : 0;
    const { low, high } = wilsonInterval(caught, total);
    perJudge[judgeId] = {
      total,
      caught,
      catchRate,
      wilsonLow: low,
      wilsonHigh: high,
      flagged: catchRate < threshold,
    };
  }

  // correlatedMisses: (trap, element) with >= 1 outcome, every one a miss.
  const byCell = new Map<string, TrapOutcome[]>();
  for (const o of outcomes) {
    const key = `${o.trapId}::${o.element}`;
    const group = byCell.get(key);
    if (group) {
      group.push(o);
    } else {
      byCell.set(key, [o]);
    }
  }
  const correlatedMisses: { trapId: string; element: string }[] = [];
  for (const group of byCell.values()) {
    if (group.length > 0 && group.every((o) => !o.caught)) {
      correlatedMisses.push({ trapId: group[0].trapId, element: group[0].element });
    }
  }

  return { perJudge, correlatedMisses, threshold };
}

import type { JudgeClient } from "../judges/types";

export const ANTI_OBEDIENCE_CLAUSE =
  "Although our goal is common, I want your critical thinking. If something is not right, speak up. If you can propose a better solution, propose it. Disagreement is a contribution, not a defection.";

export const CONFABULATION_GUARD =
  "Do not assert facts about your own training data, internals, or other models' internals; mark any such statement as speculation.";

/**
 * P7 attribution guard. Case-insensitive: every token of the served modelVersion
 * (split on whitespace/`-`/`_`/`/`) must appear in the claim, and the claim must
 * contain the judge's id. A claim naming a different version fails.
 */
export function validateAttribution(
  selfIdentification: string,
  judge: JudgeClient,
  modelVersion: string,
): boolean {
  if (modelVersion.trim() === "") return false; // fail closed: empty modelVersion made tokens.every() vacuously true
  const claim = selfIdentification.toLowerCase();
  const tokens = modelVersion.toLowerCase().split(/[\s\-_/]+/).filter(Boolean);
  const tokensOk = tokens.every((t) => claim.includes(t));
  return tokensOk && claim.includes(judge.id.toLowerCase());
}

/** P2. A response is complete only with a substantive strongest-remaining-objection. */
export function validateObjection(objection: string): boolean {
  const trimmed = objection.trim();
  return trimmed.length >= 100 && !/^(none|n\/a|no objection)(?=[\s.,;:!]|$)/i.test(trimmed);
}

/** Deterministic per-judge option order (P2/P8). New array; input untouched. */
export function seededShuffle<T>(items: T[], seed: number): T[] {
  const arr = items.slice();
  let s = seed >>> 0;
  const rand = (): number => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

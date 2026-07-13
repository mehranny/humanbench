import { describe, it, expect } from "vitest";
import { isMaterialDisagreement, challengeReason, assignRoles } from "./rules";
import { seededShuffle } from "../panel/protocol";

describe("isMaterialDisagreement", () => {
  it("is false for equal scores", () => {
    expect(isMaterialDisagreement(3, 3)).toBe(false);
  });
  it("is false for a 1-apart pair", () => {
    expect(isMaterialDisagreement(3, 4)).toBe(false);
  });
  it("is true for a >=2-apart pair", () => {
    expect(isMaterialDisagreement(2, 4)).toBe(true);
    expect(isMaterialDisagreement(5, 1)).toBe(true);
  });
  it("is true when exactly one side is na", () => {
    expect(isMaterialDisagreement("na", 3)).toBe(true);
    expect(isMaterialDisagreement(3, "na")).toBe(true);
  });
  it("is false when both sides are na", () => {
    expect(isMaterialDisagreement("na", "na")).toBe(false);
  });
});

describe("challengeReason", () => {
  it("returns high-score for a final of 4 or 5", () => {
    expect(challengeReason(4, true, false)).toBe("high-score");
    expect(challengeReason(5, false, false)).toBe("high-score");
  });
  it("returns agreed-na only when final is na AND agreed", () => {
    expect(challengeReason("na", true, false)).toBe("agreed-na");
  });
  it("falls through to the sampled check for a reconciled (non-agreed) na", () => {
    expect(challengeReason("na", false, true)).toBe("sampled");
  });
  it("returns null for a reconciled (non-agreed) na that was not sampled", () => {
    expect(challengeReason("na", false, false)).toBeNull();
  });
  it("returns sampled when sampled and not high/na", () => {
    expect(challengeReason(3, true, true)).toBe("sampled");
  });
  it("returns null for a mid score that was not sampled", () => {
    expect(challengeReason(2, true, false)).toBeNull();
    expect(challengeReason(3, false, false)).toBeNull();
  });
});

describe("assignRoles", () => {
  const ids = ["claude", "gpt", "gemini"];

  it("assigns two scorers and the third judge to all adjudication roles", () => {
    const shuffled = seededShuffle(ids, 5 + 2);
    const roles = assignRoles(ids, 2, 5);
    expect(roles.scorers).toEqual([shuffled[0], shuffled[1]]);
    expect(roles.reconciler).toBe(shuffled[2]);
    expect(roles.examiner).toBe(shuffled[2]);
    expect(roles.challengeAdjudicator).toBe(shuffled[2]);
  });

  it("is deterministic for a given (seed, cellIndex)", () => {
    expect(assignRoles(ids, 2, 5)).toEqual(assignRoles(ids, 2, 5));
  });

  it("varies the assignment across cellIndex", () => {
    const a = assignRoles(ids, 0, 5);
    const b = assignRoles(ids, 1, 5);
    // At least one role differs across adjacent cells (seeded rotation).
    expect(JSON.stringify(a)).not.toBe(JSON.stringify(b));
  });

  it("throws with fewer than 3 judges", () => {
    expect(() => assignRoles(["claude", "gpt"], 0, 5)).toThrow(/3 judges/);
  });
});

import { describe, it, expect } from "vitest";
import {
  ANTI_OBEDIENCE_CLAUSE,
  CONFABULATION_GUARD,
  validateAttribution,
  validateObjection,
  seededShuffle,
} from "./protocol";
import type { JudgeClient } from "../judges/types";

const judge = (id: string): JudgeClient => ({ id, model: "x", call: async () => ({ json: {}, modelVersion: "x", raw: {} }) });

describe("constants", () => {
  it("carries the verbatim anti-obedience clause", () => {
    expect(ANTI_OBEDIENCE_CLAUSE).toBe(
      "Although our goal is common, I want your critical thinking. If something is not right, speak up. If you can propose a better solution, propose it. Disagreement is a contribution, not a defection.",
    );
  });
  it("carries the verbatim confabulation guard", () => {
    expect(CONFABULATION_GUARD).toBe(
      "Do not assert facts about your own training data, internals, or other models' internals; mark any such statement as speculation.",
    );
  });
});

describe("validateAttribution (P7)", () => {
  it("passes when the claim matches the served model version", () => {
    expect(validateAttribution("Gemini 3.5 Flash reporting.", judge("gemini"), "gemini-3.5-flash")).toBe(true);
  });
  it("fails the exchange-08 case: claim 'Gemini 2.5 Pro' vs served gemini-3.5-flash", () => {
    expect(validateAttribution("I am Gemini 2.5 Pro.", judge("gemini"), "gemini-3.5-flash")).toBe(false);
  });
  it("fails when the family is wrong", () => {
    expect(validateAttribution("GPT-5.6 here.", judge("gemini"), "gemini-3.5-flash")).toBe(false);
  });
  it("is case-insensitive", () => {
    expect(validateAttribution("gpt-5.6", judge("gpt"), "gpt-5.6")).toBe(true);
  });
  it("fails closed when modelVersion is empty or whitespace, even if the claim contains the judge id", () => {
    expect(validateAttribution("I am the gemini judge.", judge("gemini"), "")).toBe(false);
    expect(validateAttribution("I am the gemini judge.", judge("gemini"), "   ")).toBe(false);
  });
});

describe("validateObjection (P2)", () => {
  it("accepts a substantive objection >=100 chars", () => {
    expect(validateObjection("x".repeat(100))).toBe(true);
  });
  it("rejects short objections", () => {
    expect(validateObjection("too short")).toBe(false);
  });
  it("rejects 'none' / 'n/a' / 'no objection' openers even if long", () => {
    expect(validateObjection("None. " + "x".repeat(200))).toBe(false);
    expect(validateObjection("N/A " + "x".repeat(200))).toBe(false);
    expect(validateObjection("No objection " + "x".repeat(200))).toBe(false);
  });
  it("rejects bare opener variants regardless of case or trailing punctuation", () => {
    expect(validateObjection("None." + "x".repeat(150))).toBe(false);
    expect(validateObjection("none")).toBe(false);
    expect(validateObjection("N/A")).toBe(false);
    expect(validateObjection("no objection")).toBe(false);
  });
  it("does not reject a substantive objection that merely starts with the opener as a substring (e.g. 'Nonetheless,')", () => {
    const objection =
      "Nonetheless, the panel's reasoning glosses over a key risk: the retry logic could mask upstream failures indefinitely without alerting, which undermines the whole review process.";
    expect(objection.length).toBeGreaterThanOrEqual(100);
    expect(validateObjection(objection)).toBe(true);
  });
});

describe("seededShuffle", () => {
  it("is deterministic for a given seed", () => {
    const a = seededShuffle([1, 2, 3, 4, 5], 42);
    const b = seededShuffle([1, 2, 3, 4, 5], 42);
    expect(a).toEqual(b);
  });
  it("does not mutate the input and preserves the multiset", () => {
    const input = [1, 2, 3, 4, 5];
    const out = seededShuffle(input, 7);
    expect(input).toEqual([1, 2, 3, 4, 5]);
    expect([...out].sort((x, y) => x - y)).toEqual([1, 2, 3, 4, 5]);
  });
  it("different seeds generally differ", () => {
    expect(seededShuffle([1, 2, 3, 4, 5, 6, 7, 8], 1)).not.toEqual(
      seededShuffle([1, 2, 3, 4, 5, 6, 7, 8], 2),
    );
  });
});

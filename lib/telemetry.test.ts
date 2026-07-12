import { describe, it, expect } from "vitest";
import { WEIGHTS, channelScores, composite, type ChannelKey } from "./telemetry";

describe("WEIGHTS", () => {
  it("uses the panel-median weights and sums to 1", () => {
    expect(WEIGHTS.code).toBeCloseTo(0.263);
    expect(WEIGHTS.papers).toBeCloseTo(0.211);
    expect(WEIGHTS.blog).toBeCloseTo(0.158);
    expect(WEIGHTS.talks).toBeCloseTo(0.158);
    expect(WEIGHTS.packages).toBeCloseTo(0.105);
    expect(WEIGHTS.x).toBeCloseTo(0.105);
    expect(Object.values(WEIGHTS).reduce((a, b) => a + b, 0)).toBeCloseTo(1);
  });
});

describe("channelScores", () => {
  it("log-scales so 10x raw magnitude does not mean 10x score", () => {
    const s = channelScores({ A: { code: 1000 }, B: { code: 100 } });
    expect(s.A.code).toBe(100);
    expect(s.B.code!).toBeGreaterThan(60); // log scale compresses
    expect(s.B.code!).toBeLessThan(100);
  });
  it("keeps null (no signal) as null, never 0", () => {
    const s = channelScores({ A: { code: 50 }, B: { code: null } });
    expect(s.B.code).toBeNull();
  });
});

describe("composite", () => {
  const ch = (v: Partial<Record<ChannelKey, number | null>>) => ({
    code: null, papers: null, blog: null, talks: null, packages: null, x: null, ...v,
  });
  it("returns null below 3 active channels (insufficient coverage)", () => {
    const r = composite({ A: ch({ x: 90, papers: 80 }) });
    expect(r.A.score).toBeNull();
    expect(r.A.coverage).toBe(2);
  });
  it("renormalizes weights over active channels at or above threshold", () => {
    const r = composite({ A: ch({ code: 100, papers: 100, blog: 100 }) });
    expect(r.A.score).toBe(100);
    expect(r.A.coverage).toBe(3);
  });
  it("weights channels by WEIGHTS within the active set", () => {
    const r = composite({ A: ch({ code: 100, papers: 0, blog: 0 }) });
    // code weight .263 over active sum (.263+.211+.158=.632) → 41.6
    expect(r.A.score).toBeCloseTo(41.6, 0);
  });
});

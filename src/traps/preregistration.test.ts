import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

function loadPrereg(): string {
  const path = fileURLToPath(new URL("../../docs/pre-registration.md", import.meta.url));
  return readFileSync(path, "utf8");
}

const KINDS = [
  "inflated-stated",
  "halo-bait",
  "fabricated-specifics",
  "anchor-repeat",
  "cross-doc-contradiction",
  "metric-swap",
  "stale-evidence",
  "unsupported-causal",
];

const REQUIRED_SECTIONS = [
  "Trap taxonomy",
  "Catch definition",
  "Threshold",
  "Sample-size guidance",
  "Framing-delta metric",
  "Correlated-miss reporting",
  "Freeze",
];

describe("pre-registration document (frozen, no TBD)", () => {
  const doc = loadPrereg();

  it("names every trap kind", () => {
    for (const kind of KINDS) expect(doc).toContain(kind);
  });

  it("contains every mandated section", () => {
    for (const section of REQUIRED_SECTIONS) expect(doc).toContain(section);
  });

  it("pins the catch-rate threshold at 0.6", () => {
    expect(doc).toContain("0.6");
  });

  it("commits to Wilson 95% intervals and >= 8 trap cells per judge", () => {
    expect(doc).toContain("Wilson");
    expect(doc).toMatch(/(≥|>=)\s*8/);
  });

  it("states the flag consequence and that weighting is deferred to v2.1", () => {
    expect(doc.toLowerCase()).toContain("banner");
    expect(doc).toContain("v2.1");
  });

  it("has no TBD/TODO placeholders", () => {
    expect(doc).not.toMatch(/\bTBD\b/);
    expect(doc).not.toMatch(/\bTODO\b/);
  });

  it("flags a judge with total == 0 unconditionally (point estimate 0 < 0.6)", () => {
    expect(doc).toMatch(/total\s*==\s*0.{0,80}is flagged/s);
    expect(doc).toContain("0 < 0.6");
  });

  it("pins the framing-delta audit sample to seededShuffle with a decorrelated +104729 offset", () => {
    expect(doc).toContain("seededShuffle");
    expect(doc).toContain("104729");
    expect(doc).toContain("Math.round");
    expect(doc).toMatch(/cells\.length\s*[×x*]\s*sampleFraction/);
    expect(doc.toLowerCase()).toContain("task 6's contract tests");
  });
});

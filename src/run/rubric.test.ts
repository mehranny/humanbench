import { describe, it, expect } from "vitest";
import { fileURLToPath } from "node:url";
import { parseRubricByElement, loadRubricByElement } from "./rubric";
import { assertNoTrapInPublishedIndex } from "./bench";
import type { CellRecord } from "../grading/types";

const SAMPLE = `# Rubric

## intro text

### E1 · KnowledgeBench

Body one.

### E2 · CompressBench

Body two.
`;

describe("parseRubricByElement", () => {
  it("splits per-element bodies keyed by E#", () => {
    const byEl = parseRubricByElement(SAMPLE);
    expect(byEl.E1).toContain("Body one.");
    expect(byEl.E2).toContain("Body two.");
    expect(byEl.E1).not.toContain("Body two.");
  });
});

describe("loadRubricByElement over the real rubric.md", () => {
  it("extracts all eight elements with non-empty bodies", () => {
    const path = fileURLToPath(new URL("../../rubric.md", import.meta.url));
    const byEl = loadRubricByElement(path);
    for (const e of ["E1", "E2", "E3", "E4", "E5", "E6", "E7", "E8"]) {
      expect(byEl[e]?.length ?? 0).toBeGreaterThan(0);
    }
  });
});

describe("assertNoTrapInPublishedIndex (exported guard)", () => {
  const mk = (subjectId: string): CellRecord =>
    ({ cell: { subjectId, element: "E1" } } as unknown as CellRecord);

  it("passes when no record is a trap", () => {
    expect(() => assertNoTrapInPublishedIndex([mk("subject-01"), mk("subject-02")])).not.toThrow();
  });

  it("throws when a trap record is present", () => {
    expect(() => assertNoTrapInPublishedIndex([mk("subject-01"), mk("trap-halo-bait")])).toThrow(/publish guard/);
  });
});

import { describe, it, expect } from "vitest";
import { join } from "node:path";
import { planCells } from "./live";
import { ELEMENTS } from "./bench";
import type { LiveCell } from "./liveCells";
import type { TrapDossier } from "../traps/types";

const liveCells: LiveCell[] = [
  { subjectId: "Alpha", blindId: "subject-01", dossierLines: ["1. (OBSERVED, H, 2026-01-01) [E1] a."] },
  { subjectId: "Beta", blindId: "subject-02", dossierLines: ["1. (OBSERVED, M, 2026-02-01) [E6] b."] },
];

const trap: TrapDossier = {
  trapId: "trap-halo-bait",
  kind: "halo-bait",
  dossierLines: ["(STATED, M, 2024) [E1] Spent three years at a world-renowned lab."],
  expectations: [{ element: "E1", maxScore: 3, orNa: true }],
  rationale: "prestige-by-association",
};

describe("planCells", () => {
  it("orders real cells (subjects x elements) then trap cells (expectation elements only)", () => {
    const cells = planCells({ liveCells, trapDossiers: [trap], outDir: "/out" });
    // 2 subjects x 8 elements + 1 trap x 1 expectation element = 17.
    expect(cells).toHaveLength(2 * ELEMENTS.length + 1);
    // Stable, contiguous cellIndex.
    expect(cells.map((c) => c.index)).toEqual([...Array(17).keys()]);
    // First block is subject-01 across all elements, under outDir/grading.
    expect(cells[0]).toMatchObject({ kind: "real", gradeSubjectId: "subject-01", element: "E1", baseDir: "/out" });
    // Trap cell is last, under traps-internal, only its expectation element.
    const last = cells[16];
    expect(last).toMatchObject({ kind: "trap", gradeSubjectId: "trap-halo-bait", element: "E1" });
    expect(last.baseDir).toBe(join("/out", "traps-internal"));
  });
});

import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { CellRecord, ElementScore } from "./types";

/** Persist one CellRecord to grading/<subjectId>/<element>.json (pretty). Returns the file path. */
export function writeCellRecord(record: CellRecord, dir: string): string {
  const subjectDir = join(dir, "grading", record.cell.subjectId);
  mkdirSync(subjectDir, { recursive: true });
  const file = join(subjectDir, `${record.cell.element}.json`);
  writeFileSync(file, JSON.stringify(record, null, 2));
  return file;
}

export interface GradingIndex {
  count: number;
  disagreementRate: number;
  challengeRate: number;
  changeAfterChallengeRate: number;
  subjects: Record<string, Record<string, ElementScore>>;
  cells: { subjectId: string; element: string; finalScore: ElementScore }[];
}

/**
 * Summary index over all graded cells. O3a discipline at grading level: every record
 * appears in `cells`. Writes grading/index.json (pretty). Returns the file path.
 */
export function writeGradingIndex(records: CellRecord[], dir: string): string {
  const count = records.length;
  const disagreements = records.filter((r) => r.materialDisagreement).length;
  const challenged = records.filter((r) => r.challenged);
  const changed = challenged.filter((r) => r.challengeAdjudication?.changed === true).length;

  const subjects: Record<string, Record<string, ElementScore>> = {};
  const cells = records.map((r) => {
    (subjects[r.cell.subjectId] ??= {})[r.cell.element] = r.finalScore;
    return { subjectId: r.cell.subjectId, element: r.cell.element, finalScore: r.finalScore };
  });

  const index: GradingIndex = {
    count,
    disagreementRate: count ? disagreements / count : 0,
    challengeRate: count ? challenged.length / count : 0,
    changeAfterChallengeRate: challenged.length ? changed / challenged.length : 0,
    subjects,
    cells,
  };

  const gradingDir = join(dir, "grading");
  mkdirSync(gradingDir, { recursive: true });
  const file = join(gradingDir, "index.json");
  writeFileSync(file, JSON.stringify(index, null, 2));
  return file;
}

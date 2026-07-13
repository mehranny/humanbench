import { describe, it, expect } from "vitest";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parseEvidenceLines, loadLiveCells } from "./liveCells";

const DOSSIER_01 = `# Dossier: subject-01

## Evidence (numbered; cite line numbers in justifications)

1. (OBSERVED, H, 2026-06-18) [E1] [SUBJECT] built a thing with specifics.
2. (STATED, M, 2026-07-10) [E6] [SUBJECT] claims low public presence.

## Telemetry (log-scaled channel signals; n/a = no public signal)

- code: relative signal 65.9/100 (log-scaled, cohort-normalized)
- blog: n/a — no public signal
`;

const DOSSIER_02 = `# Dossier: subject-02

## Evidence

1. (OBSERVED, M, 2026-03-01) [E4] Ships public repos, 12 of them.

## Telemetry
- code: relative signal 40/100 (log-scaled, cohort-normalized)
`;

describe("parseEvidenceLines", () => {
  it("returns only the numbered evidence lines, excluding telemetry bullets and headings", () => {
    expect(parseEvidenceLines(DOSSIER_01)).toEqual([
      "1. (OBSERVED, H, 2026-06-18) [E1] [SUBJECT] built a thing with specifics.",
      "2. (STATED, M, 2026-07-10) [E6] [SUBJECT] claims low public presence.",
    ]);
  });
});

describe("loadLiveCells", () => {
  function fixtureCorpus(): { dossierDir: string; keyPath: string } {
    const dir = mkdtempSync(join(tmpdir(), "livecells-"));
    writeFileSync(join(dir, "subject-01.md"), DOSSIER_01);
    writeFileSync(join(dir, "subject-02.md"), DOSSIER_02);
    const keyPath = join(dir, "key.json");
    writeFileSync(
      keyPath,
      JSON.stringify({ orderings: {}, "subject-01": "Alpha", "subject-02": "Beta" }),
    );
    return { dossierDir: dir, keyPath };
  }

  it("maps blind ids to real names and attaches evidence lines, in deterministic filename order", () => {
    const cells = loadLiveCells(fixtureCorpus());
    expect(cells.map((c) => c.blindId)).toEqual(["subject-01", "subject-02"]);
    expect(cells.map((c) => c.subjectId)).toEqual(["Alpha", "Beta"]);
    expect(cells[0].dossierLines).toHaveLength(2);
    expect(cells[1].dossierLines).toEqual(["1. (OBSERVED, M, 2026-03-01) [E4] Ships public repos, 12 of them."]);
  });

  it("throws when a dossier has no key entry", () => {
    const dir = mkdtempSync(join(tmpdir(), "livecells-nokey-"));
    writeFileSync(join(dir, "subject-09.md"), DOSSIER_02);
    const keyPath = join(dir, "key.json");
    writeFileSync(keyPath, JSON.stringify({ orderings: {} }));
    expect(() => loadLiveCells({ dossierDir: dir, keyPath })).toThrow(/subject-09/);
  });
});

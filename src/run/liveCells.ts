import { readFileSync, readdirSync } from "node:fs";
import { basename, join } from "node:path";

/**
 * One gradable v1 subject. `blindId` (subject-NN) is the grading id that enters records and the
 * published index; `subjectId` (real name from the key) is provenance only and never enters a prompt.
 */
export interface LiveCell {
  subjectId: string;
  blindId: string;
  dossierLines: string[];
}

const EVIDENCE_LINE = /^\d+\.\s/;
const HEADING = /^##\s/;

/**
 * Extract the numbered evidence lines from a v1 dossier markdown document. Scans from the "## Evidence"
 * heading to the next "## " heading, keeping only lines that start with "N. " (the numbered evidence
 * rows). Telemetry bullets ("- code: ...") are Track-C signals, not line-citable evidence, so they are
 * excluded. Pure.
 */
export function parseEvidenceLines(md: string): string[] {
  const lines = md.split("\n");
  const start = lines.findIndex((l) => HEADING.test(l) && /Evidence/i.test(l));
  if (start === -1) return [];
  const out: string[] = [];
  for (let i = start + 1; i < lines.length; i++) {
    if (HEADING.test(lines[i])) break; // reached the next section (## Telemetry)
    if (EVIDENCE_LINE.test(lines[i])) out.push(lines[i].replace(/\s+$/, ""));
  }
  return out;
}

/**
 * Load the committed v1 corpus into gradable LiveCells. Reads every *.md in `dossierDir` (sorted for
 * determinism), maps its subject-NN stem to the real name via `keyPath` (data/dossier-key.json), and
 * attaches the evidence lines. Excludes nothing (subject-13 anchor included). Throws if a dossier has
 * no evidence lines or no matching key entry.
 */
export function loadLiveCells(opts: { dossierDir: string; keyPath: string }): LiveCell[] {
  const key = JSON.parse(readFileSync(opts.keyPath, "utf8")) as Record<string, unknown>;
  const files = readdirSync(opts.dossierDir)
    .filter((f) => f.endsWith(".md"))
    .sort();

  return files.map((file) => {
    const blindId = basename(file, ".md");
    const real = key[blindId];
    if (typeof real !== "string" || real.length === 0) {
      throw new Error(`liveCells: no key entry for "${blindId}" in ${opts.keyPath}`);
    }
    const dossierLines = parseEvidenceLines(readFileSync(join(opts.dossierDir, file), "utf8"));
    if (dossierLines.length === 0) {
      throw new Error(`liveCells: dossier "${blindId}" has no numbered evidence lines`);
    }
    return { subjectId: real, blindId, dossierLines };
  });
}

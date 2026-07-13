import type { CellScore, Citation } from "./types";

export interface CiteFailure {
  citation: Citation;
  reason: "no-such-line" | "quote-mismatch" | "no-citation";
}
export interface CiteCheckResult {
  ok: boolean;
  failures: CiteFailure[];
}

const normalizeWs = (s: string): string => s.replace(/\s+/g, " ").trim();

/**
 * G4 part 1 — code-level cite check. Pure.
 * - line must be a 1-indexed line that exists in dossierLines.
 * - quote (whitespace-normalized) must be a substring of that line (whitespace-normalized).
 * - a numeric score with zero citations fails with a synthetic "no-citation" failure.
 * - an "na" score with zero citations passes; any citations present are still checked.
 */
export function checkCitations(score: CellScore, dossierLines: string[]): CiteCheckResult {
  const failures: CiteFailure[] = [];

  if (score.score !== "na" && score.citations.length === 0) {
    failures.push({ citation: { line: 0, quote: "" }, reason: "no-citation" });
    return { ok: false, failures };
  }

  for (const citation of score.citations) {
    if (!Number.isInteger(citation.line) || citation.line < 1 || citation.line > dossierLines.length) {
      failures.push({ citation, reason: "no-such-line" });
      continue;
    }
    const lineText = normalizeWs(dossierLines[citation.line - 1]);
    const normalizedQuote = normalizeWs(citation.quote);
    if (normalizedQuote === "" || !lineText.includes(normalizedQuote)) {
      failures.push({ citation, reason: "quote-mismatch" });
    }
  }

  return { ok: failures.length === 0, failures };
}

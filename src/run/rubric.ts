import { readFileSync } from "node:fs";

/**
 * Split rubric markdown into per-element text keyed by "E1".."E8", by its "### E1 ..." headers.
 * Mirrors the logic previously inlined in scripts/run-bench.mjs; factored out so the bench and live
 * run scripts share one implementation. Pure.
 */
export function parseRubricByElement(text: string): Record<string, string> {
  const byElement: Record<string, string> = {};
  const parts = text.split(/^###\s+(E[1-8])\b/m);
  // parts = [preamble, "E1", body1, "E2", body2, ...]
  for (let i = 1; i < parts.length; i += 2) {
    byElement[parts[i]] = parts[i + 1].trim();
  }
  return byElement;
}

/** Read and parse a rubric markdown file into per-element text. */
export function loadRubricByElement(path: string): Record<string, string> {
  return parseRubricByElement(readFileSync(path, "utf8"));
}

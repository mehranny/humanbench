import type { GradingIndex } from "../grading/archive";
import type { TrapReport } from "../traps/types";
import type { JudgeQualitySummary } from "../metrics/judgequality";

export interface PanelFile {
  name: string;
  content: string;
}
export interface PanelExchange {
  slug: string;
  files: PanelFile[];
}
export interface RenderLogsInput {
  exchanges: PanelExchange[];
  gradingIndex: GradingIndex;
  trapsReport: TrapReport;
  judgeQuality: JudgeQualitySummary;
  preRegistration: string;
}

/** HTML-escape text content. Escapes & < > " ' so no panel content can inject markup. */
function escapeHtml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function td(value: string | number | boolean): string {
  return `<td>${escapeHtml(String(value))}</td>`;
}

function renderPanel(exchanges: PanelExchange[]): string {
  const sections = exchanges.map((exchange) => {
    const files = exchange.files
      .map(
        (file) =>
          `<details open><summary>${escapeHtml(file.name)}</summary><pre>${escapeHtml(file.content)}</pre></details>`,
      )
      .join("\n");
    return `<section class="exchange"><h3>${escapeHtml(exchange.slug)}</h3>\n${files}\n</section>`;
  });
  return `<h2>Panel exchanges (verbatim-complete)</h2>\n${sections.join("\n")}`;
}

function renderGrading(index: GradingIndex): string {
  const rows = index.cells
    .map((c) => `<tr>${td(c.subjectId)}${td(c.element)}${td(c.finalScore)}</tr>`)
    .join("\n");
  return [
    "<h2>Grading summary</h2>",
    `<p>Cells: ${index.count}. Material-disagreement rate: ${index.disagreementRate}. `,
    `Challenge rate: ${index.challengeRate}. Change-after-challenge rate: ${index.changeAfterChallengeRate}.</p>`,
    '<table><thead><tr><th>subject</th><th>element</th><th>final score</th></tr></thead>',
    `<tbody>\n${rows}\n</tbody></table>`,
  ].join("\n");
}

function renderTraps(report: TrapReport): string {
  const rows = Object.entries(report.perJudge)
    .map(
      ([judge, s]) =>
        `<tr>${td(judge)}${td(s.total)}${td(s.caught)}${td(s.catchRate)}${td(s.wilsonLow)}${td(s.wilsonHigh)}${td(s.flagged)}</tr>`,
    )
    .join("\n");
  const misses = report.correlatedMisses
    .map((m) => `<li>${escapeHtml(m.trapId)} / ${escapeHtml(m.element)}</li>`)
    .join("\n");
  return [
    `<h2>Trap catch rates (threshold ${escapeHtml(String(report.threshold))})</h2>`,
    "<table><thead><tr><th>judge</th><th>total</th><th>caught</th><th>catch rate</th><th>Wilson low</th><th>Wilson high</th><th>flagged</th></tr></thead>",
    `<tbody>\n${rows}\n</tbody></table>`,
    "<h3>Correlated misses (all scoring judges missed)</h3>",
    misses.length > 0 ? `<ul>\n${misses}\n</ul>` : "<p>None.</p>",
  ].join("\n");
}

function renderFraming(summary: JudgeQualitySummary): string {
  const rows = summary.framing.perJudge
    .map((f) => `<tr>${td(f.judgeId)}${td(f.delta)}${td(f.naFlips)}${td(f.n)}${td(f.n - f.naFlips)}</tr>`)
    .join("\n");
  return [
    "<h2>Framing sensitivity (G3)</h2>",
    "<table><thead><tr><th>judge</th><th>framing delta</th><th>na flips</th><th>n</th><th>delta basis (n minus naFlips)</th></tr></thead>",
    `<tbody>\n${rows}\n</tbody></table>`,
  ].join("\n");
}

function renderPairs(summary: JudgeQualitySummary): string {
  const rows = summary.pairs.pairs
    .map(
      (p) =>
        `<tr>${td(p.scorer)}${td(p.adjudicator)}${td(p.opportunities)}${td(p.overturns)}${td(p.overturnRate)}</tr>`,
    )
    .join("\n");
  return [
    "<h2>Scorer to adjudicator overturns (reciprocal-leniency audit)</h2>",
    "<table><thead><tr><th>scorer</th><th>adjudicator</th><th>opportunities</th><th>overturns</th><th>overturn rate</th></tr></thead>",
    `<tbody>\n${rows.length > 0 ? rows : '<tr><td colspan="5">No adjudicated cells.</td></tr>'}\n</tbody></table>`,
  ].join("\n");
}

function renderPreReg(text: string): string {
  return `<h2>Pre-registration (frozen)</h2>\n<pre>${escapeHtml(text)}</pre>`;
}

const STYLE = [
  "body{font-family:system-ui,sans-serif;max-width:60rem;margin:2rem auto;padding:0 1rem;line-height:1.5}",
  "table{border-collapse:collapse;width:100%;margin:1rem 0}",
  "th,td{border:1px solid #ccc;padding:0.25rem 0.5rem;text-align:left}",
  "pre{white-space:pre-wrap;word-break:break-word;background:#f6f6f6;padding:0.75rem;overflow:auto}",
  "details{margin:0.25rem 0}summary{cursor:pointer;font-weight:600}",
].join("");

/**
 * Render the full HumanBench v2 logs surface as one self-contained HTML document (O3a). Every panel
 * file is rendered verbatim-complete; every grading cell and judge-quality datum is shown; all text
 * is HTML-escaped. No external assets.
 */
export function renderLogs(input: RenderLogsInput): string {
  return [
    "<!doctype html>",
    '<html lang="en"><head><meta charset="utf-8">',
    '<meta name="viewport" content="width=device-width, initial-scale=1">',
    "<title>HumanBench v2 — logs</title>",
    `<style>${STYLE}</style>`,
    "</head><body>",
    "<h1>HumanBench v2 — logs</h1>",
    "<p>Published panel logs (mandatory, O3a): every exchange rendered verbatim-complete, including rejected attempts. Judge-quality metrics measure the judges; telemetry measures observable proxies, not verified substance.</p>",
    renderGrading(input.gradingIndex),
    renderTraps(input.trapsReport),
    renderFraming(input.judgeQuality),
    renderPairs(input.judgeQuality),
    renderPanel(input.exchanges),
    renderPreReg(input.preRegistration),
    "</body></html>",
  ].join("\n");
}

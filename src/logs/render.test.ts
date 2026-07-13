import { describe, it, expect } from "vitest";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { join } from "node:path";
import { renderLogs, type PanelExchange, type RenderLogsInput } from "./render";
import type { GradingIndex } from "../grading/archive";
import type { TrapReport } from "../traps/types";
import type { JudgeQualitySummary } from "../metrics/judgequality";

const gradingIndex: GradingIndex = {
  count: 2,
  disagreementRate: 0,
  challengeRate: 0.5,
  changeAfterChallengeRate: 0,
  subjects: { "subject-01": { E1: 3 }, "subject-02": { E1: "na" } },
  cells: [
    { subjectId: "subject-01", element: "E1", finalScore: 3 },
    { subjectId: "subject-02", element: "E1", finalScore: "na" },
  ],
};

const trapsReport: TrapReport = {
  perJudge: {
    claude: { total: 8, caught: 6, catchRate: 0.75, wilsonLow: 0.41, wilsonHigh: 0.93, flagged: false },
    gpt: { total: 8, caught: 3, catchRate: 0.375, wilsonLow: 0.14, wilsonHigh: 0.69, flagged: true },
  },
  correlatedMisses: [{ trapId: "trap-halo-bait", element: "E1" }],
  threshold: 0.6,
};

const judgeQuality: JudgeQualitySummary = {
  threshold: 0.6,
  traps: trapsReport,
  framing: {
    perJudge: [{ judgeId: "claude", delta: 0.5, naFlips: 1, n: 10, bothNumeric: 9 }],
    sampledCells: [{ subjectId: "subject-01", element: "E1" }],
    modelVersions: { claude: { lenient: ["cm"], skeptical: ["cm"] } },
  },
  pairs: { pairs: [{ scorer: "claude", adjudicator: "gemini", opportunities: 4, overturns: 1, overturnRate: 0.25 }] },
  perJudge: {
    claude: {
      trapTotal: 8, trapCatchRate: 0.75, trapWilsonLow: 0.41, trapWilsonHigh: 0.93, trapFlagged: false,
      framingDelta: 0.5, framingNaFlips: 1, framingN: 10, framingBothNumeric: 9,
    },
  },
  correlatedMisses: [{ trapId: "trap-halo-bait", element: "E1" }],
};

function baseInput(exchanges: PanelExchange[]): RenderLogsInput {
  return { exchanges, gradingIndex, trapsReport, judgeQuality, preRegistration: "# Pre-registration\nFROZEN threshold 0.6." };
}

describe("renderLogs — escaping + report content", () => {
  it("escapes HTML in panel content", () => {
    const html = renderLogs(baseInput([{ slug: "99-test", files: [{ name: "prompt.md", content: "<script>alert('x')</script>" }] }]));
    expect(html).toContain("&lt;script&gt;alert(&#39;x&#39;)&lt;/script&gt;");
    expect(html).not.toContain("<script>alert");
  });

  it("references every grading cell and the judge-quality tables", () => {
    const html = renderLogs(baseInput([]));
    expect(html).toContain("subject-01");
    expect(html).toContain("subject-02");
    expect(html).toContain("na"); // "na" rendered, never 0
    expect(html).toContain("0.75"); // claude trap catch rate
    expect(html).toContain("trap-halo-bait"); // correlated miss
    expect(html).toContain("0.25"); // pair overturn rate
    expect(html).toContain("FROZEN threshold 0.6"); // pre-registration verbatim
  });
});

describe("renderLogs — framing table delta basis", () => {
  it("renders bothNumeric (the true delta denominator), not n minus naFlips, when both-na cells exist", () => {
    // n=5, naFlips=2, bothNumeric=2: bothNa cells (1) mean n - naFlips = 3 != bothNumeric = 2.
    const jq: JudgeQualitySummary = {
      ...judgeQuality,
      framing: {
        perJudge: [{ judgeId: "claude", delta: 0.5, naFlips: 2, n: 5, bothNumeric: 2 }],
        sampledCells: [{ subjectId: "subject-01", element: "E1" }],
        modelVersions: { claude: { lenient: ["cm"], skeptical: ["cm"] } },
      },
    };
    const html = renderLogs({ ...baseInput([]), judgeQuality: jq });
    expect(html).toContain("bothNumeric");
    // The old (wrong) basis n - naFlips = 3 must not appear as a rendered basis value.
    const rowMatch = html.match(/<tr><td>claude<\/td><td>0\.5<\/td><td>2<\/td><td>5<\/td>.*?<\/tr>/);
    expect(rowMatch).not.toBeNull();
    const row = rowMatch![0];
    expect(row).toContain("<td>2</td>"); // bothNumeric basis value
    expect(row).not.toContain("<td>3</td>"); // old n - naFlips must not appear
  });
});

describe("renderLogs — O3a verbatim-completeness over the REAL panel archive", () => {
  const panelRoot = fileURLToPath(new URL("../../panel", import.meta.url));

  function realExchanges(): PanelExchange[] {
    return readdirSync(panelRoot)
      .filter((d) => statSync(join(panelRoot, d)).isDirectory())
      .map((slug) => ({
        slug,
        files: readdirSync(join(panelRoot, slug))
          .filter((f) => statSync(join(panelRoot, slug, f)).isFile())
          .map((name) => ({ name, content: readFileSync(join(panelRoot, slug, name), "utf8") })),
      }));
  }

  function escapeHtml(s: string): string {
    return s
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  it("renders every panel file verbatim-complete (missing/truncated exchange fails the build)", () => {
    const exchanges = realExchanges();
    expect(exchanges.length).toBeGreaterThan(0);
    const html = renderLogs(baseInput(exchanges));
    for (const exchange of exchanges) {
      expect(html).toContain(exchange.slug);
      for (const file of exchange.files) {
        expect(html).toContain(escapeHtml(file.name));
        expect(html).toContain(escapeHtml(file.content));
      }
    }
  });
});

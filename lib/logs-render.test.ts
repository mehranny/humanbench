import { describe, it, expect, beforeAll } from "vitest";
import { readFileSync, existsSync } from "node:fs";
import { fileURLToPath } from "node:url";

/**
 * Completeness guard for /rockstars/logs.
 *
 * The panel logs page reads every panel/{NN}/*.md file at build time and
 * renders it (prompt.md verbatim in a <pre>, responses through a light
 * markdown -> JSX renderer). A prior bug in that renderer silently dropped
 * lines from some prompts (numbered "Deliverables:" lists, "- " bullets,
 * non-indented wrapped lines) without erroring — the page just looked
 * shorter. This test is a mechanical, whitespace-normalized check that every
 * non-empty line of every panel/{NN}/prompt.md + response file appears
 * somewhere in the prerendered HTML for that exchange's section, so a future
 * renderer change that regresses this fails the build instead of a reader
 * finding a truncated brief.
 *
 * Requires `npm run build` to have run first (reads .next/server output).
 */

const PANEL_DIR = fileURLToPath(new URL("../panel", import.meta.url));
const HTML_PATH = fileURLToPath(
  new URL("../../.next/server/app/rockstars/logs.html", import.meta.url),
);

const EXCHANGE_DIRS = [
  "01-design-consultation",
  "02-model-audition",
  "03-final-approval",
  "04-verified-rule-ratification",
  "05-presentation-roast",
  "06-ship-verdict",
  "07-trackd-codesign",
];

type ResponseRef = { file: string };
type ExchangeIndex = { slug: string; prompt: string; responses: ResponseRef[] };

function decodeEntities(s: string): string {
  return s
    .replace(/&quot;/g, '"')
    .replace(/&#x27;/g, "'")
    .replace(/&#39;/g, "'")
    .replace(/&mdash;/g, "—")
    .replace(/&ndash;/g, "–")
    .replace(/&rsquo;/g, "’")
    .replace(/&lsquo;/g, "‘")
    .replace(/&ldquo;/g, "“")
    .replace(/&rdquo;/g, "”")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">");
}

/** Extract the tag-stripped, whitespace-normalized text of one exchange's <div class="hb-m" id="{slug}">…</div>. */
function sectionText(html: string, slug: string): string {
  const startMarker = `id="${slug}"`;
  const startIdx = html.indexOf(startMarker);
  if (startIdx === -1) throw new Error(`section ${slug} not found in prerendered HTML`);
  const nextIdx = html.indexOf('class="hb-m" id="', startIdx + startMarker.length);
  const endIdx = nextIdx === -1 ? html.length : nextIdx;
  const seg = html.slice(startIdx, endIdx);
  return decodeEntities(seg.replace(/<[^>]+>/g, " "))
    .replace(/\s+/g, " ")
    // A closing inline tag (</em>, </strong>, </code>) becomes a literal space even when
    // immediately followed by punctuation in the source markdown (e.g. "*word*, rest").
    // That's a tag-stripping artifact of this check, not a content difference — collapse it.
    .replace(/ ([,.;:!?)])/g, "$1")
    .trim();
}

/** Normalize one source line the way the page's rendering strips markdown syntax that has no textual representation. */
function normalizeSourceLine(line: string): string | null {
  let l = line.trim();
  if (!l) return null;
  if (/^\|?[\s:|-]+\|?$/.test(l) && l.includes("-")) return null; // table separator row
  if (/^-{3,}\s*$/.test(l) || /^\*{3,}\s*$/.test(l)) return null; // horizontal rule
  l = l.replace(/^#{1,6}\s+/, "");
  l = l.replace(/^[-*]\s+/, "");
  l = l.replace(/^\d+\.\s+/, "");
  l = l.replace(/^>\s?/, "");
  if (l.startsWith("|")) l = l.replace(/^\|/, "").replace(/\|$/, "").replace(/\|/g, " ");
  l = l.replace(/\*\*([^*]+?)\*\*/g, "$1");
  l = l.replace(/`([^`]+?)`/g, "$1");
  l = l.replace(/\*([^*\n]+?)\*/g, "$1");
  return l.replace(/\s+/g, " ").trim() || null;
}

describe("panel logs page — every prompt.md and response file renders complete and verbatim", () => {
  let html: string;

  beforeAll(() => {
    if (!existsSync(HTML_PATH)) {
      throw new Error(
        `${HTML_PATH} does not exist — run \`npm run build\` before \`npx vitest run\` so this ` +
          `test can check the prerendered output.`,
      );
    }
    html = readFileSync(HTML_PATH, "utf8");
  });

  for (const dir of EXCHANGE_DIRS) {
    it(`exchange ${dir}: prompt + all responses fully present`, () => {
      const base = new URL(`../panel/${dir}/`, import.meta.url);
      const index = JSON.parse(
        readFileSync(fileURLToPath(new URL("index.json", base)), "utf8"),
      ) as ExchangeIndex;

      const text = sectionText(html, index.slug);
      const files = [index.prompt, ...index.responses.map((r) => r.file)];

      for (const file of files) {
        const src = readFileSync(fileURLToPath(new URL(file, base)), "utf8");
        const missing: string[] = [];
        for (const rawLine of src.split(/\r?\n/)) {
          const norm = normalizeSourceLine(rawLine);
          if (!norm) continue;
          if (!text.includes(norm)) missing.push(norm);
        }
        expect(missing, `${dir}/${file} — lines missing from rendered output:\n${missing.join("\n")}`).toEqual(
          [],
        );
      }
    });
  }
});

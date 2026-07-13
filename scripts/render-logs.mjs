// Run with: npx tsx scripts/render-logs.mjs
// Reads the panel/ archive + grading/*.json + docs/pre-registration.md and writes logs/index.html.
// Run `npm run bench` first so the grading JSON exists. logs/ is a gitignored build output.
import { readFileSync, readdirSync, statSync, mkdirSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { renderLogs } from "../src/logs/render.ts";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const panelRoot = join(ROOT, "panel");

function readExchanges() {
  return readdirSync(panelRoot)
    .filter((d) => statSync(join(panelRoot, d)).isDirectory())
    .map((slug) => ({
      slug,
      files: readdirSync(join(panelRoot, slug))
        .filter((f) => statSync(join(panelRoot, slug, f)).isFile())
        .map((name) => ({ name, content: readFileSync(join(panelRoot, slug, name), "utf8") })),
    }));
}

function readJson(path) {
  let text;
  try {
    text = readFileSync(path, "utf8");
  } catch (err) {
    if (err && err.code === "ENOENT") {
      throw new Error(`missing ${path} — run 'npm run bench' first to generate grading output`);
    }
    throw err;
  }
  try {
    return JSON.parse(text);
  } catch (err) {
    throw new Error(`unparseable JSON in ${path}: ${err.message}`);
  }
}

const gradingDir = join(ROOT, "grading");
const html = renderLogs({
  exchanges: readExchanges(),
  gradingIndex: readJson(join(gradingDir, "index.json")),
  trapsReport: readJson(join(gradingDir, "traps-report.json")),
  judgeQuality: readJson(join(gradingDir, "judge-quality.json")),
  preRegistration: readFileSync(join(ROOT, "docs", "pre-registration.md"), "utf8"),
});

mkdirSync(join(ROOT, "logs"), { recursive: true });
const out = join(ROOT, "logs", "index.html");
writeFileSync(out, html);
console.log(`wrote ${out}`);

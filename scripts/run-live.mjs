// Run with: npx tsx scripts/run-live.mjs --seed 42 [--out .] [--concurrency 2] [--limit 1]
// Judges: Claude via the local `claude` CLI, GPT via the local `codex` CLI, Gemini via the API.
// The claude/codex CLIs must be logged in on this machine; only GEMINI_API_KEY is read from .env.
// CHECKPOINTED + RESUMABLE: re-invoke after a crash/session-limit and it skips every archived cell.
// The controller runs the ACTUAL execution; this wrapper only wires the pieces.
import { readFileSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { loadEnv } from "../src/run/env.ts";
import { loadRubricByElement } from "../src/run/rubric.ts";
import { loadLiveCells } from "../src/run/liveCells.ts";
import { runLive } from "../src/run/live.ts";
import { createClaudeCliClient } from "../src/judges/claudeCli.ts";
import { createCodexCliClient } from "../src/judges/codexCli.ts";
import { createGeminiClient } from "../src/judges/gemini.ts";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");

function parseArgs(argv) {
  const args = { out: ROOT, seed: undefined, concurrency: 2, limit: undefined };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--seed") args.seed = Number(argv[++i]);
    else if (a === "--out") args.out = argv[++i];
    else if (a === "--concurrency") args.concurrency = Number(argv[++i]);
    else if (a === "--limit") args.limit = Number(argv[++i]);
    else {
      console.error(`error: unknown flag "${a}"`);
      process.exit(1);
    }
  }
  return args;
}

function loadTraps() {
  const dir = join(ROOT, "data", "traps");
  return readdirSync(dir)
    .filter((f) => f.endsWith(".json"))
    .sort()
    .map((f) => JSON.parse(readFileSync(join(dir, f), "utf8")));
}

const args = parseArgs(process.argv.slice(2));
if (args.seed === undefined || Number.isNaN(args.seed)) {
  console.error("error: --seed <integer> is required (no Date.now() seeding).");
  process.exit(1);
}
if (args.limit !== undefined && (Number.isNaN(args.limit) || args.limit < 0)) {
  console.error("error: --limit must be a non-negative integer.");
  process.exit(1);
}
if (!Number.isInteger(args.concurrency) || args.concurrency < 1) {
  console.error("error: --concurrency must be a positive integer.");
  process.exit(1);
}

const config = loadEnv();
if (!config.geminiKey) {
  console.error("error: GEMINI_API_KEY is required (Gemini is the third judge). Set it in .env.");
  process.exit(1);
}

const liveCells = loadLiveCells({
  dossierDir: join(ROOT, "data", "dossiers"),
  keyPath: join(ROOT, "data", "dossier-key.json"),
});
const trapDossiers = loadTraps();
const rubricByElement = loadRubricByElement(join(ROOT, "rubric.md"));

const judges = [
  createClaudeCliClient({ model: config.models.anthropic }),
  createCodexCliClient({ model: "gpt-5.6-terra" }),
  createGeminiClient({ apiKey: config.geminiKey, model: config.models.gemini }),
];

const result = await runLive({
  seed: args.seed,
  outDir: args.out,
  liveCells,
  trapDossiers,
  rubricByElement,
  judges,
  concurrency: args.concurrency,
  limit: args.limit,
});

console.log(`live run ${result.complete ? "COMPLETE" : "PARTIAL"} (seed=${args.seed})`);
console.log(`  graded ${result.gradedCount}, skipped ${result.skippedCount} (checkpointed), failed ${result.failedCount}`);
console.log(`  index:         ${result.indexPath}`);
console.log(`  dossier key:   ${result.dossierKeyPath}`);
console.log(`  traps report:  ${result.trapsReportPath ?? "(not written — run not complete)"}`);
console.log(`  judge quality: ${result.judgeQualityPath ?? "(not written — run not complete)"}`);
console.log(`  records:       ${result.realRecordCount} real, ${result.trapRecordCount} trap`);

// Distinct exit codes: 0 success, 1 usage error (above), 2 a cell failed this batch (skip-and-record
// honesty invariant — resume by re-invoking the same --out; the failed cell has no checkpoint).
if (result.failedCount > 0) {
  console.error(`  FAILED cells (${result.failedCount}) — re-invoke with the same --out to retry them:`);
  for (const f of result.failures) {
    console.error(`    - ${f.subjectId}/${f.element} (cellIndex ${f.attemptAt}): ${f.error}`);
  }
  process.exit(2);
}

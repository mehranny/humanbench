// Run with: npx tsx scripts/run-bench.mjs --seed 42 --dry-run [--out .]
// Live run (out of scope until user-gated): drop --dry-run and set keys in .env.
// Imports TS libs directly (tsx resolves .ts); plain node will not run it.
import { readFileSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { loadEnv, requireJudges } from "../src/run/env.ts";
import { loadSubjects } from "../src/run/subjects.ts";
import { harvestGithub, githubChannelSummary } from "../src/run/harvest.ts";
import { runBench, makeDryRunJudge } from "../src/run/bench.ts";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");

function parseArgs(argv) {
  const args = { dryRun: false, out: ROOT, seed: undefined };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--dry-run") args.dryRun = true;
    else if (a === "--seed") args.seed = Number(argv[++i]);
    else if (a === "--out") args.out = argv[++i];
    else {
      // Guards against e.g. a "--dryrun" typo silently falling through and running the paid
      // (live) path instead of the intended hermetic dry run.
      console.error(`error: unknown flag "${a}"`);
      process.exit(1);
    }
  }
  return args;
}

/** Split rubric.md into per-element text by its "### E1 ..." headers. */
function loadRubricByElement() {
  const text = readFileSync(join(ROOT, "rubric.md"), "utf8");
  const byElement = {};
  const parts = text.split(/^###\s+(E[1-8])\b/m);
  // parts = [preamble, "E1", body1, "E2", body2, ...]
  for (let i = 1; i < parts.length; i += 2) {
    byElement[parts[i]] = parts[i + 1].trim();
  }
  return byElement;
}

function loadTraps() {
  const dir = join(ROOT, "data", "traps");
  return readdirSync(dir)
    .filter((f) => f.endsWith(".json"))
    .map((f) => JSON.parse(readFileSync(join(dir, f), "utf8")));
}

const args = parseArgs(process.argv.slice(2));
if (args.seed === undefined || Number.isNaN(args.seed)) {
  console.error("error: --seed <integer> is required (no Date.now() seeding).");
  process.exit(1);
}

// loadEnv() reads .env / process.env (dotenv.config()) — never invoked on the --dry-run path,
// which must stay hermetic (no keys, no network, no filesystem reads outside the repo fixtures).
const config = args.dryRun ? undefined : loadEnv();
const subjects = loadSubjects(join(ROOT, "subjects.yaml"));
const trapDossiers = loadTraps();
const rubricByElement = loadRubricByElement();

let judges;
let harvest;
if (args.dryRun) {
  judges = [makeDryRunJudge("claude"), makeDryRunJudge("gpt"), makeDryRunJudge("gemini")];
} else {
  judges = requireJudges(config);
  harvest = async (subject, now, token) => {
    if (!subject.channels.github) return [];
    const gh = await harvestGithub({ login: subject.channels.github, token, now });
    return [githubChannelSummary(gh)];
  };
}

const result = await runBench({
  seed: args.seed,
  dryRun: args.dryRun,
  outDir: args.out,
  subjects,
  trapDossiers,
  rubricByElement,
  judges,
  now: new Date(),
  harvest,
  githubToken: args.dryRun ? undefined : config.githubToken,
});

console.log(`bench complete (dryRun=${args.dryRun}, seed=${args.seed})`);
console.log(`  index:         ${result.indexPath}`);
console.log(`  traps report:  ${result.trapsReportPath}`);
console.log(`  judge quality: ${result.judgeQualityPath}`);
console.log(`  dossier key:   ${result.dossierKeyPath}`);
console.log(`  records:       ${result.realRecordCount} real, ${result.trapRecordCount} trap`);
if (result.skippedSubjects.length > 0) {
  console.log(`  skipped:       ${result.skippedSubjects.length} subject(s) (see stderr warnings above)`);
}

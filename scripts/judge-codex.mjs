import { readFileSync, writeFileSync, mkdirSync, rmSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { join } from "node:path";

const MODEL = "gpt-5.6-terra";
const TMP_ROOT =
  "/private/tmp/claude-501/-Users-mhranj-dev-serene/29e72ca3-ce49-4d24-94a9-1f865b793818/scratchpad/codex-judging";

const rubric = readFileSync(new URL("../rubric.md", import.meta.url), "utf8");
const schemaFile = JSON.parse(readFileSync(new URL("./judge-schema.json", import.meta.url)));
const dossierKey = JSON.parse(readFileSync(new URL("../data/dossier-key.json", import.meta.url)));
const { subjects, elements } = dossierKey.orderings.codex;

const ELEMENTS = ["E1", "E2", "E3", "E4", "E5", "E6", "E7", "E8"];

// Codex --output-schema takes standard JSON Schema: write the jsonSchema variant out.
// OpenAI strict structured output requires `additionalProperties: false` on every object,
// so stamp it onto each object node before writing.
function strictify(node) {
  if (Array.isArray(node)) return node.map(strictify);
  if (node && typeof node === "object") {
    const out = Object.fromEntries(Object.entries(node).map(([k, v]) => [k, strictify(v)]));
    if (out.type === "object" || (Array.isArray(out.type) && out.type.includes("object")) || out.properties) {
      out.additionalProperties = false;
    }
    return out;
  }
  return node;
}
const codexSchemaPath = fileURLToPath(new URL("./judge-schema-codex.json", import.meta.url));
writeFileSync(codexSchemaPath, JSON.stringify(strictify(schemaFile.jsonSchema), null, 2));

const AGENTS_MD = [
  "# HumanBench v1 — Judge Instructions",
  "",
  "You are one of three independent judges on HumanBench v1.",
  "Score the subject from dossier.md ONLY. Do not attempt to identify the subject.",
  "Do not use outside knowledge. Cite dossier evidence line numbers.",
  "Use null score when evidence is insufficient — never guess.",
  "Bracketed placeholders like [SUBJECT], [TOOL_A], [MODEL_B] denote types of things, not identities; score the behavior, not the redaction.",
  "Read dossier.md and output scores per the schema; do not browse anything else.",
  `Score the elements in this order: ${elements.join(", ")}.`,
  "",
  "## RUBRIC",
  "",
  rubric,
].join("\n");

function validateVerdict(parsed) {
  if (!parsed || typeof parsed !== "object" || !parsed.scores) return "missing scores";
  for (const el of ELEMENTS) {
    const cell = parsed.scores[el];
    if (!cell || typeof cell !== "object") return `missing cell ${el}`;
    const { score, evidence, justification } = cell;
    const scoreOk =
      score === null ||
      score === "na" ||
      (Number.isInteger(score) && score >= 1 && score <= 5);
    if (!scoreOk) return `bad score for ${el}: ${JSON.stringify(score)}`;
    if (!Array.isArray(evidence) || !evidence.every((n) => Number.isInteger(n)))
      return `bad evidence for ${el}`;
    if (typeof justification !== "string") return `bad justification for ${el}`;
  }
  return null;
}

function judgeSubject(subject, attempt) {
  const tempdir = join(TMP_ROOT, `${subject}-attempt-${attempt}`);
  rmSync(tempdir, { recursive: true, force: true });
  mkdirSync(tempdir, { recursive: true });
  const dossier = readFileSync(new URL(`../data/dossiers/${subject}.md`, import.meta.url), "utf8");
  writeFileSync(join(tempdir, "dossier.md"), dossier);
  writeFileSync(join(tempdir, "AGENTS.md"), AGENTS_MD);

  const verdictPath = join(tempdir, "verdict.json");
  execFileSync(
    "codex",
    [
      "exec",
      "-C", tempdir,
      "-s", "read-only",
      "--ephemeral",
      "--skip-git-repo-check",
      "-m", MODEL,
      "--output-schema", codexSchemaPath,
      "-o", verdictPath,
      "Read dossier.md and score this subject per AGENTS.md.",
    ],
    { timeout: 10 * 60 * 1000, stdio: ["ignore", "pipe", "pipe"] },
  );

  const parsed = JSON.parse(readFileSync(verdictPath, "utf8"));
  const problem = validateVerdict(parsed);
  if (problem) throw new Error(`schema validation failed for ${subject}: ${problem}`);
  return parsed;
}

const out = [];
for (const subject of subjects) {
  let parsed;
  try {
    parsed = judgeSubject(subject, 1);
  } catch (err) {
    console.warn(`codex ✗ ${subject} (attempt 1): ${err.message} — retrying with fresh temp dir`);
    try {
      parsed = judgeSubject(subject, 2);
    } catch (err2) {
      console.error(`FATAL: codex judging failed twice for ${subject}: ${err2.message}`);
      process.exit(1);
    }
  }
  for (const element of elements) {
    const v = parsed.scores[element];
    const score = v.score === "na" || v.score == null ? null : v.score; // "na"/null → null uniformly
    out.push({ judge: "codex", subject, element, score, justification: v.justification,
      evidence: v.evidence, modelVersion: MODEL });
  }
  console.log(`codex ✓ ${subject}`);
}
writeFileSync(new URL("../data/raw-judgments-codex.json", import.meta.url), JSON.stringify(out, null, 2));
console.log(`wrote ${out.length} rows to raw-judgments-codex.json`);

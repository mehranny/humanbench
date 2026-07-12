// D1 — Round-trip translation (CD-ITL). Cross-model roles:
//   Fable translates the subject's framework into an orthogonal domain (<=150w),
//   Gemini reconstructs the original framework from the translation ALONE (blind
//   to identity), Codex scores reconstruction fidelity 0-100 vs the original.
// Fable translations are pre-generated in raw/fable-d1.json. This script runs the
// Gemini + Codex legs and records every call's raw output + modelVersion.
import { readFileSync, writeFileSync } from "node:fs";
import { buildPlan, SUBJECTS } from "./lib/plan.mjs";
import { geminiJSON, codexJSON, redact } from "./lib/models.mjs";

const plan = buildPlan();
const fableD1 = JSON.parse(readFileSync(new URL("./raw/fable-d1.json", import.meta.url))).translations;

const RECON_SYSTEM = [
  "You will read a PASSAGE that is an extended analogy. Someone took an abstract framework",
  "about their real field of work — a set of related principles, methods, and stances — and",
  "re-expressed its STRUCTURE entirely inside an unrelated concrete domain (e.g. water systems,",
  "guild economics, coral reefs, orchestral rehearsal).",
  "Your job: recover the ORIGINAL abstract framework the analogy encodes. Extract the underlying",
  "principles in plain, domain-neutral terms — the reasoning architecture, the core moves, the",
  "tensions, the ordering. Do NOT restate the surface domain. Do NOT guess who the person is.",
].join(" ");

const reconSchema = {
  type: "OBJECT",
  properties: {
    principles: { type: "ARRAY", items: { type: "STRING" } },
    reconstruction: { type: "STRING" },
    surfaceDomainGuess: { type: "STRING" },
  },
  required: ["principles", "reconstruction", "surfaceDomainGuess"],
};

const scoreSchema = {
  type: "object",
  properties: {
    fidelity: { type: "integer", minimum: 0, maximum: 100 },
    matched: { type: "array", items: { type: "string" } },
    missed: { type: "array", items: { type: "string" } },
    justification: { type: "string" },
  },
  required: ["fidelity", "matched", "missed", "justification"],
};

const calls = [];
const results = {};

for (const subject of SUBJECTS) {
  const s = plan.subjects[subject];
  const translation = fableD1[subject];
  if (!translation) {
    results[subject] = { error: "missing fable translation" };
    continue;
  }

  // --- Gemini reconstruction (blind: translation only) ---
  const g = await geminiJSON({
    system: RECON_SYSTEM,
    prompt: `PASSAGE:\n${translation}\n\nReconstruct the original abstract framework.`,
    schema: reconSchema,
    temperature: 0.3,
  });
  calls.push({ protocol: "D1", subject, role: "reconstruct", model: "gemini",
    modelVersion: g.modelVersion, ts: new Date().toISOString(), input: { translation },
    output: g.parsed });

  // --- Codex scoring (blind to name: original framework redacted) ---
  const originalRedacted = redact(s.framework, subject);
  const reconText = g.parsed.principles.map((p, i) => `${i + 1}. ${p}`).join("\n") +
    `\n\nProse: ${g.parsed.reconstruction}`;
  const scorePrompt = [
    "You are scoring how faithfully a RECONSTRUCTION recovers the STRUCTURE of an ORIGINAL framework.",
    "The reconstruction was produced blind, from an analogy, by a different system. Neither names the person.",
    "Score fidelity 0-100: 100 = every core principle and their relationships recovered; 0 = unrelated.",
    "Judge structural/semantic match of principles, not surface wording. List matched and missed principles.",
    "",
    "ORIGINAL FRAMEWORK (principles):",
    originalRedacted,
    "",
    "RECONSTRUCTION (from the analogy, blind):",
    reconText,
    "",
    "Return JSON: fidelity, matched[], missed[], justification.",
  ].join("\n");
  const c = codexJSON({ prompt: scorePrompt, schema: scoreSchema, tag: `d1-score-${subject}` });
  calls.push({ protocol: "D1", subject, role: "score", model: "codex",
    modelVersion: c.modelVersion, ts: new Date().toISOString(),
    input: { originalRedacted, reconstruction: reconText }, output: c.parsed });

  results[subject] = {
    domain: s.domain,
    translation,
    reconstruction: { principles: g.parsed.principles, prose: g.parsed.reconstruction,
      surfaceDomainGuess: g.parsed.surfaceDomainGuess, modelVersion: g.modelVersion },
    fidelity: c.parsed.fidelity,
    scoreJustification: c.parsed.justification,
    matched: c.parsed.matched,
    missed: c.parsed.missed,
    scoreModelVersion: c.modelVersion,
  };
  console.log(`D1 ✓ ${subject}: fidelity=${c.parsed.fidelity} (domain=${s.domain}, guess="${g.parsed.surfaceDomainGuess}")`);
}

writeFileSync(new URL("./raw/d1-calls.json", import.meta.url), JSON.stringify(calls, null, 2));
writeFileSync(new URL("./raw/d1-results.json", import.meta.url), JSON.stringify(results, null, 2));
const fids = Object.values(results).filter((r) => typeof r.fidelity === "number").map((r) => r.fidelity);
console.log(`\nD1 done. n=${fids.length} mean fidelity=${(fids.reduce((a, b) => a + b, 0) / fids.length).toFixed(1)}`);

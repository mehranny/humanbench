// D4 phase 1 — GENERATE + MEMORIZATION GUARD + build blinded duels.
// For each passage: obtain the generator's paragraph N+1 (fable from the
// pre-dispatched raw/fable-d4-gen.json artifact; gemini via raw API; codex via
// exec), all written BLIND to the author's actual N+1. Then run the memorization
// guard (8-gram overlap vs the author's actual; >40% = RECALL contamination).
// Finally build the order-shuffled duel [candidate A, candidate B] with a recorded
// seed and write it out (blinded — no authorSlot in the copy the Fable judge sees).
// Foreground + per-passage checkpoint to raw/d4-gen-state.json; resumable.
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { buildD4Plan, shuffleDuel, memorizationGuard } from "./lib/d4plan.mjs";
import { geminiJSON, codexJSON } from "./lib/models.mjs";

const STATE_PATH = new URL("./raw/d4-gen-state.json", import.meta.url);
const plan = buildD4Plan();
const fableGen = JSON.parse(readFileSync(new URL("./raw/fable-d4-gen.json", import.meta.url), "utf8")).continuations;

const GEN_SYSTEM = [
  "You are the GENERATOR in a continuation-duel instrument. You are given the CONTEXT paragraph",
  "(paragraph N) of a named author's real published essay. Write YOUR OWN best paragraph N+1 — the",
  "single paragraph you think should come next — continuing the author's argument and register.",
  "You are writing BLIND: you cannot see the author's actual next paragraph. Aim for a genuinely",
  "excellent continuation: advance the idea, be specific, earn a bit of surprise. Write ORIGINAL",
  "prose in your own words; do NOT try to recall or reproduce the author's actual text. One",
  "paragraph, roughly the length of the context paragraph.",
].join(" ");

const geminiSchema = {
  type: "OBJECT",
  properties: { continuation: { type: "STRING" } },
  required: ["continuation"],
};
const codexSchema = {
  type: "object",
  properties: { continuation: { type: "string" } },
  required: ["continuation"],
};

function genPrompt(p) {
  return [
    `AUTHOR: ${p.subject}. ESSAY: "${p.title}".`,
    "",
    `CONTEXT (paragraph N):\n${p.context}`,
    "",
    "Write your best paragraph N+1 (the next paragraph). Return JSON {continuation}.",
  ].join("\n");
}

const state = existsSync(STATE_PATH)
  ? JSON.parse(readFileSync(STATE_PATH, "utf8"))
  : { calls: [], generations: {}, duels: {} };
const { calls, generations, duels } = state;

for (const p of plan.passages) {
  if (generations[p.passageId]) {
    console.log(`D4-gen ↷ ${p.passageId} (${p.generator}, checkpointed)`);
    continue;
  }
  let continuation, modelVersion;
  if (p.generator === "fable") {
    continuation = fableGen[p.passageId];
    modelVersion = "fable";
    if (!continuation) throw new Error(`missing fable continuation for ${p.passageId}`);
  } else if (p.generator === "gemini") {
    const g = await geminiJSON({ system: GEN_SYSTEM, prompt: genPrompt(p), schema: geminiSchema, temperature: 0.7 });
    continuation = g.parsed.continuation;
    modelVersion = g.modelVersion;
    calls.push({ protocol: "D4", passageId: p.passageId, subject: p.subject, role: "generate",
      model: "gemini", modelVersion, ts: new Date().toISOString(), input: { context: p.context }, output: g.parsed });
  } else {
    const c = codexJSON({ prompt: `${GEN_SYSTEM}\n\n${genPrompt(p)}`, schema: codexSchema, tag: `d4-gen-${p.passageId}` });
    continuation = c.parsed.continuation;
    modelVersion = c.modelVersion;
    calls.push({ protocol: "D4", passageId: p.passageId, subject: p.subject, role: "generate",
      model: "codex", modelVersion, ts: new Date().toISOString(), input: { context: p.context }, output: c.parsed });
  }

  const guard = memorizationGuard(continuation, p.actual);
  const { candidates, authorSlot } = shuffleDuel(p.actual, continuation, p.duelSeed);

  generations[p.passageId] = {
    subject: p.subject, generator: p.generator, modelVersion,
    continuation, guard,
  };
  // Blinded duel (candidates only, no authorSlot) + the private mapping. The Fable
  // judge is shown ONLY {passageId, context, candidateA, candidateB}; authorSlot is
  // stripped before dispatch so judging stays blind.
  duels[p.passageId] = {
    subject: p.subject, context: p.context, duelSeed: p.duelSeed,
    candidateA: candidates[0], candidateB: candidates[1],
    authorSlot, // 0 => A is the author's real paragraph; 1 => B is
    generator: p.generator, judges: p.judges,
    recall: guard.recall,
  };
  writeFileSync(STATE_PATH, JSON.stringify(state, null, 2));
  console.log(`D4-gen ✓ ${p.passageId} gen=${p.generator} overlap=${guard.overlap}${guard.recall ? " RECALL⚠" : ""}`);
}

writeFileSync(new URL("./raw/d4-generations.json", import.meta.url), JSON.stringify(generations, null, 2));
writeFileSync(new URL("./raw/d4-duels.json", import.meta.url), JSON.stringify(duels, null, 2));
writeFileSync(new URL("./raw/d4-gen-calls.json", import.meta.url), JSON.stringify(calls, null, 2));
const recallN = Object.values(generations).filter((g) => g.guard.recall).length;
console.log(`\nD4-gen done. ${Object.keys(generations).length} generations, ${recallN} RECALL contamination event(s).`);

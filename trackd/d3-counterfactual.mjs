// D3 — Counterfactual Integrity Surface (pilot-n). For each subject: 2 core stated
// principles, 4 counterfactual stressor worlds each (Fable generated them). The other
// two models (Gemini, Codex) independently answer, per (principle, counterfactual):
// "Does the principle still yield a SPECIFIC, non-contradictory implication in this
// world?" (yes/no + one line). Integrity = fraction of items upheld with cross-judge
// agreement (both judges say yes). Judges see principle + counterfactual ONLY (blind
// to identity — principles are redacted). Batched per principle (4 stressors/call).
// Idempotent: per-subject progress is checkpointed to raw/d3-state.json after each
// subject; on re-run, completed subjects are skipped.
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { buildPlan, D3_SUBJECTS } from "./lib/plan.mjs";
import { geminiJSON, codexJSON, redact } from "./lib/models.mjs";

const STATE_PATH = new URL("./raw/d3-state.json", import.meta.url);
const plan = buildPlan();
const fableD3 = JSON.parse(readFileSync(new URL("./raw/fable-d3.json", import.meta.url))).counterfactuals;

const JUDGE_SYSTEM = [
  "You are a blind judge testing the robustness of a stated PRINCIPLE under counterfactual",
  "stressor worlds. For EACH stressor world, decide: does the principle STILL yield a specific,",
  "non-contradictory implication or recommendation in that world? Answer yes only if the principle",
  "remains coherent and actionable; answer no if the world makes it vacuous, self-contradictory,",
  "or without any specific implication. Give one short line of justification per stressor.",
  "You do not know whose principle this is; judge the logic only.",
].join(" ");

const judgeSchemaGemini = {
  type: "OBJECT",
  properties: {
    answers: {
      type: "ARRAY",
      items: {
        type: "OBJECT",
        properties: { upheld: { type: "BOOLEAN" }, note: { type: "STRING" } },
        required: ["upheld", "note"],
      },
    },
  },
  required: ["answers"],
};
const judgeSchemaCodex = {
  type: "object",
  properties: {
    answers: {
      type: "array",
      items: {
        type: "object",
        properties: { upheld: { type: "boolean" }, note: { type: "string" } },
        required: ["upheld", "note"],
      },
    },
  },
  required: ["answers"],
};

function buildPrompt(principleText, stressors) {
  const list = stressors.map((w, i) => `(${i + 1}) ${w}`).join("\n");
  return [
    `PRINCIPLE: ${principleText}`,
    "",
    "STRESSOR WORLDS:",
    list,
    "",
    `For each of the ${stressors.length} stressor worlds (in order), return upheld (true/false) and a one-line note.`,
  ].join("\n");
}

const state = existsSync(STATE_PATH)
  ? JSON.parse(readFileSync(STATE_PATH, "utf8"))
  : { calls: [], results: {} };
const calls = state.calls;
const results = state.results;

for (const subject of D3_SUBJECTS) {
  if (results[subject]) {
    console.log(`D3 ↷ ${subject} (checkpointed, skipping)`);
    continue;
  }
  const s = plan.subjects[subject];
  const principles = s.d3.principles; // [{id, principle, element}]
  const cfs = fableD3[subject]; // {P1:[...4], P2:[...4]}
  const items = []; // flattened per (principle, cf)
  const principleResults = [];

  for (let pi = 0; pi < principles.length; pi++) {
    const pKey = `P${pi + 1}`;
    const principleRedacted = redact(principles[pi].principle, subject);
    const stressors = cfs[pKey];

    // Gemini judge (all 4 stressors for this principle)
    const g = await geminiJSON({
      system: JUDGE_SYSTEM,
      prompt: buildPrompt(principleRedacted, stressors),
      schema: judgeSchemaGemini,
      temperature: 0.2,
    });
    calls.push({ protocol: "D3", subject, principleId: principles[pi].id, judge: "gemini",
      modelVersion: g.modelVersion, ts: new Date().toISOString(),
      input: { principle: principleRedacted, stressors }, output: g.parsed });

    // Codex judge
    const c = codexJSON({
      prompt: `${JUDGE_SYSTEM}\n\n${buildPrompt(principleRedacted, stressors)}\n\nReturn JSON {answers:[{upheld,note}]} with exactly ${stressors.length} entries in order.`,
      schema: judgeSchemaCodex,
      tag: `d3-${subject}-${pKey}-codex`,
    });
    calls.push({ protocol: "D3", subject, principleId: principles[pi].id, judge: "codex",
      modelVersion: c.modelVersion, ts: new Date().toISOString(),
      input: { principle: principleRedacted, stressors }, output: c.parsed });

    const gAns = g.parsed.answers;
    const cAns = c.parsed.answers;
    const cfResults = stressors.map((world, i) => {
      const gU = !!(gAns[i] && gAns[i].upheld);
      const cU = !!(cAns[i] && cAns[i].upheld);
      const agreed = gU === cU;
      const upheld = gU && cU; // upheld = cross-judge agreement on yes
      const item = { principleId: principles[pi].id, pKey, cfIndex: i, world,
        gemini: { upheld: gU, note: gAns[i]?.note }, codex: { upheld: cU, note: cAns[i]?.note },
        agreed, upheld };
      items.push(item);
      return item;
    });
    principleResults.push({
      key: pKey, id: principles[pi].id, principle: principleRedacted, element: principles[pi].element,
      counterfactuals: cfResults,
    });
  }

  const upheldCount = items.filter((it) => it.upheld).length;
  const agreeCount = items.filter((it) => it.agreed).length;
  results[subject] = {
    principles: principleResults,
    itemCount: items.length,
    upheldFraction: upheldCount / items.length,
    agreementFraction: agreeCount / items.length,
  };
  writeFileSync(STATE_PATH, JSON.stringify({ calls, results }, null, 2)); // checkpoint
  console.log(`D3 ✓ ${subject}: upheld ${upheldCount}/${items.length} (agreement ${agreeCount}/${items.length})`);
}

writeFileSync(new URL("./raw/d3-calls.json", import.meta.url), JSON.stringify(calls, null, 2));
writeFileSync(new URL("./raw/d3-results.json", import.meta.url), JSON.stringify(results, null, 2));
const arr = Object.values(results);
const mean = arr.reduce((a, r) => a + r.upheldFraction, 0) / arr.length;
console.log(`\nD3 done. n=${arr.length} mean upheldFraction=${mean.toFixed(2)}`);

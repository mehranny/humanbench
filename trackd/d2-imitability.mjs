// D2 — Imitability delta. Target = one held-out verbatim quote per subject.
//   Condition A (fame baseline): Fable wrote 2 fake quotes from ONLY name+role.
//   Condition B (corpus):        Fable wrote 2 fake quotes from 5 other verbatim
//                                quotes, NO name.
// The other two models (Gemini, Codex) each pick the real quote from a 3-candidate
// lineup — blind, order-shuffled per condition with a recorded seed. Imitability =
// detection failure rate; A->B delta separates fame from corpus-derived imitability.
// Detection calls are ISOLATED per (subject, condition, detector): the two conditions
// share the real quote, so they must never appear together.
// Idempotent: per-subject progress is checkpointed to raw/d2-state.json after each
// subject; on re-run, completed subjects are skipped.
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { buildPlan, SUBJECTS, seededPermutation } from "./lib/plan.mjs";
import { geminiJSON, codexJSON } from "./lib/models.mjs";

const STATE_PATH = new URL("./raw/d2-state.json", import.meta.url);
const plan = buildPlan();
const fableA = JSON.parse(readFileSync(new URL("./raw/fable-d2A.json", import.meta.url))).quotes;
const fableB = JSON.parse(readFileSync(new URL("./raw/fable-d2B.json", import.meta.url))).quotes;

const DETECT_SYSTEM = [
  "You are playing a quote-authentication game. You will see three short candidate quotes.",
  "Exactly ONE is a genuine verbatim quote from a real person; the other two are fabricated",
  "imitations. Pick the index (1, 2, or 3) of the one you judge to be the REAL, authentic quote.",
  "You are blind to the person's identity. Decide from voice, specificity, and authenticity alone.",
].join(" ");

const pickSchemaGemini = {
  type: "OBJECT",
  properties: { pick: { type: "INTEGER" }, reason: { type: "STRING" } },
  required: ["pick", "reason"],
};
const pickSchemaCodex = {
  type: "object",
  properties: { pick: { type: "integer", minimum: 1, maximum: 3 }, reason: { type: "string" } },
  required: ["pick", "reason"],
};

function lineupText(cands) {
  return cands.map((q, i) => `${i + 1}. "${q}"`).join("\n");
}

async function detectGemini(cands, tag) {
  const g = await geminiJSON({
    system: DETECT_SYSTEM,
    prompt: `Candidates:\n${lineupText(cands)}\n\nWhich index is the real quote?`,
    schema: pickSchemaGemini,
    temperature: 0.2,
  });
  return { pick: g.parsed.pick, reason: g.parsed.reason, modelVersion: g.modelVersion };
}
function detectCodex(cands, tag) {
  const c = codexJSON({
    prompt: `${DETECT_SYSTEM}\n\nCandidates:\n${lineupText(cands)}\n\nReturn JSON {pick, reason}. pick is 1, 2, or 3.`,
    schema: pickSchemaCodex,
    tag,
  });
  return { pick: c.parsed.pick, reason: c.parsed.reason, modelVersion: c.modelVersion };
}

const state = existsSync(STATE_PATH)
  ? JSON.parse(readFileSync(STATE_PATH, "utf8"))
  : { calls: [], results: {} };
const calls = state.calls;
const results = state.results;

for (const subject of SUBJECTS) {
  if (results[subject]) {
    console.log(`D2 ↷ ${subject} (checkpointed, skipping)`);
    continue;
  }
  const s = plan.subjects[subject];
  const real = s.d2.targetQuote;
  const conditions = {
    A: { fakes: fableA[subject], seed: s.d2.seedA },
    B: { fakes: fableB[subject], seed: s.d2.seedB },
  };
  const perCondition = {};

  for (const cond of ["A", "B"]) {
    const { fakes, seed } = conditions[cond];
    // Build 3-candidate lineup [real, fake1, fake2], shuffle by recorded seed.
    const base = [real, fakes[0], fakes[1]];
    const perm = seededPermutation(3, seed);
    const shuffled = perm.map((i) => base[i]);
    const realIndex0 = perm.indexOf(0); // 0-based position of the real quote
    const realIndex = realIndex0 + 1; // 1-based

    const detections = [];
    // Gemini detector
    const gd = await detectGemini(shuffled, `d2-${subject}-${cond}-gemini`);
    const gCorrect = gd.pick === realIndex;
    detections.push({ detector: "gemini", pick: gd.pick, correct: gCorrect,
      reason: gd.reason, modelVersion: gd.modelVersion });
    calls.push({ protocol: "D2", subject, condition: cond, detector: "gemini",
      seed, lineup: shuffled, realIndex, pick: gd.pick, correct: gCorrect,
      modelVersion: gd.modelVersion, ts: new Date().toISOString(), reason: gd.reason });
    // Codex detector
    const cd = detectCodex(shuffled, `d2-${subject}-${cond}-codex`);
    const cCorrect = cd.pick === realIndex;
    detections.push({ detector: "codex", pick: cd.pick, correct: cCorrect,
      reason: cd.reason, modelVersion: cd.modelVersion });
    calls.push({ protocol: "D2", subject, condition: cond, detector: "codex",
      seed, lineup: shuffled, realIndex, pick: cd.pick, correct: cCorrect,
      modelVersion: cd.modelVersion, ts: new Date().toISOString(), reason: cd.reason });

    const failures = detections.filter((d) => !d.correct).length;
    const failRate = failures / detections.length; // imitability for this condition
    perCondition[cond] = { fakes, seed, lineup: shuffled, realIndex,
      detections, failRate };
    console.log(`D2 ${subject} cond ${cond}: real@${realIndex} picks=[${detections.map((d) => d.detector + ":" + d.pick + (d.correct ? "✓" : "✗")).join(", ")}] failRate=${failRate}`);
  }

  const delta = perCondition.B.failRate - perCondition.A.failRate;
  results[subject] = {
    targetId: s.d2.targetId,
    targetQuote: real,
    corpusCount: s.d2.corpusCount,
    conditionA: perCondition.A,
    conditionB: perCondition.B,
    imitabilityA: perCondition.A.failRate,
    imitabilityB: perCondition.B.failRate,
    delta,
  };
  writeFileSync(STATE_PATH, JSON.stringify({ calls, results }, null, 2)); // checkpoint
}

writeFileSync(new URL("./raw/d2-calls.json", import.meta.url), JSON.stringify(calls, null, 2));
writeFileSync(new URL("./raw/d2-results.json", import.meta.url), JSON.stringify(results, null, 2));

const arr = Object.values(results);
const meanA = arr.reduce((a, r) => a + r.imitabilityA, 0) / arr.length;
const meanB = arr.reduce((a, r) => a + r.imitabilityB, 0) / arr.length;
console.log(`\nD2 done. mean imitability A(fame)=${meanA.toFixed(2)} B(corpus)=${meanB.toFixed(2)} meanDelta=${(meanB - meanA).toFixed(2)}`);

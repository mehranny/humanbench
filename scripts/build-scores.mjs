// Task 8: aggregate scores.json — the page's single data input.
// Run with: npx tsx humanbench/scripts/build-scores.mjs (imports TS libs).
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { elementScores } from "../lib/scoring.ts";
import { channelScores, composite, WEIGHTS, CHANNELS } from "../lib/telemetry.ts";
import { pairwiseAgreement, disagreements } from "../lib/agreement.ts";

const DATA = join(dirname(fileURLToPath(import.meta.url)), "..", "data");
const read = (f) => JSON.parse(readFileSync(join(DATA, f), "utf8"));

const claims = read("claims.json");
const telemetry = read("telemetry.json");
const judgments = read("judgments.json");
const key = read("dossier-key.json");

const JUDGES = ["fable", "codex", "gemini"];
const ELEMENTS = ["E1", "E2", "E3", "E4", "E5", "E6", "E7", "E8"];
// Coverage rule per spec (docs/superpowers/specs/2026-07-10-humanbench-design.md §3 Track C):
// composite computed only for subjects with signal in >=3 channels. Matches lib default.
const MIN_CHANNELS = 3;
// Hero eligibility: telemetry coverage >= 3, and never Radford (control-case exclusion).
const HERO_MIN_COVERAGE = 3;
const HERO_EXCLUDED = new Set(["Radford"]);

const r1 = (v) => Math.round(v * 10) / 10;
const mean = (xs) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);
const median = (xs) => {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};

// --- de-blinding map: subject-NN -> person name ---
const subjectName = (s) => key[s];
const nameSubject = Object.fromEntries(
  Object.entries(key)
    .filter(([k]) => k.startsWith("subject-"))
    .map(([k, v]) => [v, k]),
);

// --- Track A: evidence-mass element scores (0-100, null = no verified claims) ---
const trackA = elementScores(claims);

// --- Track B: per person, judge -> element -> (score-1)*25 | null ---
const convert = (s) => (s == null ? null : (s - 1) * 25);
function trackBFor(subject) {
  const out = {};
  for (const judge of JUDGES) {
    out[judge] = {};
    for (const el of ELEMENTS) {
      const row = judgments.find((j) => j.judge === judge && j.subject === subject && j.element === el);
      out[judge][el] = convert(row?.score ?? null);
    }
  }
  return out;
}
// Per-element median of the judges' converted scores (nulls excluded; all-null -> null).
function trackBMedians(tb) {
  const out = {};
  for (const el of ELEMENTS) {
    const vals = JUDGES.map((j) => tb[j][el]).filter((v) => v != null);
    out[el] = vals.length ? median(vals) : null;
  }
  return out;
}

// --- Track C: telemetry channel scores + composite ---
const rawByPerson = Object.fromEntries(
  telemetry.map((t) => [
    t.person,
    Object.fromEntries(CHANNELS.map((ch) => [ch, t.channels[ch]?.raw ?? null])),
  ]),
);
const chScores = channelScores(rawByPerson);
const comp = composite(chScores, MIN_CHANNELS);

// Weighted composite with arbitrary weights over an arbitrary channel subset.
// Eligibility (who gets a composite) is fixed to the baseline coverage>=MIN_CHANNELS
// set so variants perturb weights, not the roster.
function compositeWith(person, weights, channels) {
  if (comp[person].score == null) return null;
  const chs = chScores[person];
  const active = channels.filter((c) => chs[c] != null);
  if (!active.length) return null;
  const wSum = active.reduce((a, c) => a + weights[c], 0);
  return active.reduce((a, c) => a + (chs[c] * weights[c]) / wSum, 0);
}

// --- heroScore: mean over available tracks ---
function heroScore(person, { trackAScores = trackA, weights = WEIGHTS, channels = CHANNELS } = {}) {
  if (HERO_EXCLUDED.has(person)) return null;
  if (comp[person].coverage < HERO_MIN_COVERAGE) return null;
  const tracks = [];
  const aVals = Object.values(trackAScores[person] ?? {}).filter((v) => v != null);
  if (aVals.length) tracks.push(mean(aVals));
  const c = compositeWith(person, weights, channels);
  if (c != null) tracks.push(c);
  const bVals = Object.values(trackBMedians(trackBFor(nameSubject[person]))).filter((v) => v != null);
  if (bVals.length) tracks.push(mean(bVals));
  return tracks.length ? mean(tracks) : null;
}

const people = telemetry.map((t) => t.person);

// --- sensitivity variants: recompute the hero ranking ---
const renorm = (w) => {
  const sum = Object.values(w).reduce((a, b) => a + b, 0);
  return Object.fromEntries(Object.entries(w).map(([k, v]) => [k, v / sum]));
};
// "±20%": literal ±20% on every weight is a no-op after renormalization, so we
// perturb the weight *mix*: code&papers ×1.2 vs others ×0.8 (and the reverse). See LOG.md.
const scale = (up) =>
  renorm(
    Object.fromEntries(
      CHANNELS.map((c) => [c, WEIGHTS[c] * (["code", "papers"].includes(c) ? (up ? 1.2 : 0.8) : up ? 0.8 : 1.2)]),
    ),
  );
const noX = renorm(Object.fromEntries(CHANNELS.filter((c) => c !== "x").map((c) => [c, WEIGHTS[c]])));
const claimsNoStated = claims.filter((c) => c.claimType !== "STATED"); // STATED multiplier = 0
const trackANoStated = elementScores(claimsNoStated);

const VARIANTS = [
  { label: "baseline", opts: {} },
  { label: "weights+20%", opts: { weights: scale(true) } },
  { label: "weights-20%", opts: { weights: scale(false) } },
  { label: "x-removed", opts: { weights: noX, channels: CHANNELS.filter((c) => c !== "x") } },
  { label: "self-statements-removed", opts: { trackAScores: trackANoStated } },
];

const sensitivity = VARIANTS.map(({ label, opts }) => ({
  label,
  ranking: people
    .map((p) => [p, heroScore(p, opts)])
    .filter(([, s]) => s != null)
    .sort((a, b) => b[1] - a[1])
    .map(([p]) => p),
}));

// --- assemble people rows ---
const peopleRows = people.map((person) => {
  const tb = trackBFor(nameSubject[person]);
  const tA = Object.fromEntries(ELEMENTS.map((el) => [el, trackA[person]?.[el] ?? null]));
  const h = heroScore(person);
  return {
    name: person,
    trackA: tA,
    trackB: tb,
    trackBMedian: trackBMedians(tb),
    telemetry: {
      channels: Object.fromEntries(CHANNELS.map((c) => [c, chScores[person][c]])),
      composite: comp[person].score,
      coverage: comp[person].coverage,
    },
    heroScore: h == null ? null : r1(h),
  };
});

// --- agreement + disagreements (de-blinded subjects) ---
const agreement = pairwiseAgreement(judgments).map((row) => ({
  ...row,
  exact: Math.round(row.exact * 1000) / 1000,
  within1: Math.round(row.within1 * 1000) / 1000,
}));
const disagreementsTop = disagreements(judgments)
  .slice(0, 10)
  .map((d) => ({ ...d, subject: subjectName(d.subject) ?? d.subject }));

const scores = {
  builtAt: new Date().toISOString(),
  people: peopleRows,
  baseline: { trackB: trackBFor(nameSubject["__synthetic_baseline__"]) },
  agreement,
  disagreementsTop,
  sensitivity,
};

writeFileSync(join(DATA, "scores.json"), JSON.stringify(scores, null, 2) + "\n");

// console report
console.log("scores.json written.");
console.log("\nHero ranking (baseline):");
for (const p of [...peopleRows].filter((p) => p.heroScore != null).sort((a, b) => b.heroScore - a.heroScore))
  console.log(`  ${p.heroScore.toFixed(1).padStart(5)}  ${p.name}`);
console.log("\nSensitivity rankings:");
for (const v of sensitivity) console.log(`  ${v.label}: ${v.ranking.join(" > ")}`);

// Track D pilot — canonical plan.
// Deterministic: builds per-subject inputs, role assignments, domains, D2 lineups
// (with recorded shuffle seeds), and D3 principles. Both the Fable subagent
// prompts and the orchestration scripts consume this so every model sees the
// same inputs. Re-runnable: pure function of claims.json.
import { readFileSync } from "node:fs";

export const SUBJECTS = [
  "Karpathy", "Cherny", "Willison", "swyx", "Olah", "Wei",
  "Goodside", "Hotz", "Carmack", "Sutskever", "Askell", "Radford",
];

// D3 pilot subset: top composite + coverage spread (documented in README).
export const D3_SUBJECTS = ["Karpathy", "Cherny", "Willison", "Hotz", "Sutskever", "Askell"];

// D1 orthogonal domains, rotated per subject index (spec §Pilot protocols).
export const DOMAINS = [
  "municipal water systems",
  "medieval guild economics",
  "coral reef ecology",
  "orchestral rehearsal practice",
];

// Public role/description for each subject (name + role given to D2 condition A).
export const ROLES = {
  Karpathy: "AI researcher and educator (deep learning, neural nets, LLMs)",
  Cherny: "software engineer building AI coding agents / developer tools",
  Willison: "software engineer, open-source builder, and writer on LLMs and data tools",
  swyx: "developer-experience writer and AI-engineering community builder",
  Olah: "machine-learning researcher focused on interpretability and clear explanation",
  Wei: "machine-learning researcher (LLM reasoning, emergent abilities)",
  Goodside: "prompt engineer / LLM prompting practitioner",
  Hotz: "hacker and systems programmer building ML compilers and frameworks",
  Carmack: "systems/graphics programmer and engineer",
  Sutskever: "deep-learning researcher and AI-lab founder",
  Askell: "AI-alignment researcher and philosopher",
  Radford: "deep-learning researcher (generative models, unsupervised learning)",
};

// Deterministic string hash → 32-bit unsigned int (recorded as the shuffle seed).
export function seedFor(str) {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

// Mulberry32 PRNG for reproducible shuffles from a recorded seed.
function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Fisher–Yates using a seeded PRNG. Returns a permutation of indices [0..n).
export function seededPermutation(n, seed) {
  const rng = mulberry32(seed);
  const idx = Array.from({ length: n }, (_, i) => i);
  for (let i = n - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [idx[i], idx[j]] = [idx[j], idx[i]];
  }
  return idx;
}

export function loadClaims() {
  const claimsPath = new URL("../../data/claims.json", import.meta.url);
  const all = JSON.parse(readFileSync(claimsPath, "utf8"));
  const byPerson = {};
  for (const c of all) (byPerson[c.person] ??= []).push(c);
  return byPerson;
}

export function buildPlan() {
  const byPerson = loadClaims();
  const subjects = {};

  for (let i = 0; i < SUBJECTS.length; i++) {
    const name = SUBJECTS[i];
    const claims = byPerson[name] ?? [];
    const stated = claims.filter((c) => c.claimType === "STATED");

    // ---- D1: core framework text (deterministic, from claims) ----
    // One line per element, verbatim claim texts. This is the "core framework".
    const byElement = {};
    for (const c of claims) (byElement[c.element] ??= []).push(c.claim);
    const frameworkLines = Object.keys(byElement)
      .sort()
      .map((el) => `- ${byElement[el][0]}`);
    const framework = frameworkLines.join("\n");
    const domain = DOMAINS[i % DOMAINS.length];

    // ---- D2: target quote + corpus quotes ----
    // Target = first claim's verbatim quote; corpus = up to 5 others.
    const quotes = claims.map((c) => ({ id: c.id, quote: c.quote }));
    const target = quotes[0];
    const corpus = quotes.slice(1, 6); // up to 5 other verbatim quotes (no name)
    const d2 = {
      targetId: target.id,
      targetQuote: target.quote,
      corpus, // [{id, quote}]
      corpusCount: corpus.length,
      role: ROLES[name],
      // Two independent shuffle seeds (condition A lineup, condition B lineup).
      seedA: seedFor(`${name}|D2|A`),
      seedB: seedFor(`${name}|D2|B`),
    };

    // ---- D3: two core stated principles (subset subjects only) ----
    let d3 = null;
    if (D3_SUBJECTS.includes(name)) {
      // Pick first two STATED claims with distinct elements.
      const seen = new Set();
      const picks = [];
      for (const c of stated) {
        if (seen.has(c.element)) continue;
        seen.add(c.element);
        picks.push({ id: c.id, principle: c.claim, element: c.element });
        if (picks.length === 2) break;
      }
      // Fallback: if fewer than 2 distinct elements, just take first two stated.
      while (picks.length < 2 && stated[picks.length]) {
        const c = stated[picks.length];
        picks.push({ id: c.id, principle: c.claim, element: c.element });
      }
      d3 = { principles: picks };
    }

    subjects[name] = {
      index: i,
      role: ROLES[name],
      framework,
      domain,
      d2,
      d3,
      inD3: D3_SUBJECTS.includes(name),
    };
  }

  return {
    generatedAt: new Date().toISOString(),
    roles: {
      d1: { translate: "fable", reconstruct: "gemini", score: "codex" },
      d2: { writer: "fable", detectors: ["gemini", "codex"] },
      d3: { generate: "fable", judges: ["gemini", "codex"] },
    },
    domains: DOMAINS,
    d3Subjects: D3_SUBJECTS,
    subjects,
  };
}

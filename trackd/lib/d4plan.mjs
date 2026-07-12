// D4 — Continuation Duel. Canonical deterministic plan.
// Instrument (collaborator-proposed): a generator model reads paragraph N of a
// subject's real published prose and writes its own best paragraph N+1, blind to
// the author's actual N+1. A memorization guard then checks the generation against
// the author's actual paragraph (>40% 8-gram overlap = RECALL, excluded from
// scoring, recorded as a contamination event). Two judges receive
// [context, continuation A, continuation B] with author/model order shuffled
// (recorded seed) and pick which is better on idea advance, specificity, surprise.
// Finally the GENERATOR sees the author's actual and self-reports
// impressed/level/underwhelmed + one line why.
//
// Roles rotate: the GENERATOR role rotates across fable / gemini / codex per
// passage (global passage index mod 3). The two JUDGES are always the other two
// models (so no model judges its own continuation), and the self-report is by the
// generator. Deterministic + re-runnable: pure function of the corpus.
import { readFileSync } from "node:fs";
import { seedFor, seededPermutation } from "./plan.mjs";

export { seedFor, seededPermutation };

// Applicable subjects, in canonical SUBJECTS order. The four omitted subjects
// (Goodside, Carmack, Sutskever, Radford) have no continuable prose corpus and are
// recorded in d4-corpus.json._notApplicable as an honest gap.
export const D4_SUBJECTS = ["Karpathy", "Cherny", "Willison", "swyx", "Olah", "Wei", "Hotz", "Askell"];

export const GENERATORS = ["fable", "gemini", "codex"];

export function loadCorpus() {
  return JSON.parse(readFileSync(new URL("../raw/d4-corpus.json", import.meta.url), "utf8"));
}

// Build the flat, ordered list of passages with role assignments + duel seeds.
// Subject-major, passage-minor. Generator rotates by global index; judges = the
// other two models; a recorded seed drives the A/B shuffle of [author, model].
export function buildD4Plan() {
  const corpus = loadCorpus();
  const passages = [];
  let gi = 0;
  for (const subject of D4_SUBJECTS) {
    const list = corpus.passages[subject] || [];
    for (const p of list) {
      const generator = GENERATORS[gi % GENERATORS.length];
      const judges = GENERATORS.filter((m) => m !== generator);
      passages.push({
        globalIndex: gi,
        subject,
        passageId: p.id,
        url: p.url,
        date: p.date,
        title: p.title,
        context: p.context,
        actual: p.actual,
        generator,
        judges,
        // Seed drives which slot (A/B) the author vs model continuation lands in.
        duelSeed: seedFor(`${p.id}|D4|duel`),
      });
      gi++;
    }
  }
  return {
    generatedAt: new Date().toISOString(),
    roles: {
      d4: {
        generatorRotation: GENERATORS,
        judges: "the two non-generator models per passage",
        selfReport: "the generator",
      },
    },
    subjects: D4_SUBJECTS,
    notApplicable: corpus._notApplicable,
    passages,
  };
}

// Given a passage's duelSeed, return { candidates:[c0,c1], authorSlot }.
// authorSlot is 0 or 1 — the index at which the author's ACTUAL continuation was
// placed. Candidate labels shown to judges are "A" (slot 0) and "B" (slot 1).
export function shuffleDuel(authorText, modelText, duelSeed) {
  // seededPermutation(2, seed) → [0,1] or [1,0]. perm[0] tells us which source
  // fills slot 0. Source 0 = author, source 1 = model.
  const perm = seededPermutation(2, duelSeed);
  const sources = [authorText, modelText]; // 0=author, 1=model
  const candidates = [sources[perm[0]], sources[perm[1]]];
  const authorSlot = perm.indexOf(0); // slot holding source 0 (author)
  return { candidates, authorSlot };
}

// ---- Memorization guard: near-verbatim / n-gram overlap detection. ----
// Tokenize to lowercase word tokens; compute the fraction of the generation's
// 8-grams that also appear in the author's actual paragraph. >0.40 => RECALL.
export const RECALL_THRESHOLD = 0.4;
export const NGRAM_N = 8;

function tokenize(text) {
  return (text || "")
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .split(/\s+/)
    .filter(Boolean);
}

function ngrams(tokens, n) {
  const out = [];
  for (let i = 0; i + n <= tokens.length; i++) out.push(tokens.slice(i, i + n).join(" "));
  return out;
}

// Returns { overlap, generationNgrams, matchedNgrams, recall }.
export function memorizationGuard(generation, actual, { n = NGRAM_N, threshold = RECALL_THRESHOLD } = {}) {
  const gTokens = tokenize(generation);
  const aTokens = tokenize(actual);
  const gGrams = ngrams(gTokens, n);
  if (gGrams.length === 0) {
    // Generation too short for n-grams: fall back to token-set Jaccard on longer
    // shingles unavailable — report 0 overlap (cannot be near-verbatim recall).
    return { overlap: 0, generationNgrams: 0, matchedNgrams: 0, recall: false, note: "generation shorter than n-gram window" };
  }
  const aSet = new Set(ngrams(aTokens, n));
  let matched = 0;
  for (const g of gGrams) if (aSet.has(g)) matched++;
  const overlap = matched / gGrams.length;
  return {
    overlap: Math.round(overlap * 1000) / 1000,
    generationNgrams: gGrams.length,
    matchedNgrams: matched,
    recall: overlap > threshold,
  };
}

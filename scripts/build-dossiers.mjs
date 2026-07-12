// Builds blinded, frozen dossiers. Blinding: names/handles/org names/product names → placeholders.
// Deterministic shuffle (mulberry32) so dossier builds are reproducible from the seed.
// Blinding is BEST-EFFORT by design: elite dossiers are partially deanonymizable.
// Tokens are redacted; evidence substance is kept (disclosed limitation, see LOG.md).
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";

const claims = JSON.parse(readFileSync(new URL("../data/claims.json", import.meta.url)));
const telemetry = JSON.parse(readFileSync(new URL("../data/telemetry.json", import.meta.url)));
const SEED = 20260710;

function mulberry32(a) {
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const shuffle = (arr, rand) => {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
};

// REDACTIONS: ordered — URLs/handles/multi-word phrases first, then products, then labs,
// then person tokens. Extended during leak audit; every identifying token gets a placeholder.
const REDACTIONS = [
  // --- profile URLs / handles / author IDs (provenance) ---
  [/api\.github\.com\/users\/[\w-]+/gi, "api.github.com/users/[HANDLE]"],
  [/github\.com\/[\w.-]+\/[\w./_-]+/gi, "[REPO_URL]"],
  [/x\.com\/[\w]+/gi, "x.com/[HANDLE]"],
  [/@[A-Za-z0-9_]+/g, "@[HANDLE]"],
  [/author A5\d+/g, "author [AUTHOR_ID]"],
  [/karpathy\.(github\.io|medium\.com)/gi, "[SITE]"],
  [/borischerny\.com/gi, "[SITE]"],
  [/datasette\.simonwillison\.net\/\w+/gi, "[SITE]"],
  [/simonwillison\.net/gi, "[SITE]"],
  [/swyx\.io\/\w*/gi, "[SITE]"],
  [/colah\.github\.io\/[\w.]*/gi, "[SITE]"],
  [/jasonwei\.net\/\w*/gi, "[SITE]"],
  [/geohot\.github\.io\/\w*\/?/gi, "[SITE]"],
  [/askell\.(blog|io)/gi, "[SITE]"],
  // --- tools / repos / packages / models ---
  [/claude code/gi, "[TOOL_A]"], [/claude/gi, "[MODEL_A]"],
  [/nanogpt|nanochat|micrograd|microgpt|llm\.c|char-rnn|arxiv[- ]sanity/gi, "[REPO_A]"],
  [/pypi:llm=/gi, "pypi:[PKG]="],
  [/tinygrad/gi, "[FRAMEWORK_A]"],
  [/comma\.ai|comma ai|openpilot/gi, "[PRODUCT_A]"],
  [/datasette|sqlite-utils/gi, "[TOOL_B]"],
  [/json-schema-to-typescript/gi, "[PKG_A]"],
  [/copilot/gi, "[ASSIST_TOOL]"],
  [/chatgpt|gpt-?[0-9o]*\b|\bclip\b|whisper|dall-?e|instructgpt|seq2seq|alexnet|imagenet/gi, "[MODEL_B]"],
  [/\bcodex\b/gi, "[MODEL_B]"], [/\bgemini\b/gi, "[MODEL_C]"],
  [/distill\.pub|\bdistill\b/gi, "[PUBLICATION_A]"],
  [/transformer circuits/gi, "[PUBLICATION_B]"],
  [/latent[. ]space/gi, "[PODCAST_C]"],
  [/constitutional ai|constitutional/gi, "[ALIGNMENT_METHOD]"],
  [/soul doc\w*/gi, "[ALIGNMENT_DOC]"],
  [/vibe engineering/gi, "[TERM_A]"], [/vibe coding/gi, "[TERM_B]"],
  [/software 2\.0/gi, "[TERM_D]"],
  [/\bgpd-?[0-9]+\b/gi, "[MODEL_B]"],       // transcript typo for a model name
  [/learn(ing)? in public/gi, "[TERM_C]"],
  [/prompt[- ]engineer(ing|s)?\b/gi, "[PROMPTING]"],
  [/zero to hero/gi, "[COURSE_SERIES]"], [/cs ?231n|cs ?25\b/gi, "[COURSE]"],
  [/eureka labs|\beureka\b/gi, "[ORG_A]"],
  [/\bindico\b/gi, "[STARTUP_A]"], [/olin college/gi, "[COLLEGE]"],
  [/\btalkie\b/gi, "[PROJECT_A]"],          // Radford's vintage-LM project
  [/tiny ?corp\b/gi, "[COMPANY_A]"],        // Hotz's company
  [/autoresearch/gi, "[PROJECT_B]"],        // Karpathy's overnight agent loop
  [/open ?claw\b/gi, "[PROJECT_C]"],        // Steinberger's system (third-party product)
  [/sam altman/gi, "[LAB_CEO]"],
  [/nvidia/gi, "[CHIPMAKER]"],
  [/\bchung\b/gi, "[THIRD_PARTY_DEV]"],     // co-lecturer name in Wei talks provenance
  // --- labs / companies / mission phrases ---
  [/safe superintelligence|superintelligen\w+/gi, "[MISSION]"],
  [/\bssi\b/gi, "[LAB]"],
  [/openai|anthropic|deepmind|google brain|google|\bmeta\b|facebook|tesla|scale ai|\bamazon\b|two sigma|\bstripe\b/gi, "[LAB]"],
  [/id software|zenimax|bethesda|oculus|armadillo aerospace|keen technologies/gi, "[COMPANY_B]"],
  [/quakecon|\bquake\w*|\bdoom\b|fb connect|oc3\b/gi, "[EVENT_B]"],
  // --- venues / podcasts / conferences ---
  [/lex (fridman )?#?\d+/gi, "[PODCAST_A_EP]"], [/lex fridman|\blex\b/gi, "[PODCAST_A]"],
  [/dwarkesh( patel)?/gi, "[PODCAST_B]"],
  [/no priors|lenny'?s? podcast|lightcone|big technology|80,000 hours|hard fork/gi, "[PODCAST_D]"],
  [/coding is solved|inside \[TOOL_A\]/gi, "[EPISODE]"],
  [/neurips|\bnips\b|pycon|djangocon|sxsw|cascadiajs|react summit( us)?|pragmatic summit/gi, "[CONF]"],
  [/ai engineer( summit| world'?s fair)?/gi, "[FIELD_CONF]"],
  [/far\.ai/gi, "[ORG_B]"],
  [/stanford|berkeley|\boxford\b|\bnyu\b|\btoronto\b/gi, "[INSTITUTION]"],
  // --- person names, aliases, handles-as-words (subjects + identifying third parties) ---
  [/peter steinberger|steinberger/gi, "[THIRD_PARTY_DEV]"],
  [/karpathy|andrej/gi, "[SUBJECT]"],
  [/bcherny|cherny|\bboris\b/gi, "[SUBJECT]"],
  [/willison|simonw\b|\bsimon\b/gi, "[SUBJECT]"],
  [/swyxio|swyx|shawn wang|\bshawn\b/gi, "[SUBJECT]"],
  [/\bcolah\b|\bolah\b|ch402|\bchris\b/gi, "[SUBJECT]"],
  [/jasonwei20|jason wei|\bwei\b|\bjason\b/gi, "[SUBJECT]"],
  [/goodside|\briley\b/gi, "[SUBJECT]"],
  [/realgeorgehotz|geohot\b|\bhotz\b|\bgeorge\b/gi, "[SUBJECT]"],
  [/id_aa_carmack|carmack|\bjohn\b/gi, "[SUBJECT]"],
  [/ilyasut|sutskever|\bilya\b/gi, "[SUBJECT]"],
  [/askell|\bamanda\b/gi, "[SUBJECT]"],
  [/alecrad|radford|\bnewmu\b|\balec\b/gi, "[SUBJECT]"],
];
const redact = (s) => REDACTIONS.reduce((acc, [re, sub]) => acc.replace(re, sub), s);

// Dossier telemetry lines must NOT carry raw magnitudes or provenance strings (spec §3 Track B:
// "names, handles, follower counts, and prestige signals stripped"). Mirrors lib/telemetry.ts
// channelScores() inline (that module is TS and not importable from this .mjs build script):
// log10(1+raw), normalized 0-100 against the max across the 12 real people per channel.
const TEL_CHANNELS = ["code", "papers", "blog", "talks", "packages", "x"];
function computeChannelScores(tel) {
  const scores = {};
  for (const ch of TEL_CHANNELS) {
    const logs = {};
    for (const t of tel) {
      const v = t.channels[ch];
      logs[t.person] = v == null ? null : Math.log10(1 + v.raw);
    }
    const max = Math.max(0, ...Object.values(logs).filter((v) => v != null));
    for (const t of tel) {
      const l = logs[t.person];
      (scores[t.person] ??= {})[ch] = l == null ? null : max === 0 ? 0 : Math.round((l / max) * 1000) / 10;
    }
  }
  return scores;
}
const channelScores = computeChannelScores(telemetry);

const people = shuffle(telemetry.map((t) => t.person), mulberry32(SEED));
const key = { orderings: {} };
mkdirSync(new URL("../data/dossiers/", import.meta.url), { recursive: true });

people.forEach((person, i) => {
  const id = `subject-${String(i + 1).padStart(2, "0")}`;
  key[id] = person;
  const pc = claims.filter((c) => c.person === person && c.verified);
  const tel = telemetry.find((t) => t.person === person);
  let n = 0;
  const lines = [
    `# Dossier: ${id}`, "",
    "## Evidence (numbered; cite line numbers in justifications)", "",
    ...pc.map((c) => `${++n}. (${c.claimType}, ${c.confidence}, ${c.date}) [${c.element}] ${redact(c.claim)} — "${redact(c.quote)}"`),
    "", "## Telemetry (log-scaled channel signals; n/a = no public signal)", "",
    ...TEL_CHANNELS.map((ch) => {
      const score = channelScores[person]?.[ch];
      return `- ${ch}: ${score == null ? "n/a — no public signal" : `relative signal ${score}/100 (log-scaled, cohort-normalized)`}`;
    }),
  ];
  writeFileSync(new URL(`../data/dossiers/${id}.md`, import.meta.url), lines.join("\n"));
});

// Synthetic baseline — subject-13. Calibration anchor, not a human-performance comparator.
writeFileSync(new URL("../data/dossiers/subject-13.md", import.meta.url), `# Dossier: subject-13

> **Note:** subject-13 is a synthetic dossier — a calibration anchor, not a human-performance comparator.

## Evidence

1. (OBSERVED, M, 2025-06-01) [E6] Maintains a GitHub profile with 14 repositories, mostly forks and course exercises; two original CLI utilities with 30 stars combined.
2. (STATED, M, 2025-09-12) [E3] "I use Copilot at work every day, it autocompletes most of my boilerplate."
3. (OBSERVED, M, 2025-11-20) [E2] Wrote 4 blog posts in three years summarizing tutorials they followed.
4. (STATED, L, 2025-03-15) [E4] "We have CI at work; I write tests when the ticket asks for them."
5. (THIRD_PARTY, L, 2025-08-02) [E5] A colleague describes them as "solid, picks up tickets fast."
6. (STATED, M, 2025-10-30) [E7] "I deleted a side project that went nowhere; didn't really write up why."

## Telemetry (log-scaled channel signals; n/a = no public signal)
- code: relative signal 15.0/100 (log-scaled, cohort-normalized)
- papers: n/a — no public signal
- blog: relative signal 5.0/100 (log-scaled, cohort-normalized)
- talks: n/a — no public signal
- packages: n/a — no public signal
- x: relative signal 3.0/100 (log-scaled, cohort-normalized)
`);
key["subject-13"] = "__synthetic_baseline__";

// Per-judge element orderings (independent randomization per spec).
// Seed derived from judge-name char codes: the brief's `judge.length` collided
// for "fable"/"codex" (both 5), which would have given two judges identical orders.
const judgeSeed = (j) => j.split("").reduce((a, c) => a + c.charCodeAt(0), 0);
for (const judge of ["fable", "codex", "gemini"]) {
  key.orderings[judge] = {
    subjects: shuffle([...Array(13)].map((_, i) => `subject-${String(i + 1).padStart(2, "0")}`), mulberry32(SEED + judgeSeed(judge))),
    elements: shuffle(["E1","E2","E3","E4","E5","E6","E7","E8"], mulberry32(SEED * 2 + judgeSeed(judge))),
  };
}
writeFileSync(new URL("../data/dossier-key.json", import.meta.url), JSON.stringify(key, null, 2));
console.log(`wrote 13 dossiers + key (seed ${SEED})`);

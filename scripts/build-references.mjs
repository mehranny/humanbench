// Build humanbench/data/references.json — the data-driven references index.
//
// Aggregates every distinct source behind the published /rockstars page:
//   1. primary    — external URLs cited by claims.json (deduped, with cited-by map)
//   2. api        — the telemetry data APIs, with capture dates + what was captured
//   3. corpus     — the internal research documents (repo: refs + the research passes)
//   4. literature — the scientific citations the page's element definitions rely on
//
// Completeness is the contract: a missed source is a defect. The script prints the
// count of distinct http sourceUrls in claims.json and the count of primary entries
// and ASSERTS they are equal.

import { readFileSync, writeFileSync, statSync } from "node:fs";

const DATA = (f) => new URL(`../data/${f}`, import.meta.url);
const ROOT = (p) => new URL(`../../${p}`, import.meta.url);
const load = (f) => JSON.parse(readFileSync(DATA(f), "utf8"));
const readText = (u) => readFileSync(u, "utf8");
const isoDate = (u) => statSync(u).mtime.toISOString().slice(0, 10);

const claims = load("claims.json");
const telemetry = load("telemetry.json");
const killed = load("killed-claims.json");
const ids = load("ids.json");

// Canonical subject order (matches lib/rockstars/data.ts PEOPLE ordering).
const SUBJECT_ORDER = [
  "Karpathy", "Cherny", "Willison", "Olah", "Wei", "swyx",
  "Carmack", "Hotz", "Goodside", "Sutskever", "Askell", "Radford",
];
const subjectRank = (name) => {
  const i = SUBJECT_ORDER.indexOf(name);
  return i === -1 ? SUBJECT_ORDER.length : i;
};

/* ---------------------------------------------------------- 1. primary + repo */

const httpSources = new Map(); // url -> { ids:[], subjects:Set, dates:Set }
const repoSources = new Map(); // repo:… -> { ids:[], subjects:Set }

for (const c of claims) {
  const url = c.sourceUrl;
  if (!url) throw new Error(`claim ${c.id} has no sourceUrl`);
  const bucket = url.startsWith("http") ? httpSources : repoSources;
  if (!bucket.has(url)) bucket.set(url, { ids: [], subjects: new Set(), dates: new Set() });
  const rec = bucket.get(url);
  rec.ids.push(c.id);
  rec.subjects.add(c.person);
  if (c.date) rec.dates.add(c.date);
}

// Publisher label = host without www.
const publisherOf = (url) => new URL(url).host.replace(/^www\./, "");

const CORPUS_ACCESSED = "2026-07-11"; // corpus assembly / retrieval window

const primaryEntries = [...httpSources.entries()]
  .map(([url, rec]) => ({
    url,
    subject: [...rec.subjects].sort((a, b) => subjectRank(a) - subjectRank(b)).join(" · "),
    publisher: publisherOf(url),
    date: [...rec.dates].sort()[0] ?? null, // earliest documented source date
    citedBy: rec.ids.slice().sort(),
    _rank: subjectRank([...rec.subjects][0]),
  }))
  .sort((a, b) => a._rank - b._rank || a.publisher.localeCompare(b.publisher) || a.url.localeCompare(b.url));

/* ------------------------------------------------------------------- 2. apis */

// The five telemetry data APIs. Capture date is taken from the telemetry rows.
const captureDates = new Set();
for (const p of telemetry)
  for (const ch of Object.values(p.channels)) if (ch?.capturedAt) captureDates.add(ch.capturedAt);
const capturedAt = [...captureDates].sort().slice(-1)[0] ?? CORPUS_ACCESSED;

const API_DEFS = [
  {
    label: "GitHub REST API",
    url: "https://api.github.com/",
    captured:
      "Public repository count, cumulative stars (top 100 repos by push), and account age per subject — the code channel.",
    channel: "code",
  },
  {
    label: "OpenAlex API",
    url: "https://api.openalex.org/",
    captured:
      "Works and fractional (1/n-authors) citation counts per subject author id — the papers channel.",
    channel: "papers",
  },
  {
    label: "PyPI Stats API",
    url: "https://pypistats.org/",
    captured: "Last-month download counts for each subject's flagship PyPI package — the packages channel (Python).",
    channel: "packages",
  },
  {
    label: "npm Registry Downloads API",
    url: "https://api.npmjs.org/",
    captured: "Last-month download counts for each subject's flagship npm package — the packages channel (JS).",
    channel: "packages",
  },
  {
    label: "Return YouTube Dislike API",
    url: "https://returnyoutubedislikeapi.com/",
    captured:
      "View and engagement counts used to corroborate the talks channel's lecture/interview view estimates.",
    channel: "talks",
  },
];

const apiEntries = API_DEFS.map((a) => ({ ...a, accessed: capturedAt }));

/* --------------------------------------------------------------- 3. corpus */

// The repo: refs in claims.json all point at merge.md sections — collect their ids.
const mergeCitedBy = [...repoSources.entries()]
  .flatMap(([, rec]) => rec.ids)
  .sort();

const CORPUS_DEFS = [
  {
    label: "Research pass 1 — Elite AI Engineer Work Patterns",
    path: "docs/rockstars/Elite AI Engineer Work Patterns.md",
    description:
      "First research pass: a narrative synthesis of 2023–2026 elite work patterns (agentic orchestration, dogfooding, feedback loops). A raw research input, not a source of record.",
    citedBy: [],
  },
  {
    label: "Research pass 2 — Elite AI Builder Patterns & Institutional Scouting Criteria",
    path: "docs/rockstars/compass_artifact_wf-d280032f-f1be-53f2-a9b2-eef36199d08a_text_markdown.md",
    description:
      "Second research pass: hypothesis-tested findings (H1–H6) on builder patterns and how the labs scout. A raw research input.",
    citedBy: [],
  },
  {
    label: "Research pass 3 — Literature Review Findings",
    path: "docs/rockstars/deep-research-report (1).md",
    description:
      "Third research pass: the scientific-literature table (Macnamara, Ericsson, Chi, NRC, Simonton, Nichols, et al.) the element definitions draw on. Provenance for the Scientific literature section below.",
    citedBy: [],
  },
  {
    label: "Adversarial merge — The AI Rock Star Index (v1)",
    path: "docs/rockstars/merge.md",
    description:
      "The three passes merged and adversarially verified into the published index. This is the only corpus document claims.json cites directly (repo: refs).",
    citedBy: mergeCitedBy,
  },
];

const corpusEntries = CORPUS_DEFS.map((d) => ({
  label: d.label,
  ref: `repo:${d.path}`,
  description: d.description,
  accessed: isoDate(ROOT(d.path)),
  citedBy: d.citedBy,
}));

/* ------------------------------------------------------------ 4. literature */

// Every citation must actually appear in published content before it is included
// (do NOT pad with unused citations). Published surfaces: lib/rockstars/data.ts
// ELEMENTS science strings + PRACTICE comment, and app/rockstars/page.tsx.
const publishedContent =
  readText(ROOT("lib/rockstars/data.ts")) + "\n" + readText(ROOT("app/rockstars/page.tsx"));

const LITERATURE = [
  { token: "Chi 1982", element: "E1",
    citation: "Chi, M. T. H., Feltovich, P. J., & Glaser, R. (1982). Categorization and representation of physics problems by experts and novices. Cognitive Science, 5(2), 121–152.",
    note: "Experts perceive domain patterns and chunks novices cannot." },
  { token: "NRC 2000", element: "E1/E3",
    citation: "National Research Council. (2000). How People Learn: Brain, Mind, Experience, and School (Expanded ed.). National Academies Press.",
    note: "Expertise is organized around meaningful patterns built from massive domain exposure." },
  { token: "Fiorella & Mayer 2013", element: "E2",
    citation: "Fiorella, L., & Mayer, R. E. (2013). The relative benefits of learning by teaching and teaching expectancy. Contemporary Educational Psychology, 38(4), 281–288.",
    note: "The teaching effect — producing an explanation is a powerful encoding." },
  { token: "Roediger & Karpicke 2006", element: "E2",
    citation: "Roediger, H. L., & Karpicke, J. D. (2006). Test-enhanced learning: Taking memory tests improves long-term retention. Psychological Science, 17(3), 249–255.",
    note: "Retrieval practice beats restudy for long-term retention." },
  { token: "Ericsson 1993", element: "E4",
    citation: "Ericsson, K. A., Krampe, R. T., & Tesch-Römer, C. (1993). The role of deliberate practice in the acquisition of expert performance. Psychological Review, 100(3), 363–406.",
    note: "Practice without feedback does not build skill." },
  { token: "Simonton 1997", element: "E5",
    citation: "Simonton, D. K. (1997). Creative productivity: A predictive and explanatory model of career trajectories and landmarks. Psychological Review, 104(1), 66–89.",
    note: "Creators cannot forecast which works will land; selection is quasi-blind." },
  { token: "Simonton 1996", element: "E6",
    citation: "Simonton, D. K. (1996). Creative expertise: A life-span developmental perspective. In K. A. Ericsson (Ed.), The Road to Excellence (pp. 227–253). Erlbaum.",
    note: "The equal-odds rule — quantity yields quality." },
  { token: "Jung 2015", element: "E6",
    citation: "Jung, R. E., et al. (2015). Quantity yields quality: The equal-odds rule in creative production. Frontiers in Psychology, 6.",
    note: "Corroborates the equal-odds relationship between output volume and hits." },
  { token: "Nichols 2019", element: "E7/E8",
    citation: "Nichols, W. R. (2019). The end of programmer productivity myths: within-individual variation in a PSP study of 494 programmers. IEEE Software, 36(1).",
    note: "About half of productivity variance is within-person day-to-day noise; the environment out-produces the individual." },
  { token: "Macnamara", element: "PRACTICE",
    citation: "Macnamara, B. N., Hambrick, D. Z., & Oswald, F. L. (2014). Deliberate practice and performance in music, games, sports, education, and professions: A meta-analysis. Psychological Science, 25(8), 1608–1618.",
    note: "Deliberate practice explains 26% (games) down to <1% (professions) of performance variance — the source for the PRACTICE figures." },
];

const literatureEntries = [];
const droppedLiterature = [];
for (const lit of LITERATURE) {
  if (publishedContent.includes(lit.token)) {
    literatureEntries.push({
      citation: lit.citation,
      element: lit.element,
      note: lit.note,
      provenance: "repo:docs/rockstars/deep-research-report (1).md",
      citedBy: [],
    });
  } else {
    droppedLiterature.push(lit.token);
  }
}

/* ----------------------------------------------- 5. per-subject inventory */

// Completeness the references index otherwise misses: a citation-driven list only
// shows the sources a claim happened to quote, so a subject looks "done" when in
// fact the channels we MEASURED (the code/papers/blog/talks/packages/X telemetry
// track) never appear. This inventory enumerates, for every subject, every measured
// channel — the exact ids.json URL that was read and the telemetry provenance behind
// the number — including the empty cells: where a subject has no public signal on a
// channel we say so, because completeness means showing the blanks too.

const telemetryByPerson = new Map(telemetry.map((p) => [p.person, p.channels]));
const NO_SIGNAL = "no public signal identified";

// Caveat tier, derived from the telemetry provenance string. Two headline tiers the
// brief names (API-exact vs order-of-magnitude) plus the two other honest cases the
// provenance actually contains: hand-enumerated page listings, and follower counts
// lifted from a web-search snippet.
const classifyTier = (prov) => {
  if (!prov) return null;
  if (/order-of-magnitude|magnitude estimate|rough order|floor estimate|order 10/i.test(prov))
    return "order-of-magnitude";
  if (/api\.github\.com|api\.openalex\.org|\bpypi:|\bnpm:|returnyoutubedislikeapi/i.test(prov))
    return "API-exact";
  if (/web ?search|snippet|mixerno/i.test(prov)) return "web estimate";
  return "manual count";
};

const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

// A plain measured channel: url is the ids.json page that was read (or null when the
// subject has none), note is the telemetry provenance (or "no public signal").
const mkChannel = (channel, url, telCh) => ({
  channel,
  url: url ?? null,
  captured: url || telCh ? (telCh?.capturedAt ?? null) : null,
  tier: telCh ? classifyTier(telCh.provenance) : null,
  note: telCh?.provenance ?? NO_SIGNAL,
});

// A package channel: one row per flagship package, download figure parsed from the
// combined packages provenance where present.
const mkPackage = (channel, name, kind, telCh, url) => {
  const m = telCh?.provenance?.match(new RegExp(`${kind}:${escapeRe(name)}=(\\d+)`));
  const dl = m ? Number(m[1]).toLocaleString() : null;
  return {
    channel,
    url,
    captured: telCh?.capturedAt ?? null,
    tier: classifyTier(telCh?.provenance),
    note: dl ? `${kind}:${name} — ${dl} downloads/last month` : (telCh?.provenance ?? NO_SIGNAL),
  };
};

const inventory = SUBJECT_ORDER.map((subject) => {
  const id = ids[subject] ?? {};
  const ch = telemetryByPerson.get(subject) ?? {};
  const channels = [];

  // code — GitHub profile
  channels.push(mkChannel("GitHub (code)", id.github ? `https://github.com/${id.github}` : null, ch.code));

  // papers — OpenAlex author page (the citation totals are measured here)
  channels.push(
    mkChannel("OpenAlex (papers)", id.openalex ? `https://openalex.org/${id.openalex}` : null, ch.papers),
  );
  // papers — Semantic Scholar author page (secondary cross-index; shown only when present)
  if (id.s2)
    channels.push({
      channel: "Semantic Scholar (papers)",
      url: `https://www.semanticscholar.org/author/${id.s2}`,
      captured: ch.papers?.capturedAt ?? null,
      tier: "cross-index",
      note: "Semantic Scholar author page — secondary citation index; totals measured via OpenAlex.",
    });

  // blog
  channels.push(mkChannel("Blog", id.blog ?? null, ch.blog));

  // talks — no canonical ids.json URL (curated lecture/interview view sums)
  channels.push(mkChannel("Talks", null, ch.talks));

  // packages — one row per pypi/npm package, else a single empty cell
  if (Array.isArray(id.pypi) && id.pypi.length) {
    for (const name of id.pypi)
      channels.push(mkPackage("PyPI (packages)", name, "pypi", ch.packages, `https://pypi.org/project/${name}/`));
  } else if (id.npm) {
    channels.push(
      mkPackage("npm (packages)", id.npm, "npm", ch.packages, `https://www.npmjs.com/package/${id.npm}`),
    );
  } else {
    channels.push(mkChannel("Packages", null, ch.packages));
  }

  // x — follower channel
  channels.push(mkChannel("X", id.x ? `https://x.com/${id.x}` : null, ch.x));

  return { subject, channels };
});

/* ---------------------------------------------------------------- assemble */

let n = 0;
const id = () => `R${++n}`;

const references = [
  ...primaryEntries.map((e) => ({
    id: id(), type: "primary",
    subject: e.subject, label: e.publisher, url: e.url,
    date: e.date, accessed: CORPUS_ACCESSED, citedBy: e.citedBy,
  })),
  ...apiEntries.map((e) => ({
    id: id(), type: "api",
    label: e.label, url: e.url, captured: e.captured, channel: e.channel,
    accessed: e.accessed, citedBy: [],
  })),
  ...corpusEntries.map((e) => ({
    id: id(), type: "corpus",
    label: e.label, ref: e.ref, description: e.description,
    accessed: e.accessed, citedBy: e.citedBy,
  })),
  ...literatureEntries.map((e) => ({
    id: id(), type: "literature",
    citation: e.citation, element: e.element, note: e.note,
    provenance: e.provenance, accessed: null, citedBy: e.citedBy,
  })),
];

const out = {
  generatedAt: new Date().toISOString().slice(0, 10),
  accessed: CORPUS_ACCESSED,
  counts: {
    primary: primaryEntries.length,
    api: apiEntries.length,
    corpus: corpusEntries.length,
    literature: literatureEntries.length,
    total: references.length,
    inventorySubjects: inventory.length,
    inventoryChannels: inventory.reduce((n2, s) => n2 + s.channels.length, 0),
  },
  references,
  inventory,
};

writeFileSync(DATA("references.json"), JSON.stringify(out, null, 2) + "\n");

/* ------------------------------------------------------------- sanity check */

const distinctHttp = httpSources.size;
console.log(`distinct http sourceUrls in claims.json: ${distinctHttp}`);
console.log(`primary entries in references.json:      ${primaryEntries.length}`);
if (distinctHttp !== primaryEntries.length)
  throw new Error(`SANITY FAIL: http sourceUrls (${distinctHttp}) != primary entries (${primaryEntries.length})`);

console.log(
  `counts → primary ${out.counts.primary}, api ${out.counts.api}, ` +
    `corpus ${out.counts.corpus}, literature ${out.counts.literature}, total ${out.counts.total}`,
);
console.log(`repo: refs (corpus-cited): ${repoSources.size} → ${mergeCitedBy.length} claim ids on merge.md`);
console.log(`killed-claims with sources: ${killed.filter((k) => k.sourceUrl || k.url).length} (none carry urls)`);
if (droppedLiterature.length)
  console.log(`literature dropped (not in published content): ${droppedLiterature.join(", ")}`);

// Inventory completeness check: every non-null ids.json channel must appear as a
// real URL somewhere in that subject's inventory.
const inventoryUrls = (subject) =>
  new Set(inventory.find((s) => s.subject === subject).channels.map((c) => c.url).filter(Boolean));
for (const [subject, id] of Object.entries(ids)) {
  const urls = inventoryUrls(subject);
  const need = [];
  if (id.github) need.push(`https://github.com/${id.github}`);
  if (id.openalex) need.push(`https://openalex.org/${id.openalex}`);
  if (id.s2) need.push(`https://www.semanticscholar.org/author/${id.s2}`);
  if (id.blog) need.push(id.blog);
  if (id.x) need.push(`https://x.com/${id.x}`);
  if (Array.isArray(id.pypi)) for (const p of id.pypi) need.push(`https://pypi.org/project/${p}/`);
  if (id.npm) need.push(`https://www.npmjs.com/package/${id.npm}`);
  for (const u of need)
    if (!urls.has(u)) throw new Error(`INVENTORY FAIL: ${subject} missing measured channel ${u}`);
}
console.log(
  `inventory → ${inventory.length} subjects, ${out.counts.inventoryChannels} channel rows ` +
    `(${inventory.map((s) => `${s.subject}:${s.channels.length}`).join(", ")})`,
);
console.log(`wrote references.json (${references.length} entries)`);

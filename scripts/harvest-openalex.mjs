// Papers signal: fractional citation credit = sum over works of citations/n_authors.
// OpenAlex is keyless; S2 IDs in ids.json are informational (OpenAlex preferred for authorship counts).
import { readFileSync, writeFileSync } from "node:fs";

const ids = JSON.parse(readFileSync(new URL("../data/ids.json", import.meta.url)));

async function getJson(url) {
  for (let attempt = 1; attempt <= 3; attempt++) {
    const res = await fetch(url);
    if (res.ok) return res.json();
    if (attempt === 3) throw new Error(`GET ${url} -> HTTP ${res.status}`);
    await new Promise((r) => setTimeout(r, 2000 * attempt));
  }
}

const out = {};
for (const [person, v] of Object.entries(ids)) {
  const authorId = v.openalex;
  if (!authorId) { out[person] = { needsResolution: v.s2 ?? null }; continue; }
  let cursor = "*", frac = 0, works = 0;
  while (cursor) {
    const r = await getJson(
      `https://api.openalex.org/works?filter=author.id:${authorId}&per-page=200&cursor=${cursor}&select=cited_by_count,authorships`,
    );
    for (const w of r.results) {
      works++;
      frac += (w.cited_by_count ?? 0) / Math.max(1, w.authorships?.length ?? 1);
    }
    cursor = r.meta?.next_cursor ?? null;
    await new Promise((res) => setTimeout(res, 300));
  }
  out[person] = {
    raw: Math.round(frac),
    provenance: `api.openalex.org author ${authorId}: ${works} works, fractional (1/n-authors) citations`,
    capturedAt: new Date().toISOString().slice(0, 10),
  };
  console.error(`${person}: ${out[person].raw} (${works} works)`);
}
writeFileSync(new URL("../data/raw-openalex.json", import.meta.url), JSON.stringify(out, null, 2));
console.log("wrote raw-openalex.json");

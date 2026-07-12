// Usage: node humanbench/scripts/harvest-github.mjs
// GitHub code signal: public repos + total stars + activity span. Unauthenticated (60 req/h) is enough.
import { readFileSync, writeFileSync } from "node:fs";

const ids = JSON.parse(readFileSync(new URL("../data/ids.json", import.meta.url)));
const headers = process.env.GITHUB_TOKEN
  ? { authorization: `Bearer ${process.env.GITHUB_TOKEN}` }
  : {};

async function getJson(url) {
  const res = await fetch(url, { headers });
  const body = await res.json();
  if (!res.ok) {
    throw new Error(`GET ${url} -> HTTP ${res.status}: ${body?.message ?? "unknown error"}`);
  }
  return body;
}

const out = {};
for (const [person, v] of Object.entries(ids)) {
  if (!v.github) { out[person] = null; continue; }
  const u = await getJson(`https://api.github.com/users/${v.github}`);
  const repos = await getJson(`https://api.github.com/users/${v.github}/repos?per_page=100&sort=pushed`);
  if (!Array.isArray(repos)) throw new Error(`${person}: repos response is not an array`);
  const stars = repos.reduce((a, r) => a + (r.stargazers_count ?? 0), 0);
  const firstYear = new Date(u.created_at).getFullYear();
  const spanYears = new Date().getFullYear() - firstYear;
  // raw code signal = stars + repo count × active-years (crude but published; see provenance)
  out[person] = {
    raw: stars + (u.public_repos ?? 0) * Math.max(1, spanYears),
    provenance: `api.github.com/users/${v.github}: ${u.public_repos} repos, ${stars} stars (top 100 by push), since ${firstYear}`,
    capturedAt: new Date().toISOString().slice(0, 10),
  };
  console.error(`${person}: ${out[person].raw}`);
  await new Promise((r) => setTimeout(r, 1500));
}
writeFileSync(new URL("../data/raw-github.json", import.meta.url), JSON.stringify(out, null, 2));
console.log("wrote raw-github.json");

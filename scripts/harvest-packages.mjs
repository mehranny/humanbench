// Packages signal: PyPI last-month downloads (pypistats) + npm last-month downloads.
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
  let total = 0;
  const parts = [];
  for (const pkg of v.pypi ?? []) {
    const r = await getJson(`https://pypistats.org/api/packages/${pkg}/recent`);
    total += r.data?.last_month ?? 0;
    parts.push(`pypi:${pkg}=${r.data?.last_month ?? 0}/mo`);
    await new Promise((res) => setTimeout(res, 1000));
  }
  if (v.npm) {
    const r = await getJson(`https://api.npmjs.org/downloads/point/last-month/${v.npm}`);
    total += r.downloads ?? 0;
    parts.push(`npm:${v.npm}=${r.downloads ?? 0}/mo`);
  }
  out[person] = parts.length
    ? { raw: total, provenance: parts.join(", "), capturedAt: new Date().toISOString().slice(0, 10) }
    : null;
  if (parts.length) console.error(`${person}: ${total} (${parts.join(", ")})`);
}
writeFileSync(new URL("../data/raw-packages.json", import.meta.url), JSON.stringify(out, null, 2));
console.log("wrote raw-packages.json");

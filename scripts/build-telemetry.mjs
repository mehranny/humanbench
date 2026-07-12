import { readFileSync, writeFileSync } from "node:fs";

const load = (f) => JSON.parse(readFileSync(new URL(`../data/${f}`, import.meta.url)));
const [gh, oa, pkgs, manual, ids] =
  ["raw-github.json", "raw-openalex.json", "raw-packages.json", "manual-inputs.json", "ids.json"].map(load);

const people = Object.keys(ids);
const rows = people.map((person) => ({
  person,
  channels: {
    code: gh[person] ?? null,
    papers: oa[person]?.raw != null ? oa[person] : null,
    blog: manual[person]?.blog ?? null,
    talks: manual[person]?.talks ?? null,
    packages: pkgs[person] ?? null,
    x: manual[person]?.x ?? null,
  },
}));
writeFileSync(new URL("../data/telemetry.json", import.meta.url), JSON.stringify(rows, null, 2));
const coverage = rows.map((r) => `${r.person}: ${Object.values(r.channels).filter(Boolean).length}/6`);
console.log(coverage.join("\n"));

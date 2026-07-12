import { readFileSync } from "node:fs";

const claims = JSON.parse(readFileSync(new URL("../data/claims.json", import.meta.url)));
const killed = JSON.parse(readFileSync(new URL("../data/killed-claims.json", import.meta.url)));

const TYPES = ["OBSERVED", "STATED", "THIRD_PARTY"];
const CONF = ["H", "M", "L"];
const ELEMENTS = ["E1", "E2", "E3", "E4", "E5", "E6", "E7", "E8"];
const PEOPLE = ["Karpathy","Cherny","Willison","swyx","Olah","Wei","Goodside","Hotz","Carmack","Sutskever","Askell","Radford"];

const errors = [];
const ids = new Set();
for (const c of claims) {
  if (ids.has(c.id)) errors.push(`duplicate id ${c.id}`);
  ids.add(c.id);
  if (!PEOPLE.includes(c.person)) errors.push(`${c.id}: unknown person ${c.person}`);
  if (!ELEMENTS.includes(c.element)) errors.push(`${c.id}: bad element ${c.element}`);
  if (!TYPES.includes(c.claimType)) errors.push(`${c.id}: bad claimType`);
  if (!CONF.includes(c.confidence)) errors.push(`${c.id}: bad confidence`);
  // repo: scheme allowed for claims whose corpus row carries no URL (confidence L, doc-section reference).
  if (!/^(https?:\/\/|repo:docs\/rockstars\/)/.test(c.sourceUrl)) errors.push(`${c.id}: missing/invalid sourceUrl`);
  if (c.sourceUrl.startsWith("repo:") && c.confidence !== "L") errors.push(`${c.id}: repo-only source must be confidence L`);
  if (!c.quote?.trim()) errors.push(`${c.id}: empty quote`);
  const killMatch = killed.find((k) => c.claim.toLowerCase().includes(k.claim.toLowerCase().slice(0, 40)));
  if (killMatch) errors.push(`${c.id}: matches killed claim "${killMatch.claim.slice(0, 60)}"`);
}
// Gemini-pass timestamps were flagged unreliable in merge.md — future dates are hard errors.
for (const c of claims) {
  if (c.date > "2026-07-10") errors.push(`${c.id}: future date ${c.date}`);
}
console.log(`${claims.length} claims, ${killed.length} killed, ${errors.length} errors`);
if (errors.length) { console.error(errors.join("\n")); process.exit(1); }

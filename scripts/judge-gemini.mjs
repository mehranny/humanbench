import { readFileSync, writeFileSync } from "node:fs";

const MODEL = "gemini-3.5-flash";
const key = process.env.GEMINI_API_KEY;
if (!key) throw new Error("GEMINI_API_KEY not set (source repo .env)");

const rubric = readFileSync(new URL("../rubric.md", import.meta.url), "utf8");
const { geminiSchema } = JSON.parse(readFileSync(new URL("./judge-schema.json", import.meta.url)));
const dossierKey = JSON.parse(readFileSync(new URL("../data/dossier-key.json", import.meta.url)));
const { subjects, elements } = dossierKey.orderings.gemini;

const ELEMENTS = ["E1", "E2", "E3", "E4", "E5", "E6", "E7", "E8"];

const SYSTEM = [
  "You are one of three independent judges on HumanBench v1.",
  "Score the subject from the dossier ONLY. Do not attempt to identify the subject.",
  "Do not use outside knowledge. Cite dossier evidence line numbers.",
  "Use null score when evidence is insufficient — never guess.",
  "Bracketed placeholders like [SUBJECT], [TOOL_A], [MODEL_B] denote types of things, not identities; score the behavior, not the redaction.",
  "RUBRIC:\n" + rubric,
].join("\n");

const sleep = (ms) => new Promise((res) => setTimeout(res, ms));

// Local validation of the parsed verdict (schema is API-enforced, but verify anyway).
function validateVerdict(parsed) {
  if (!parsed || typeof parsed !== "object" || !parsed.scores) return "missing scores";
  for (const el of ELEMENTS) {
    const cell = parsed.scores[el];
    if (!cell || typeof cell !== "object") return `missing cell ${el}`;
    const { score, evidence, justification } = cell;
    const scoreOk =
      score === null ||
      score === "na" ||
      (Number.isInteger(score) && score >= 1 && score <= 5);
    if (!scoreOk) return `bad score for ${el}: ${JSON.stringify(score)}`;
    if (!Array.isArray(evidence) || !evidence.every((n) => Number.isInteger(n)))
      return `bad evidence for ${el}`;
    if (typeof justification !== "string") return `bad justification for ${el}`;
  }
  return null;
}

async function judgeSubject(subject) {
  const dossier = readFileSync(new URL(`../data/dossiers/${subject}.md`, import.meta.url), "utf8");
  const body = {
    systemInstruction: { parts: [{ text: SYSTEM }] },
    contents: [{ parts: [{ text: `Score the elements in this order: ${elements.join(", ")}.\n\nDOSSIER:\n${dossier}` }] }],
    generationConfig: { temperature: 0.2, responseMimeType: "application/json", responseSchema: geminiSchema },
  };
  const resp = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/${MODEL}:generateContent`,
    { method: "POST", headers: { "Content-Type": "application/json", "x-goog-api-key": key }, body: JSON.stringify(body) },
  );
  if (resp.status === 429) {
    console.warn(`gemini 429 on ${subject} — backing off 60s`);
    await sleep(60_000);
    return judgeSubject(subject);
  }
  const r = await resp.json();
  if (!r.candidates) throw new Error(`gemini error on ${subject}: ${JSON.stringify(r).slice(0, 300)}`);
  const parsed = JSON.parse(r.candidates[0].content.parts[0].text); // schema-enforced by the API
  const problem = validateVerdict(parsed);
  if (problem) {
    console.warn(`gemini schema validation failed on ${subject} (${problem}) — re-running subject`);
    await sleep(5_000);
    return judgeSubject(subject);
  }
  return { parsed, modelVersion: r.modelVersion };
}

const out = [];
for (const subject of subjects) {
  const { parsed, modelVersion } = await judgeSubject(subject);
  for (const element of elements) {
    const v = parsed.scores[element];
    const score = v.score === "na" || v.score == null ? null : v.score; // "na"/null → null uniformly
    out.push({ judge: "gemini", subject, element, score, justification: v.justification,
      evidence: v.evidence, modelVersion });
  }
  console.log(`gemini ✓ ${subject} (${modelVersion})`);
  await sleep(1500);
}
writeFileSync(new URL("../data/raw-judgments-gemini.json", import.meta.url), JSON.stringify(out, null, 2));
console.log(`wrote ${out.length} rows to raw-judgments-gemini.json`);

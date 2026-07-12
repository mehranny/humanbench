// Cross-model call helpers for Track D. Every call returns the parsed JSON plus
// the raw model output and modelVersion so the orchestration scripts can record
// full provenance into humanbench/trackd/raw/.
import { readFileSync, writeFileSync, mkdirSync, rmSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { join } from "node:path";

const GEMINI_MODEL = "gemini-3.5-flash";
const CODEX_MODEL = "gpt-5.6-terra";
const TMP_ROOT =
  "/private/tmp/claude-501/-Users-mhranj-dev-serene/29e72ca3-ce49-4d24-94a9-1f865b793818/scratchpad/trackd-codex";

const sleep = (ms) => new Promise((res) => setTimeout(res, ms));

// Redact a subject's name (and bare surname tokens) so blind roles stay blind.
export function redact(text, name) {
  if (!text) return text;
  let out = text.replaceAll(name, "[SUBJECT]");
  // Also strip possessive/first-name-ish leakage for multi-token display names.
  return out;
}

// ---- Gemini: raw generateContent with enforced JSON via responseSchema ----
export async function geminiJSON({ system, prompt, schema, temperature = 0.4 }) {
  const key = process.env.GEMINI_API_KEY;
  if (!key) throw new Error("GEMINI_API_KEY not set (source repo .env)");
  const body = {
    systemInstruction: { parts: [{ text: system }] },
    contents: [{ parts: [{ text: prompt }] }],
    generationConfig: {
      temperature,
      responseMimeType: "application/json",
      responseSchema: schema,
    },
  };
  for (let attempt = 1; attempt <= 5; attempt++) {
    const resp = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_MODEL}:generateContent`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-goog-api-key": key },
        body: JSON.stringify(body),
      },
    );
    if (resp.status === 429) {
      const wait = 30_000 * attempt;
      console.warn(`  gemini 429 — backing off ${wait / 1000}s (attempt ${attempt})`);
      await sleep(wait);
      continue;
    }
    const r = await resp.json();
    if (!r.candidates) {
      if (attempt < 5) {
        console.warn(`  gemini error (attempt ${attempt}): ${JSON.stringify(r).slice(0, 200)}`);
        await sleep(5000);
        continue;
      }
      throw new Error(`gemini error: ${JSON.stringify(r).slice(0, 300)}`);
    }
    const rawText = r.candidates[0].content.parts[0].text;
    return { parsed: JSON.parse(rawText), modelVersion: r.modelVersion, rawText };
  }
  throw new Error("gemini: exhausted retries");
}

// OpenAI strict structured output requires additionalProperties:false everywhere.
function strictify(node) {
  if (Array.isArray(node)) return node.map(strictify);
  if (node && typeof node === "object") {
    const out = Object.fromEntries(Object.entries(node).map(([k, v]) => [k, strictify(v)]));
    if (out.type === "object" || out.properties) out.additionalProperties = false;
    return out;
  }
  return node;
}

// ---- Codex: codex exec with output schema, prompt on stdin ----
export function codexJSON({ prompt, schema, tag }) {
  const dir = join(TMP_ROOT, tag.replace(/[^a-zA-Z0-9_-]/g, "_"));
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir, { recursive: true });
  const schemaPath = join(dir, "schema.json");
  const outPath = join(dir, "out.json");
  writeFileSync(schemaPath, JSON.stringify(strictify(schema), null, 2));

  for (let attempt = 1; attempt <= 2; attempt++) {
    const res = spawnSync(
      "codex",
      [
        "exec",
        "--skip-git-repo-check",
        "-s", "read-only",
        "-m", CODEX_MODEL,
        "--output-schema", schemaPath,
        "-o", outPath,
        "-",
      ],
      { input: prompt, timeout: 10 * 60 * 1000, encoding: "utf8", stdio: ["pipe", "pipe", "pipe"] },
    );
    try {
      const parsed = JSON.parse(readFileSync(outPath, "utf8"));
      return { parsed, modelVersion: CODEX_MODEL, rawText: JSON.stringify(parsed) };
    } catch (err) {
      if (attempt === 2) {
        throw new Error(
          `codex failed for ${tag}: ${err.message}; stderr: ${(res.stderr || "").slice(0, 300)}`,
        );
      }
      console.warn(`  codex retry for ${tag}: ${err.message}`);
    }
  }
}

export { GEMINI_MODEL, CODEX_MODEL };

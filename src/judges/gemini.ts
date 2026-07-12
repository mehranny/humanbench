import { callWithSchemaRetry, type JudgeClient, type JudgeCallOptions } from "./types";

const TYPE_MAP: Record<string, string> = {
  object: "OBJECT",
  string: "STRING",
  integer: "INTEGER",
  number: "NUMBER",
  array: "ARRAY",
  boolean: "BOOLEAN",
};

/**
 * Convert a draft-07 subset schema to Gemini's OpenAPI-style responseSchema:
 * uppercase type names, union-with-null -> nullable:true on the base type,
 * additionalProperties dropped. Returns a deep clone; does not mutate input.
 */
export function toGeminiSchema(schema: Record<string, unknown>): Record<string, unknown> {
  const walk = (node: unknown): unknown => {
    if (Array.isArray(node)) return node.map(walk);
    if (node && typeof node === "object") {
      const obj = node as Record<string, unknown>;
      const out: Record<string, unknown> = {};
      for (const [k, v] of Object.entries(obj)) {
        if (k === "additionalProperties") continue; // drop
        if (k === "type") {
          if (Array.isArray(v)) {
            const members = v as string[];
            const nonNull = members.filter((t) => t !== "null");
            if (members.includes("null")) out.nullable = true;
            const base = nonNull[0] ?? "string";
            out.type = TYPE_MAP[base] ?? base.toUpperCase();
          } else if (typeof v === "string") {
            out.type = TYPE_MAP[v] ?? v.toUpperCase();
          } else {
            out.type = v;
          }
        } else {
          out[k] = walk(v);
        }
      }
      return out;
    }
    return node;
  };
  return walk(schema) as Record<string, unknown>;
}

export interface GeminiJudgeConfig {
  apiKey?: string;
  model?: string;
  fetchImpl?: typeof fetch; // injectable for tests
  baseUrl?: string;
}

export function createGeminiClient(config: GeminiJudgeConfig = {}): JudgeClient {
  const model = config.model ?? process.env.GEMINI_MODEL ?? "gemini-3.5-flash";
  const apiKey = config.apiKey ?? process.env.GEMINI_API_KEY ?? "";
  const doFetch = config.fetchImpl ?? fetch;
  const baseUrl = config.baseUrl ?? "https://generativelanguage.googleapis.com/v1beta";

  return {
    id: "gemini",
    model,
    call(opts: JudgeCallOptions) {
      return callWithSchemaRetry(opts.schema, async () => {
        const resp = await doFetch(`${baseUrl}/models/${model}:generateContent`, {
          method: "POST",
          headers: { "Content-Type": "application/json", "x-goog-api-key": apiKey },
          body: JSON.stringify({
            systemInstruction: { parts: [{ text: opts.system }] },
            contents: [{ parts: [{ text: opts.prompt }] }],
            generationConfig: {
              maxOutputTokens: opts.maxTokens ?? 4096,
              responseMimeType: "application/json",
              responseSchema: toGeminiSchema(opts.schema),
            },
          }),
        });
        if (!resp.ok) {
          throw new Error(`gemini: HTTP ${resp.status}: ${await resp.text()}`);
        }
        const body: any = await resp.json();
        const text = body?.candidates?.[0]?.content?.parts?.[0]?.text;
        if (typeof text !== "string") throw new Error("gemini: no text part in response");
        if (typeof body.modelVersion !== "string" || body.modelVersion === "") {
          throw new Error("gemini: response missing modelVersion (O1 provenance)");
        }
        return { json: JSON.parse(text), modelVersion: body.modelVersion, raw: body };
      });
    },
  };
}

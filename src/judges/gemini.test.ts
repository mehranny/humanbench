import { describe, it, expect, vi } from "vitest";
import { createGeminiClient, toGeminiSchema } from "./gemini";
import { JudgeSchemaError } from "./types";

const schema = {
  type: "object",
  properties: {
    verdict: { type: "string" },
    note: { type: ["string", "null"] },
    count: { type: "integer" },
  },
  required: ["verdict"],
  additionalProperties: false,
} as Record<string, unknown>;

describe("toGeminiSchema", () => {
  it("uppercases type names, converts null-union to nullable, drops additionalProperties", () => {
    const out = toGeminiSchema(schema) as any;
    expect(out.type).toBe("OBJECT");
    expect("additionalProperties" in out).toBe(false);
    expect(out.properties.verdict.type).toBe("STRING");
    expect(out.properties.count.type).toBe("INTEGER");
    expect(out.properties.note.type).toBe("STRING");
    expect(out.properties.note.nullable).toBe(true);
  });
  it("does not mutate the input", () => {
    const before = JSON.stringify(schema);
    toGeminiSchema(schema);
    expect(JSON.stringify(schema)).toBe(before);
  });
});

function fakeFetch(texts: unknown[]) {
  let i = 0;
  return vi.fn(async (_url: string, _init: unknown) => ({
    ok: true,
    status: 200,
    json: async () => ({
      modelVersion: "gemini-3.5-flash",
      candidates: [{ content: { parts: [{ text: JSON.stringify(texts[i++]) }] } }],
    }),
  }));
}

describe("createGeminiClient", () => {
  it("posts to v1beta generateContent with x-goog-api-key and parses the text part", async () => {
    const fetchImpl = fakeFetch([{ verdict: "ok" }]);
    const client = createGeminiClient({ fetchImpl: fetchImpl as unknown as typeof fetch, apiKey: "K", model: "gemini-3.5-flash" });
    expect(client.id).toBe("gemini");
    const res = await client.call({ system: "S", prompt: "P", schema });
    expect(res.json).toEqual({ verdict: "ok" });
    expect(res.modelVersion).toBe("gemini-3.5-flash");
    const [url, init] = fetchImpl.mock.calls[0];
    expect(url).toContain("/v1beta/models/gemini-3.5-flash:generateContent");
    expect((init as any).headers["x-goog-api-key"]).toBe("K");
    const body = JSON.parse((init as any).body);
    expect(body.generationConfig.responseMimeType).toBe("application/json");
    expect(body.generationConfig.responseSchema.type).toBe("OBJECT");
    expect(body.systemInstruction.parts[0].text).toBe("S");
  });

  it("retries once on invalid output then succeeds", async () => {
    const fetchImpl = fakeFetch([{ bad: 1 }, { verdict: "ok" }]);
    const client = createGeminiClient({ fetchImpl: fetchImpl as unknown as typeof fetch, apiKey: "K" });
    const res = await client.call({ system: "S", prompt: "P", schema });
    expect(res.json).toEqual({ verdict: "ok" });
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });

  it("throws JudgeSchemaError when both attempts are invalid", async () => {
    const fetchImpl = fakeFetch([{ bad: 1 }, { bad: 2 }]);
    const client = createGeminiClient({ fetchImpl: fetchImpl as unknown as typeof fetch, apiKey: "K" });
    await expect(client.call({ system: "S", prompt: "P", schema })).rejects.toBeInstanceOf(JudgeSchemaError);
  });

  it("rejects a response missing modelVersion (O1 provenance)", async () => {
    const fetchImpl = vi.fn(async () => ({
      ok: true,
      status: 200,
      json: async () => ({
        // modelVersion intentionally omitted
        candidates: [{ content: { parts: [{ text: JSON.stringify({ verdict: "ok" }) }] } }],
      }),
    }));
    const client = createGeminiClient({ fetchImpl: fetchImpl as unknown as typeof fetch, apiKey: "K" });
    await expect(client.call({ system: "S", prompt: "P", schema })).rejects.toThrow(
      "gemini: response missing modelVersion (O1 provenance)",
    );
  });
});

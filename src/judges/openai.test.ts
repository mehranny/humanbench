import { describe, it, expect, vi } from "vitest";
import { createOpenAiClient, toOpenAiStrict } from "./openai";
import { JudgeSchemaError } from "./types";

const schema = {
  type: "object",
  properties: {
    verdict: { type: "string" },
    note: { type: ["string", "null"] },
  },
  required: ["verdict"],
} as Record<string, unknown>;

describe("toOpenAiStrict", () => {
  it("appends every property to required and stamps additionalProperties:false", () => {
    const out = toOpenAiStrict(schema) as any;
    expect(new Set(out.required)).toEqual(new Set(["verdict", "note"]));
    expect(out.additionalProperties).toBe(false);
  });
  it("does not mutate the input schema", () => {
    const before = JSON.stringify(schema);
    toOpenAiStrict(schema);
    expect(JSON.stringify(schema)).toBe(before);
  });
  it("recurses into nested object properties", () => {
    const nested = {
      type: "object",
      properties: { inner: { type: "object", properties: { a: { type: "string" } } } },
    } as Record<string, unknown>;
    const out = toOpenAiStrict(nested) as any;
    expect(out.properties.inner.required).toEqual(["a"]);
    expect(out.properties.inner.additionalProperties).toBe(false);
  });
});

function fakeSdk(contents: unknown[]) {
  let i = 0;
  const create = vi.fn(async (_body: Record<string, unknown>) => ({
    model: "gpt-5.6-2026",
    choices: [{ message: { content: JSON.stringify(contents[i++]) } }],
  }));
  return { chat: { completions: { create } } };
}

describe("createOpenAiClient", () => {
  it("sends strict json_schema and parses the message content", async () => {
    const sdk = fakeSdk([{ verdict: "ok" }]);
    const client = createOpenAiClient({ sdk, model: "gpt-5.6" });
    expect(client.id).toBe("gpt");
    const res = await client.call({ system: "S", prompt: "P", schema });
    expect(res.json).toEqual({ verdict: "ok" });
    expect(res.modelVersion).toBe("gpt-5.6-2026");
    const body = sdk.chat.completions.create.mock.calls[0][0] as Record<string, any>;
    expect(body.response_format.type).toBe("json_schema");
    expect(body.response_format.json_schema.strict).toBe(true);
    expect(new Set(body.response_format.json_schema.schema.required)).toEqual(
      new Set(["verdict", "note"]),
    );
    // Reasoning models (incl. the default gpt-5.6 pin) reject the deprecated max_tokens with a 400.
    expect(body.max_completion_tokens).toBe(4096);
    expect(body.max_tokens).toBeUndefined();
  });

  it("retries once on invalid output then succeeds", async () => {
    const sdk = fakeSdk([{ bad: 1 }, { verdict: "ok" }]);
    const client = createOpenAiClient({ sdk });
    const res = await client.call({ system: "S", prompt: "P", schema });
    expect(res.json).toEqual({ verdict: "ok" });
    expect(sdk.chat.completions.create).toHaveBeenCalledTimes(2);
  });

  it("throws JudgeSchemaError when both attempts are invalid", async () => {
    const sdk = fakeSdk([{ bad: 1 }, { bad: 2 }]);
    const client = createOpenAiClient({ sdk });
    await expect(client.call({ system: "S", prompt: "P", schema })).rejects.toBeInstanceOf(JudgeSchemaError);
  });
});

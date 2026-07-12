import { describe, it, expect, vi } from "vitest";
import { createAnthropicClient } from "./anthropic";
import { JudgeSchemaError } from "./types";

const schema = {
  type: "object",
  properties: { verdict: { type: "string" } },
  required: ["verdict"],
  additionalProperties: false,
} as Record<string, unknown>;

function fakeSdk(inputs: unknown[]) {
  let i = 0;
  const create = vi.fn(async (_body: Record<string, unknown>) => ({
    model: "claude-opus-4-8-20260101",
    content: [{ type: "tool_use", name: "structured_output", input: inputs[i++] }],
  }));
  return { messages: { create } };
}

describe("createAnthropicClient", () => {
  it("forces the structured_output tool with the caller schema and returns parsed input", async () => {
    const sdk = fakeSdk([{ verdict: "ok" }]);
    const client = createAnthropicClient({ sdk, model: "claude-opus-4-8" });
    expect(client.id).toBe("claude");
    const res = await client.call({ system: "S", prompt: "P", schema });
    expect(res.json).toEqual({ verdict: "ok" });
    expect(res.modelVersion).toBe("claude-opus-4-8-20260101");
    const body = sdk.messages.create.mock.calls[0][0] as Record<string, any>;
    expect(body.tool_choice).toEqual({ type: "tool", name: "structured_output" });
    expect(body.tools[0].name).toBe("structured_output");
    expect(body.tools[0].input_schema).toBe(schema);
    expect(body.max_tokens).toBe(4096);
    expect(body.system).toBe("S");
  });

  it("retries once on invalid output then succeeds", async () => {
    const sdk = fakeSdk([{ nope: 1 }, { verdict: "ok" }]);
    const client = createAnthropicClient({ sdk });
    const res = await client.call({ system: "S", prompt: "P", schema });
    expect(res.json).toEqual({ verdict: "ok" });
    expect(sdk.messages.create).toHaveBeenCalledTimes(2);
  });

  it("throws JudgeSchemaError when both attempts are invalid", async () => {
    const sdk = fakeSdk([{ nope: 1 }, { nope: 2 }]);
    const client = createAnthropicClient({ sdk });
    await expect(client.call({ system: "S", prompt: "P", schema })).rejects.toBeInstanceOf(JudgeSchemaError);
  });
});

import OpenAI from "openai";
import { callWithSchemaRetry, type JudgeClient, type JudgeCallOptions } from "./types";

interface OpenAiSdkLike {
  chat: { completions: { create: (body: Record<string, unknown>) => Promise<any> } };
}

export interface OpenAiJudgeConfig {
  apiKey?: string;
  model?: string;
  sdk?: OpenAiSdkLike; // injectable for tests
}

/**
 * OpenAI strict structured output requires every object to set additionalProperties:false
 * and to list EVERY property in `required` (optionality is expressed via type unions like
 * ["string","null"], not by omission). Returns a deep clone; does not mutate input.
 */
export function toOpenAiStrict(schema: Record<string, unknown>): Record<string, unknown> {
  const walk = (node: unknown): unknown => {
    if (Array.isArray(node)) return node.map(walk);
    if (node && typeof node === "object") {
      const obj = node as Record<string, unknown>;
      const out: Record<string, unknown> = {};
      for (const [k, v] of Object.entries(obj)) out[k] = walk(v);
      const isObject =
        out.type === "object" ||
        (Array.isArray(out.type) && (out.type as unknown[]).includes("object")) ||
        "properties" in out;
      if (isObject && out.properties && typeof out.properties === "object") {
        const propNames = Object.keys(out.properties as Record<string, unknown>);
        const required = new Set<string>(Array.isArray(out.required) ? (out.required as string[]) : []);
        for (const p of propNames) required.add(p);
        out.required = [...required];
        out.additionalProperties = false;
      }
      return out;
    }
    return node;
  };
  return walk(schema) as Record<string, unknown>;
}

export function createOpenAiClient(config: OpenAiJudgeConfig = {}): JudgeClient {
  const model = config.model ?? process.env.OPENAI_MODEL ?? "gpt-5.6";
  const sdk: OpenAiSdkLike =
    config.sdk ??
    (new OpenAI({ apiKey: config.apiKey ?? process.env.OPENAI_API_KEY }) as unknown as OpenAiSdkLike);

  return {
    id: "gpt",
    model,
    call(opts: JudgeCallOptions) {
      return callWithSchemaRetry(opts.schema, async () => {
        const resp = await sdk.chat.completions.create({
          model,
          // Reasoning models (incl. the default gpt-5.6 pin) reject the deprecated
          // max_tokens with a 400; max_completion_tokens is the accepted replacement.
          max_completion_tokens: opts.maxTokens ?? 4096,
          messages: [
            { role: "system", content: opts.system },
            { role: "user", content: opts.prompt },
          ],
          response_format: {
            type: "json_schema",
            json_schema: {
              name: "structured_output",
              strict: true,
              schema: toOpenAiStrict(opts.schema),
            },
          },
        });
        const content = resp.choices?.[0]?.message?.content;
        if (typeof content !== "string") throw new Error("openai: no message content in response");
        return { json: JSON.parse(content), modelVersion: resp.model, raw: resp };
      });
    },
  };
}

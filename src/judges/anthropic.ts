import Anthropic from "@anthropic-ai/sdk";
import { callWithSchemaRetry, type JudgeClient, type JudgeCallOptions } from "./types";

interface AnthropicSdkLike {
  messages: { create: (body: Record<string, unknown>) => Promise<any> };
}

export interface AnthropicJudgeConfig {
  apiKey?: string;
  model?: string;
  sdk?: AnthropicSdkLike; // injectable for tests
}

export function createAnthropicClient(config: AnthropicJudgeConfig = {}): JudgeClient {
  const model = config.model ?? process.env.ANTHROPIC_MODEL ?? "claude-opus-4-8";
  const sdk: AnthropicSdkLike =
    config.sdk ??
    (new Anthropic({ apiKey: config.apiKey ?? process.env.ANTHROPIC_API_KEY }) as unknown as AnthropicSdkLike);

  return {
    id: "claude",
    model,
    call(opts: JudgeCallOptions) {
      return callWithSchemaRetry(opts.schema, async () => {
        const resp = await sdk.messages.create({
          model,
          max_tokens: opts.maxTokens ?? 4096,
          system: opts.system,
          tools: [
            {
              name: "structured_output",
              description: "Return the answer as JSON matching the provided schema.",
              input_schema: opts.schema,
            },
          ],
          tool_choice: { type: "tool", name: "structured_output" },
          messages: [{ role: "user", content: opts.prompt }],
        });
        const block = (resp.content as any[]).find((b) => b.type === "tool_use");
        if (!block) throw new Error("anthropic: no tool_use block in response");
        return { json: block.input, modelVersion: resp.model, raw: resp };
      });
    },
  };
}

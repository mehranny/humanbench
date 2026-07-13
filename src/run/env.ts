import dotenv from "dotenv";
import { createAnthropicClient } from "../judges/anthropic";
import { createOpenAiClient } from "../judges/openai";
import { createGeminiClient } from "../judges/gemini";
import type { JudgeClient } from "../judges/types";

export type EnvSource = Record<string, string | undefined>;

export interface BenchConfig {
  anthropicKey?: string;
  openaiKey?: string;
  geminiKey?: string;
  githubToken?: string;
  xBearerToken?: string;
  models: { anthropic: string; openai: string; gemini: string };
}

/** Empty strings (the .env.example placeholders) count as unset. */
function nonEmpty(value: string | undefined): string | undefined {
  return value && value.length > 0 ? value : undefined;
}

/**
 * Load configuration. With no argument this reads the real environment: it calls dotenv.config()
 * (dotenv/config semantics) and reads process.env. With a `source` argument (even {}) it reads ONLY
 * that object and never touches process.env or a .env file — tests always pass a source so no real
 * secret is ever read in a test.
 */
export function loadEnv(source?: EnvSource): BenchConfig {
  let src: EnvSource;
  if (source === undefined) {
    dotenv.config();
    src = process.env;
  } else {
    src = source;
  }
  return {
    anthropicKey: nonEmpty(src.ANTHROPIC_API_KEY),
    openaiKey: nonEmpty(src.OPENAI_API_KEY),
    geminiKey: nonEmpty(src.GEMINI_API_KEY),
    githubToken: nonEmpty(src.GITHUB_TOKEN),
    xBearerToken: nonEmpty(src.X_BEARER_TOKEN),
    models: {
      anthropic: nonEmpty(src.ANTHROPIC_MODEL) ?? "claude-opus-4-8",
      openai: nonEmpty(src.OPENAI_MODEL) ?? "gpt-5.6",
      gemini: nonEmpty(src.GEMINI_MODEL) ?? "gemini-3.5-flash",
    },
  };
}

/**
 * Build the three pinned judge clients. Throws an Error naming every missing key so the caller can
 * tell the user exactly which env var to set. Constructing a client does no network I/O.
 */
export function requireJudges(config: BenchConfig): JudgeClient[] {
  const missing: string[] = [];
  if (!config.anthropicKey) missing.push("ANTHROPIC_API_KEY");
  if (!config.openaiKey) missing.push("OPENAI_API_KEY");
  if (!config.geminiKey) missing.push("GEMINI_API_KEY");
  if (missing.length > 0) {
    throw new Error(`missing required judge API keys: ${missing.join(", ")}`);
  }
  return [
    createAnthropicClient({ apiKey: config.anthropicKey, model: config.models.anthropic }),
    createOpenAiClient({ apiKey: config.openaiKey, model: config.models.openai }),
    createGeminiClient({ apiKey: config.geminiKey, model: config.models.gemini }),
  ];
}

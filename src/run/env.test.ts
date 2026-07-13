import { describe, it, expect } from "vitest";
import { loadEnv, requireJudges, type BenchConfig } from "./env";

describe("loadEnv (injected source, never reads real .env)", () => {
  it("parses keys and model pins from the source object", () => {
    const config = loadEnv({
      ANTHROPIC_API_KEY: "a-key",
      OPENAI_API_KEY: "o-key",
      GEMINI_API_KEY: "g-key",
      GITHUB_TOKEN: "gh-token",
      X_BEARER_TOKEN: "x-token",
      ANTHROPIC_MODEL: "claude-x",
      OPENAI_MODEL: "gpt-x",
      GEMINI_MODEL: "gemini-x",
    });
    expect(config.anthropicKey).toBe("a-key");
    expect(config.openaiKey).toBe("o-key");
    expect(config.geminiKey).toBe("g-key");
    expect(config.githubToken).toBe("gh-token");
    expect(config.xBearerToken).toBe("x-token");
    expect(config.models).toEqual({ anthropic: "claude-x", openai: "gpt-x", gemini: "gemini-x" });
  });

  it("treats empty strings as unset and applies the .env.example model defaults", () => {
    const config = loadEnv({ ANTHROPIC_API_KEY: "", OPENAI_API_KEY: "", GEMINI_API_KEY: "" });
    expect(config.anthropicKey).toBeUndefined();
    expect(config.openaiKey).toBeUndefined();
    expect(config.geminiKey).toBeUndefined();
    expect(config.githubToken).toBeUndefined();
    expect(config.models).toEqual({
      anthropic: "claude-opus-4-8",
      openai: "gpt-5.6",
      gemini: "gemini-3.5-flash",
    });
  });
});

describe("requireJudges", () => {
  it("throws listing every missing key", () => {
    const config: BenchConfig = {
      models: { anthropic: "a", openai: "o", gemini: "g" },
    };
    expect(() => requireJudges(config)).toThrow(/ANTHROPIC_API_KEY/);
    expect(() => requireJudges(config)).toThrow(/OPENAI_API_KEY/);
    expect(() => requireJudges(config)).toThrow(/GEMINI_API_KEY/);
  });

  it("builds the three pinned clients when all keys are present", () => {
    const config: BenchConfig = {
      anthropicKey: "a",
      openaiKey: "o",
      geminiKey: "g",
      models: { anthropic: "claude-x", openai: "gpt-x", gemini: "gemini-x" },
    };
    const judges = requireJudges(config);
    expect(judges.map((j) => j.id)).toEqual(["claude", "gpt", "gemini"]);
    expect(judges.map((j) => j.model)).toEqual(["claude-x", "gpt-x", "gemini-x"]);
  });
});

import { describe, it, expect } from "vitest";
import { createClaudeCliClient, type ClaudeExec } from "./claudeCli";
import { SCORER_SCHEMA } from "../grading/gradeCell";

/** A mock exec that returns a queued list of envelopes, one per call, and records its args. */
function queuedExec(envelopes: { stdout: string; exitCode?: number }[]): {
  exec: ClaudeExec;
  calls: { args: string[]; input: string }[];
} {
  const calls: { args: string[]; input: string }[] = [];
  let i = 0;
  const exec: ClaudeExec = async (args, input) => {
    calls.push({ args, input });
    const e = envelopes[Math.min(i, envelopes.length - 1)];
    i += 1;
    return { stdout: e.stdout, exitCode: e.exitCode ?? 0 };
  };
  return { exec, calls };
}

function envelope(resultText: string, model = "claude-test-3"): string {
  return JSON.stringify({
    type: "result",
    subtype: "success",
    result: resultText,
    modelUsage: { [model]: { inputTokens: 1, outputTokens: 1 } },
  });
}

const VALID = JSON.stringify({ score: "3", citations: [{ line: 1, quote: "x" }], justification: "j" });

describe("createClaudeCliClient", () => {
  it("has id 'claude' and the pinned model, and never spawns during construction", () => {
    const client = createClaudeCliClient({ model: "claude-opus-4-8", exec: async () => ({ stdout: "", exitCode: 0 }) });
    expect(client.id).toBe("claude");
    expect(client.model).toBe("claude-opus-4-8");
  });

  it("parses the envelope result text, embeds the schema in the prompt, and records the envelope model", async () => {
    const { exec, calls } = queuedExec([{ stdout: envelope(VALID) }]);
    const client = createClaudeCliClient({ model: "claude-opus-4-8", exec });
    const resp = await client.call({ system: "SYS", prompt: "USER PROMPT", schema: SCORER_SCHEMA });
    expect(resp.json).toEqual({ score: "3", citations: [{ line: 1, quote: "x" }], justification: "j" });
    expect(resp.modelVersion).toBe("claude-test-3");
    // system goes to --system-prompt; schema text + user prompt go to stdin.
    expect(calls[0].args).toContain("--system-prompt");
    expect(calls[0].args[calls[0].args.indexOf("--system-prompt") + 1]).toBe("SYS");
    expect(calls[0].args).toContain("--output-format");
    expect(calls[0].input).toContain("USER PROMPT");
    expect(calls[0].input).toContain("\"required\""); // the JSON schema is embedded verbatim
  });

  it("strips a markdown code fence around the JSON before parsing", async () => {
    const fenced = "```json\n" + VALID + "\n```";
    const { exec } = queuedExec([{ stdout: envelope(fenced) }]);
    const client = createClaudeCliClient({ exec });
    const resp = await client.call({ system: "SYS", prompt: "P", schema: SCORER_SCHEMA });
    expect(resp.json).toEqual({ score: "3", citations: [{ line: 1, quote: "x" }], justification: "j" });
  });

  it("re-asks exactly once on a schema violation, then succeeds", async () => {
    const bad = JSON.stringify({ score: 9, citations: [], justification: "out of range" });
    const { exec, calls } = queuedExec([{ stdout: envelope(bad) }, { stdout: envelope(VALID) }]);
    const client = createClaudeCliClient({ exec });
    const resp = await client.call({ system: "SYS", prompt: "P", schema: SCORER_SCHEMA });
    expect(resp.json).toEqual({ score: "3", citations: [{ line: 1, quote: "x" }], justification: "j" });
    expect(calls).toHaveLength(2); // one re-ask
  });

  it("falls back to opts.model when the envelope has no modelUsage field", async () => {
    const env = JSON.stringify({ type: "result", subtype: "success", result: VALID });
    const { exec } = queuedExec([{ stdout: env }]);
    const client = createClaudeCliClient({ model: "claude-pinned", exec });
    const resp = await client.call({ system: "SYS", prompt: "P", schema: SCORER_SCHEMA });
    expect(resp.modelVersion).toBe("claude-pinned");
  });

  it("throws (no retry) on a non-zero exit code", async () => {
    const { exec, calls } = queuedExec([{ stdout: "boom", exitCode: 1 }]);
    const client = createClaudeCliClient({ exec });
    await expect(client.call({ system: "SYS", prompt: "P", schema: SCORER_SCHEMA })).rejects.toThrow(/exit/i);
    expect(calls).toHaveLength(1);
  });

  it("throws a clear error (no retry) when the envelope reports is_error, before attempting JSON parse", async () => {
    const errEnvelope = JSON.stringify({
      type: "result",
      subtype: "error_max_turns",
      is_error: true,
      result: "hit the max turns limit",
    });
    const { exec, calls } = queuedExec([{ stdout: errEnvelope, exitCode: 0 }]);
    const client = createClaudeCliClient({ exec });
    await expect(client.call({ system: "SYS", prompt: "P", schema: SCORER_SCHEMA })).rejects.toThrow(
      "claude CLI reported an error: hit the max turns limit",
    );
    expect(calls).toHaveLength(1);
  });

  it("strips a code fence preceded by preamble text before parsing", async () => {
    const fenced = "Here is the result:\n```json\n" + VALID + "\n```";
    const { exec } = queuedExec([{ stdout: envelope(fenced) }]);
    const client = createClaudeCliClient({ exec });
    const resp = await client.call({ system: "SYS", prompt: "P", schema: SCORER_SCHEMA });
    expect(resp.json).toEqual({ score: "3", citations: [{ line: 1, quote: "x" }], justification: "j" });
  });

  it("falls back to slicing the outermost braces when the text has a leading sentence and no fence", async () => {
    const bareWithPreamble = "Sure, here you go: " + VALID;
    const { exec } = queuedExec([{ stdout: envelope(bareWithPreamble) }]);
    const client = createClaudeCliClient({ exec });
    const resp = await client.call({ system: "SYS", prompt: "P", schema: SCORER_SCHEMA });
    expect(resp.json).toEqual({ score: "3", citations: [{ line: 1, quote: "x" }], justification: "j" });
  });

  it("uses the first key of modelUsage when multiple keys are present (insertion-order assumption)", async () => {
    const env = JSON.stringify({
      type: "result",
      subtype: "success",
      result: VALID,
      modelUsage: {
        "claude-first-model": { inputTokens: 1, outputTokens: 1 },
        "claude-second-model": { inputTokens: 2, outputTokens: 2 },
      },
    });
    const { exec } = queuedExec([{ stdout: env }]);
    const client = createClaudeCliClient({ exec });
    const resp = await client.call({ system: "SYS", prompt: "P", schema: SCORER_SCHEMA });
    expect(resp.modelVersion).toBe("claude-first-model");
  });
});

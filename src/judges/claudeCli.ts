import { spawn } from "node:child_process";
import { callWithSchemaRetry, JudgeSchemaError, type JudgeClient, type JudgeCallOptions, type JudgeResponse } from "./types";

/** Injectable process runner: run `claude` with args, feed `input` on stdin, resolve stdout+exit. */
export type ClaudeExec = (args: string[], input: string) => Promise<{ stdout: string; exitCode: number }>;

export interface CreateClaudeCliOptions {
  model?: string;
  exec?: ClaudeExec;
  /** Extra CLI flags (e.g. tool restrictions) appended after the fixed args. */
  extraArgs?: string[];
}

/** Default runner: spawn the local `claude` binary. NEVER used in tests (they inject `exec`). */
const defaultExec: ClaudeExec = (args, input) =>
  new Promise((resolve, reject) => {
    const child = spawn("claude", args, { stdio: ["pipe", "pipe", "pipe"] });
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (d) => (stdout += d.toString()));
    child.stderr.on("data", (d) => (stderr += d.toString()));
    child.on("error", reject);
    child.on("close", (code) => resolve({ stdout: stdout || stderr, exitCode: code ?? 1 }));
    child.stdin.write(input);
    child.stdin.end();
  });

/**
 * Extract JSON text from a model response that may include prose around it. Finds the FIRST markdown
 * code fence anywhere in the text (not only a leading one — models sometimes prepend a sentence like
 * "Here is the result:" before ```json) and returns its contents. If no fence exists at all, falls
 * back to slicing from the first "{" to the last "}" (handles a bare JSON object preceded by a leading
 * sentence with no fence).
 */
function stripFences(text: string): string {
  const t = text.trim();
  const fence = "`".repeat(3);
  const fenceStart = t.indexOf(fence);
  if (fenceStart >= 0) {
    const afterFenceMarker = t.slice(fenceStart + fence.length);
    const afterFirstLine = afterFenceMarker.slice(afterFenceMarker.indexOf("\n") + 1);
    const end = afterFirstLine.lastIndexOf(fence);
    return (end >= 0 ? afterFirstLine.slice(0, end) : afterFirstLine).trim();
  }
  const braceStart = t.indexOf("{");
  const braceEnd = t.lastIndexOf("}");
  if (braceStart >= 0 && braceEnd > braceStart) {
    return t.slice(braceStart, braceEnd + 1).trim();
  }
  return t;
}

/**
 * Judge adapter over the local `claude` CLI in headless JSON mode. The system channel is passed via
 * --system-prompt; the caller's schema is embedded in the user prompt with a strict "JSON only"
 * instruction (claude -p is a general agent, so we constrain the output shape in the prompt and
 * strip any code fence before parsing). modelVersion is read from the envelope's `modelUsage` map
 * (a live CLI probe on 2026-07-12, confirmed with `claude --version` 2.1.207, showed the envelope has
 * NO top-level `model` field — instead a `modelUsage` object keyed by the model id actually used,
 * e.g. {"claude-sonnet-5": {...}}); we take that key, else fall back to the pinned opts.model, else
 * "claude-cli". Validation + the single re-ask are delegated to callWithSchemaRetry. This adapter is
 * additive: the OSS anthropic API client is untouched.
 */
export function createClaudeCliClient(opts: CreateClaudeCliOptions = {}): JudgeClient {
  const model = opts.model ?? "claude-cli";
  const exec = opts.exec ?? defaultExec;

  return {
    id: "claude",
    model,
    call(callOpts: JudgeCallOptions): Promise<JudgeResponse> {
      return callWithSchemaRetry(callOpts.schema, async () => {
        const userPrompt = [
          callOpts.prompt,
          "Respond with ONLY the JSON object matching this JSON Schema — no prose, no code fence:",
          JSON.stringify(callOpts.schema),
        ].join("\n\n");
        const args = [
          "-p",
          "--output-format",
          "json",
          "--model",
          model,
          "--system-prompt",
          callOpts.system,
          ...(opts.extraArgs ?? []),
        ];
        const { stdout, exitCode } = await exec(args, userPrompt);
        if (exitCode !== 0) {
          throw new Error(`claude CLI exited ${exitCode}: ${stdout.slice(0, 500)}`);
        }
        const envelope = JSON.parse(stdout) as {
          result?: unknown;
          modelUsage?: Record<string, unknown>;
          is_error?: unknown;
          subtype?: unknown;
        };
        if (envelope.is_error) {
          const text = typeof envelope.result === "string" ? envelope.result : String(envelope.subtype);
          throw new Error(`claude CLI reported an error: ${text}`);
        }
        const text = envelope.result;
        if (typeof text !== "string") {
          throw new Error("claude CLI: envelope has no string `result` field");
        }
        // modelUsage is a plain object keyed by model id; we assume the first key (in JS object
        // insertion order) reflects the primary/first model used for this call. Multi-key maps have
        // only been observed with a single key in practice, but if the CLI ever reports usage split
        // across multiple models (e.g. a fallback mid-call), this takes the first one recorded.
        const usedModelKeys =
          envelope.modelUsage && typeof envelope.modelUsage === "object" ? Object.keys(envelope.modelUsage) : [];
        const modelVersion = usedModelKeys.length > 0 ? usedModelKeys[0] : model;
        let parsed: unknown;
        try {
          parsed = JSON.parse(stripFences(text));
        } catch (err) {
          // A chatty/malformed reply is a schema-class failure: surface it as
          // JudgeSchemaError so callWithSchemaRetry's one re-ask engages
          // (mirrors the codex adapter's outfile-retry semantics).
          throw new JudgeSchemaError(
            `claude CLI reply was not parseable JSON: ${err instanceof Error ? err.message : String(err)}`,
            [],
          );
        }
        return { json: parsed, modelVersion, raw: envelope };
      });
    },
  };
}

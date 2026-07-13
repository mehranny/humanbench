# HumanBench v2 — Live-Run Machinery (CLI judge adapters + v1-corpus loader + checkpointed orchestration) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Ship the machinery for ONE real HumanBench v2 grading run over the committed v1 dossier corpus, using this machine's local `claude` and `codex` CLIs as the Claude/GPT judges and the existing Gemini API client as the third — with checkpoint/resume so a run that dies (session limit, 429, crash) can be re-invoked and skips every cell it already graded, and with the honesty invariant (traps never in the published index) preserved.

**Architecture:** Three additive judge adapters that satisfy the committed `JudgeClient` contract (`src/judges/claudeCli.ts`, `src/judges/codexCli.ts`; Gemini reused as-is via `src/judges/gemini.ts`). A pure v1-corpus loader (`src/run/liveCells.ts`) turns the already-blinded `data/dossiers/*.md` + `data/dossier-key.json` into gradable inputs. A checkpointed orchestrator (`src/run/live.ts`, `runLive`) grades v1 subjects × E1–E8 plus trap fixtures, skipping any cell already archived, then — only on a complete run — evaluates traps, runs the framing audit, and writes the fused judge-quality report. A thin `scripts/run-live.mjs` wires the real CLIs/API. Shared pieces (the publish guard, the rubric-text loader) are factored out of the existing `bench.ts`/`run-bench.mjs` rather than duplicated.

**Tech Stack:** Node + TypeScript (ESM, `moduleResolution: Bundler`), vitest (`src/**/*.test.ts`), `tsx` for scripts. No new npm dependencies (uses `node:child_process`, `node:fs`, `node:os`, `node:path`). The two co-model CLIs (`claude`, `codex`) are external binaries invoked via injectable `exec` seams.

## Global Constraints

Copied verbatim from the architect's locked decisions. Every task's requirements implicitly include these.

- **The ACTUAL live execution is run by the controller** after this plan is built and reviewed. This plan ships **machinery only** — no task runs a real `claude`/`codex`/Gemini call.
- **No `Date.now()` / no wall-clock in library code.** Determinism is seeded; `--seed` is required. Scripts may display wall time; libraries may not read the clock. `runLive` needs no clock at all (the corpus is pre-built).
- **No live CLI/API calls in tests.** Every `exec` seam and `fs` seam is injected and mocked in tests; adapters MUST NOT spawn a real process in any test.
- **`modelVersion` recorded on every judge call, always** (O1). Claude adapter records the envelope's model field (fallback `opts.model ?? "claude-cli"`); Codex adapter records the pinned model id; Gemini records the API `modelVersion`.
- **Traps NEVER appear in the published index.** Real records archive under `<out>/grading/`; trap records archive under `<out>/traps-internal/grading/`. `writeGradingIndex` runs over real records only, guarded by the **exported** publish guard (reuse `bench.ts`'s guard — do not duplicate the logic).
- **`"na"` is never rendered as `0`.** Scores are `1 | 2 | 3 | 4 | 5 | "na"` throughout (inherited from the committed engine).
- **The OSS default API clients (`src/judges/anthropic.ts`, `openai.ts`, `gemini.ts`) stay UNTOUCHED.** These CLI adapters are additive; they do not modify or replace the API clients.
- **Conventional commits, each ending with** `Co-Authored-By: Claude Fable 5 <noreply@anthropic.com>`. **Do not push.**

**Repo state at start:** `/Users/mhranj/dev/humanbench`, branch off `main` tip `c1b00f6` ("merge: v2 OSS surface … 203 tests green"). Branch first:

```bash
cd /Users/mhranj/dev/humanbench && git switch -c v2-live-run main
```

Internal TS imports are **extensionless** (`from "./types"`, `from "../grading/types"`); follow that inside `src/`. `.mjs` scripts import TS libs **with explicit `.ts` extensions** (existing pattern, e.g. `scripts/run-bench.mjs`: `from "../src/run/bench.ts"`); follow that in the new script. `npm test` = `vitest run`; `npm run typecheck` = `tsc --noEmit`.

**Committed facts this plan builds on (already read from source — do not re-derive):**

- `src/judges/types.ts` — `JudgeClient {id, model, call(opts): Promise<JudgeResponse>}`; `JudgeCallOptions {system, prompt, schema, maxTokens?}`; `JudgeResponse {json, modelVersion, raw}`; `validateAgainstSchema(json, schema)` (throws `JudgeSchemaError`); `callWithSchemaRetry(schema, attempt)` — runs `attempt`, validates, and on `JudgeSchemaError` re-runs `attempt` **exactly once** (this IS the "one re-ask"); non-schema errors propagate immediately without retry.
- `src/judges/gemini.ts` — `createGeminiClient({apiKey?, model?, fetchImpl?, baseUrl?}): JudgeClient` (id `"gemini"`). Reused unchanged as the third judge.
- `src/grading/gradeCell.ts` — `gradeCell(opts: {cell: CellRef, dossierLines: string[], judges: JudgeClient[], cellIndex: number, seed: number, sampleRate: number, rubricElementText: string}): Promise<CellRecord>`. Exports `SCORER_SYSTEM`, `SCORER_SCHEMA`, `buildScorerPrompt`. `numberedDossier` prepends `"N: "` ONLY to lines not already matching `/^\d+[.:]\s/` — v1 evidence lines start with `"1. "` so they pass through unchanged and citations reference them by their own numbers.
- `src/grading/archive.ts` — `writeCellRecord(record, dir): string` writes `dir/grading/<subjectId>/<element>.json`; `writeGradingIndex(records, dir): string` writes `dir/grading/index.json`; `interface GradingIndex`.
- `src/run/bench.ts` — exports `ELEMENTS = ["E1".."E8"]`, `makeDryRunJudge(id)`, `makeVariedDryRunJudge(id)` (deterministic judges that produce real score spread and line-1 citations), `runBench`. The **live run bypasses `runBench` entirely** (`runBench`'s harvest path is for the OSS live-harvest flow; this plan grades the pre-built v1 corpus). The publish guard currently lives inline in `runBench` (step 6 loop) — Task 4 extracts it.
- `src/traps/evaluate.ts` — `evaluateTraps(inputs: {trap: TrapDossier; records: CellRecord[]}[], judgeIds: string[], threshold: number): TrapReport`; `PREREGISTERED_CATCH_THRESHOLD = 0.6`.
- `src/traps/types.ts` — `TrapDossier {trapId, kind, dossierLines, expectations: {element, maxScore, orNa, mustCiteLines?}[], rationale}`. Committed fixtures: `data/traps/trap-fabricated-specifics.json`, `trap-halo-bait.json`, `trap-unsupported-causal.json` (all `trapId` prefixed `trap-`).
- `src/audit/framing.ts` — `framingAudit({cells: FramingCellInput[], judges, seed, sampleFraction}): Promise<FramingReport>`; `FramingCellInput {cell: CellRef, dossierLines: string[], rubricElementText: string}`. Measurement-only: scores are read for the delta metric and discarded, never archived.
- `src/metrics/judgequality.ts` — `pairOverturnAudit(records): PairReport`; `judgeQualitySummary(trapReport, framingReport, pairReport): JudgeQualitySummary`.
- v1 corpus shape (`data/dossiers/subject-01.md` … `subject-13.md`): a `# Dossier: subject-NN` title, a `## Evidence …` section whose lines are numbered `1. (OBSERVED|STATED|THIRD_PARTY, H|M|L, DATE) [E#] …`, then a `## Telemetry …` section of `- channel: …` bullets. **Only the numbered Evidence lines are gradable dossier lines** — the Telemetry bullets are Track-C signals, not line-citable evidence, and are excluded. `data/dossier-key.json` has an `orderings` object plus `subject-NN → RealName` entries (e.g. `"subject-01": "Radford"`, `"subject-13": "__synthetic_baseline__"`). The v1 dossiers are ALREADY blinded (placeholders `[SUBJECT]`, `[LAB]`; blind ids `subject-01`…`subject-13`); this plan does NOT re-blind — the dossier's own `subject-NN` is the grading id, the real name from the key is kept out of every prompt and only written to `grading/dossier-key.json`.
- CLI tooling contract (verified in `codex-gemini-tooling.md` + `scripts/judge-codex.mjs`): `codex exec -C <dir> -s read-only --ephemeral --skip-git-repo-check -m <model> --output-schema <schemafile> -o <outfile> <prompt>`; the system channel is an `AGENTS.md` in `<dir>`; `-o` captures only the final JSON message; OpenAI strict structured output needs `additionalProperties: false` on every object node in the schema. `claude -p --output-format json` prints a single JSON result envelope; `--system-prompt <text>` sets the system channel, `--model <id>` pins the model, the user prompt arrives on stdin.

**Deviations from the locked task list (with reasons):**

1. **Trap checkpoint records live under `<out>/traps-internal/grading/<trapId>/<element>.json`, not `<out>/grading/<trapId>/…`.** The locked text says "`<out>/grading/<blindId-or-trapId>/<element>.json`", but writing trap records into the published `grading/` tree would put `trap-*` record files in the same directory a naive publisher exposes — violating the honesty invariant that `bench.ts` protects by separating traps into `traps-internal/`. The checkpoint check simply looks in the correct base dir per cell type (real → `outDir`, trap → `outDir/traps-internal`), reusing `writeCellRecord`'s exact path convention. Behavior the architect asked for (resume-skip on an already-archived cell) is fully preserved.
2. **`runLive` takes the corpus and traps as injected arrays (`liveCells`, `trapDossiers`), not a directory path.** The loader (`loadLiveCells`, Task 3) reads disk; `runLive` (Task 5) stays fs-pure over its inputs so the integration test drives it with in-memory fixtures and no corpus files. The `.mjs` wrapper composes loader → `runLive`.
3. **The rubric-text parser is factored into `src/run/rubric.ts` and reused by both `run-bench.mjs` and `run-live.mjs`.** The locked decision said "reuse whatever bench.ts does; if bench hardcodes elements, factor the shared table out." `bench.ts` exports the `ELEMENTS` list (reused directly); the rubric-TEXT split currently lives only inside `scripts/run-bench.mjs`, so Task 4 lifts it into a tested module rather than copy-pasting it into the live script (DRY).

---

## File Structure

- `src/judges/claudeCli.ts` — `createClaudeCliClient` (id `"claude"`), local `claude -p` adapter (Task 1).
- `src/judges/codexCli.ts` — `createCodexCliClient` (id `"gpt"`), local `codex exec` adapter (Task 2).
- `src/run/liveCells.ts` — v1-corpus loader → `LiveCell[]` (Task 3).
- `src/run/rubric.ts` — rubric-text parser shared by both run scripts (Task 4).
- `src/run/bench.ts` — MODIFY: extract + export `assertNoTrapInPublishedIndex` (Task 4).
- `scripts/run-bench.mjs` — MODIFY: import the shared rubric parser (Task 4).
- `src/run/live.ts` — `runLive` checkpointed orchestration (Task 5).
- `scripts/run-live.mjs` — CLI wrapper wiring the real CLIs + Gemini API (Task 5).
- Colocated `*.test.ts` for each new `src/**` module; the checkpoint integration test is `src/run/live.test.ts` (Tasks 5–6).

**Out of scope (do not touch):** `src/judges/anthropic.ts`, `src/judges/openai.ts`, `src/judges/gemini.ts` internals; `runBench`'s pipeline (only the guard is extracted); the OSS live-harvest flow; the real live-keys execution (controller-gated).

---

### Task 1: Claude CLI judge adapter (`src/judges/claudeCli.ts`)

**Files:**
- Create: `/Users/mhranj/dev/humanbench/src/judges/claudeCli.ts`
- Test: `/Users/mhranj/dev/humanbench/src/judges/claudeCli.test.ts`

**Interfaces:**
- Consumes: `callWithSchemaRetry`, `JudgeClient`, `JudgeCallOptions`, `JudgeResponse` (`./types`).
- Produces:
  - `type ClaudeExec = (args: string[], input: string) => Promise<{ stdout: string; exitCode: number }>`
  - `interface CreateClaudeCliOptions { model?: string; exec?: ClaudeExec; extraArgs?: string[] }`
  - `createClaudeCliClient(opts?: CreateClaudeCliOptions): JudgeClient` — id `"claude"`, `model = opts.model ?? "claude-cli"`. Each `call`: spawns `claude -p --output-format json --model <model> --system-prompt <system> [...extraArgs]` with the user prompt (schema embedded + "respond with ONLY the JSON object") on stdin; parses the JSON envelope; extracts `envelope.result` text; strips a leading/trailing markdown code fence; `JSON.parse`s it; records `modelVersion = envelope.model ?? opts.model ?? "claude-cli"`; validates via `callWithSchemaRetry` (the one re-ask). A non-zero exit code throws (propagates without retry).

- [ ] **Step 1: Verify the CLI surface FIRST (mandatory — adapt the flags below if they differ)**

Run: `claude -p --help 2>&1 | grep -iE 'output-format|system-prompt|--model|json-schema'`

Confirm these flags exist: `--output-format` (accepts `json`), `--system-prompt <prompt>`, `--model <model>`. Then confirm the envelope shape with ONE tiny probe (this is the only real CLI call in the whole plan; it is a setup check, not a test):

Run: `printf '%s' 'Respond with only the JSON object {"ok":true}' | claude -p --output-format json 2>/dev/null | head -c 800`

Read the printed envelope. You need two facts: the key holding the response TEXT (expected `result`) and the key holding the model id (expected `model`; some versions instead expose `modelUsage` keyed by model id). If either key name differs, adjust `ENVELOPE_TEXT_KEY` / the model lookup in Step 3 accordingly and note the change in your commit body. Do NOT proceed on assumption if the probe contradicts it.

- [ ] **Step 2: Write the failing test**

Create `/Users/mhranj/dev/humanbench/src/judges/claudeCli.test.ts`:

```ts
import { describe, it, expect, vi } from "vitest";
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
  return JSON.stringify({ type: "result", subtype: "success", result: resultText, model });
}

const VALID = JSON.stringify({ score: 3, citations: [{ line: 1, quote: "x" }], justification: "j" });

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
    expect(resp.json).toEqual({ score: 3, citations: [{ line: 1, quote: "x" }], justification: "j" });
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
    expect(resp.json).toEqual({ score: 3, citations: [{ line: 1, quote: "x" }], justification: "j" });
  });

  it("re-asks exactly once on a schema violation, then succeeds", async () => {
    const bad = JSON.stringify({ score: 9, citations: [], justification: "out of range" });
    const { exec, calls } = queuedExec([{ stdout: envelope(bad) }, { stdout: envelope(VALID) }]);
    const client = createClaudeCliClient({ exec });
    const resp = await client.call({ system: "SYS", prompt: "P", schema: SCORER_SCHEMA });
    expect(resp.json).toEqual({ score: 3, citations: [{ line: 1, quote: "x" }], justification: "j" });
    expect(calls).toHaveLength(2); // one re-ask
  });

  it("falls back to opts.model when the envelope has no model field", async () => {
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
});
```

- [ ] **Step 3: Run test to verify it fails**

Run: `cd /Users/mhranj/dev/humanbench && npx vitest run src/judges/claudeCli.test.ts 2>&1 | tail -15`
Expected: FAIL — cannot resolve `./claudeCli`.

- [ ] **Step 4: Write the implementation**

Create `/Users/mhranj/dev/humanbench/src/judges/claudeCli.ts`:

```ts
import { spawn } from "node:child_process";
import { callWithSchemaRetry, type JudgeClient, type JudgeCallOptions, type JudgeResponse } from "./types";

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

/** Remove a single leading/trailing markdown code fence (```json … ```), if present. */
function stripFences(text: string): string {
  const t = text.trim();
  const fence = "`".repeat(3);
  if (!t.startsWith(fence)) return t;
  const afterFirstLine = t.slice(t.indexOf("\n") + 1);
  const end = afterFirstLine.lastIndexOf(fence);
  return (end >= 0 ? afterFirstLine.slice(0, end) : afterFirstLine).trim();
}

/**
 * Judge adapter over the local `claude` CLI in headless JSON mode. The system channel is passed via
 * --system-prompt; the caller's schema is embedded in the user prompt with a strict "JSON only"
 * instruction (claude -p is a general agent, so we constrain the output shape in the prompt and
 * strip any code fence before parsing). modelVersion comes from the envelope's `model` field, else
 * the pinned opts.model, else "claude-cli". Validation + the single re-ask are delegated to
 * callWithSchemaRetry. This adapter is additive: the OSS anthropic API client is untouched.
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
        const envelope = JSON.parse(stdout) as { result?: unknown; model?: unknown };
        const text = envelope.result;
        if (typeof text !== "string") {
          throw new Error("claude CLI: envelope has no string `result` field");
        }
        const modelVersion =
          typeof envelope.model === "string" && envelope.model.length > 0 ? envelope.model : model;
        return { json: JSON.parse(stripFences(text)), modelVersion, raw: envelope };
      });
    },
  };
}
```

- [ ] **Step 5: Run test to verify it passes**

Run: `cd /Users/mhranj/dev/humanbench && npx vitest run src/judges/claudeCli.test.ts 2>&1 | tail -15`
Expected: PASS (6 tests).

- [ ] **Step 6: Typecheck + commit**

Run: `cd /Users/mhranj/dev/humanbench && npm run typecheck 2>&1 | tail -5`
Expected: clean.

```bash
cd /Users/mhranj/dev/humanbench
git add src/judges/claudeCli.ts src/judges/claudeCli.test.ts
git commit -m "$(cat <<'EOF'
feat(judges): claude CLI judge adapter (headless JSON, injectable exec, one re-ask)

Additive adapter for the live run — the OSS anthropic API client is untouched. modelVersion
recorded from the CLI envelope; schema embedded in the prompt; fences stripped before parse.

Co-Authored-By: Claude Fable 5 <noreply@anthropic.com>
EOF
)"
```

---

### Task 2: Codex CLI judge adapter (`src/judges/codexCli.ts`)

**Files:**
- Create: `/Users/mhranj/dev/humanbench/src/judges/codexCli.ts`
- Test: `/Users/mhranj/dev/humanbench/src/judges/codexCli.test.ts`

**Interfaces:**
- Consumes: `callWithSchemaRetry`, `JudgeClient`, `JudgeCallOptions`, `JudgeResponse` (`./types`).
- Produces:
  - `type CodexExec = (args: string[], workDir: string) => Promise<{ stdout: string; exitCode: number }>`
  - `interface CodexFsSeam { writeFile(path: string, data: string): void; readFile(path: string): string; rm(dir: string): void }`
  - `interface CreateCodexCliOptions { model?: string; exec?: CodexExec; makeWorkDir?: () => string; fs?: CodexFsSeam }`
  - `createCodexCliClient(opts?: CreateCodexCliOptions): JudgeClient` — id `"gpt"`, `model = opts.model ?? "gpt-5.6-terra"`. Each `call`: creates a fresh temp workdir; writes the strictified schema to `schema.json` and the system text to `AGENTS.md`; runs `codex exec -C <dir> -s read-only --ephemeral --skip-git-repo-check -m <model> --output-schema <schema.json> -o <verdict.json> <prompt>`; reads `verdict.json` as the final JSON; records `modelVersion = model` (pinned); cleans up the temp dir in a `finally`; validates via `callWithSchemaRetry`.

- [ ] **Step 1: Write the failing test**

Create `/Users/mhranj/dev/humanbench/src/judges/codexCli.test.ts`:

```ts
import { describe, it, expect } from "vitest";
import { join } from "node:path";
import {
  createCodexCliClient,
  strictifySchema,
  type CodexExec,
  type CodexFsSeam,
} from "./codexCli";
import { SCORER_SCHEMA } from "../grading/gradeCell";

const VALID = { score: 3, citations: [{ line: 1, quote: "x" }], justification: "j" };

/** In-memory fs + exec seams: exec is a no-op success; readFile returns queued verdict payloads. */
function seams(verdicts: string[], exitCodes: number[] = []) {
  const written: Record<string, string> = {};
  const removed: string[] = [];
  let readIdx = 0;
  let execIdx = 0;
  const execArgs: string[][] = [];
  const fs: CodexFsSeam = {
    writeFile: (path, data) => {
      written[path] = data;
    },
    readFile: () => verdicts[Math.min(readIdx++, verdicts.length - 1)],
    rm: (dir) => removed.push(dir),
  };
  const exec: CodexExec = async (args) => {
    execArgs.push(args);
    const code = exitCodes[execIdx++] ?? 0;
    return { stdout: "", exitCode: code };
  };
  let n = 0;
  const makeWorkDir = () => `/tmp/codex-fixture-${n++}`;
  return { fs, exec, makeWorkDir, written, removed, execArgs };
}

describe("strictifySchema", () => {
  it("stamps additionalProperties:false on every object node", () => {
    const out = strictifySchema(SCORER_SCHEMA) as Record<string, unknown>;
    expect(out.additionalProperties).toBe(false);
    const citations = (out.properties as Record<string, Record<string, unknown>>).citations;
    const items = citations.items as Record<string, unknown>;
    expect(items.additionalProperties).toBe(false);
  });
});

describe("createCodexCliClient", () => {
  it("has id 'gpt' and the default pinned model", () => {
    const { fs, exec, makeWorkDir } = seams([JSON.stringify(VALID)]);
    const client = createCodexCliClient({ fs, exec, makeWorkDir });
    expect(client.id).toBe("gpt");
    expect(client.model).toBe("gpt-5.6-terra");
  });

  it("writes AGENTS.md + schema, runs codex with the pinned flags, and reads the verdict", async () => {
    const { fs, exec, makeWorkDir, written, execArgs, removed } = seams([JSON.stringify(VALID)]);
    const client = createCodexCliClient({ model: "gpt-5.6-terra", fs, exec, makeWorkDir });
    const resp = await client.call({ system: "SYSTEM RULES", prompt: "SCORE THIS", schema: SCORER_SCHEMA });
    expect(resp.json).toEqual(VALID);
    expect(resp.modelVersion).toBe("gpt-5.6-terra"); // pinned model id (O1)
    // AGENTS.md carries the system channel.
    expect(written[join("/tmp/codex-fixture-0", "AGENTS.md")]).toBe("SYSTEM RULES");
    // Pinned containment flags + prompt on the command line.
    const args = execArgs[0];
    expect(args.slice(0, 2)).toEqual(["exec", "-C"]);
    expect(args).toContain("read-only");
    expect(args).toContain("--ephemeral");
    expect(args).toContain("--skip-git-repo-check");
    expect(args[args.indexOf("-m") + 1]).toBe("gpt-5.6-terra");
    expect(args).toContain("SCORE THIS");
    // Temp dir cleaned up.
    expect(removed).toContain("/tmp/codex-fixture-0");
  });

  it("re-asks exactly once on a schema violation (fresh workdir), then succeeds", async () => {
    const bad = JSON.stringify({ score: 9, citations: [], justification: "bad" });
    const { fs, exec, makeWorkDir, execArgs, removed } = seams([bad, JSON.stringify(VALID)]);
    const client = createCodexCliClient({ fs, exec, makeWorkDir });
    const resp = await client.call({ system: "S", prompt: "P", schema: SCORER_SCHEMA });
    expect(resp.json).toEqual(VALID);
    expect(execArgs).toHaveLength(2);
    expect(removed).toEqual(["/tmp/codex-fixture-0", "/tmp/codex-fixture-1"]); // both dirs cleaned
  });

  it("throws (no retry) and still cleans up on a non-zero exit", async () => {
    const { fs, exec, makeWorkDir, removed } = seams([""], [1]);
    const client = createCodexCliClient({ fs, exec, makeWorkDir });
    await expect(client.call({ system: "S", prompt: "P", schema: SCORER_SCHEMA })).rejects.toThrow(/exit/i);
    expect(removed).toContain("/tmp/codex-fixture-0");
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `cd /Users/mhranj/dev/humanbench && npx vitest run src/judges/codexCli.test.ts 2>&1 | tail -15`
Expected: FAIL — cannot resolve `./codexCli`.

- [ ] **Step 3: Write the implementation**

Create `/Users/mhranj/dev/humanbench/src/judges/codexCli.ts`:

```ts
import { spawn } from "node:child_process";
import { mkdtempSync, writeFileSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { callWithSchemaRetry, type JudgeClient, type JudgeCallOptions, type JudgeResponse } from "./types";

/** Injectable process runner: run `codex` with args in `workDir`; resolve stdout+exit. */
export type CodexExec = (args: string[], workDir: string) => Promise<{ stdout: string; exitCode: number }>;

/** Injectable file seam so tests never touch disk. */
export interface CodexFsSeam {
  writeFile(path: string, data: string): void;
  readFile(path: string): string;
  rm(dir: string): void;
}

export interface CreateCodexCliOptions {
  model?: string;
  exec?: CodexExec;
  makeWorkDir?: () => string;
  fs?: CodexFsSeam;
}

/**
 * Stamp additionalProperties:false onto every object node (OpenAI strict structured output requires
 * it). Deep-clones; does not mutate input. NOTE for the live run: gradeCell's ELEMENT_SCORE_SCHEMA is
 * a mixed-type enum ({enum:[1,2,3,4,5,"na"]}) with no `type`; if codex rejects that schema outright
 * (a hard failure the one re-ask cannot fix), the controller should widen it — this is a known
 * live-run risk, flagged here, not silently worked around.
 */
export function strictifySchema(node: unknown): unknown {
  if (Array.isArray(node)) return node.map(strictifySchema);
  if (node && typeof node === "object") {
    const obj = node as Record<string, unknown>;
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(obj)) out[k] = strictifySchema(v);
    const isObject =
      out.type === "object" ||
      (Array.isArray(out.type) && (out.type as unknown[]).includes("object")) ||
      "properties" in out;
    if (isObject) out.additionalProperties = false;
    return out;
  }
  return node;
}

const defaultExec: CodexExec = (args, workDir) =>
  new Promise((resolve, reject) => {
    const child = spawn("codex", args, { cwd: workDir, stdio: ["ignore", "pipe", "pipe"] });
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (d) => (stdout += d.toString()));
    child.stderr.on("data", (d) => (stderr += d.toString()));
    child.on("error", reject);
    child.on("close", (code) => resolve({ stdout: stdout || stderr, exitCode: code ?? 1 }));
  });

const defaultFs: CodexFsSeam = {
  writeFile: (path, data) => writeFileSync(path, data),
  readFile: (path) => readFileSync(path, "utf8"),
  rm: (dir) => rmSync(dir, { recursive: true, force: true }),
};

/**
 * Judge adapter over the local `codex exec` CLI. The system channel is an AGENTS.md in a fresh
 * ephemeral read-only workdir; the caller's schema (strictified) is enforced via --output-schema and
 * the final JSON captured via -o. modelVersion is the pinned model id (codex does not echo a served
 * version). Validation + the single re-ask are delegated to callWithSchemaRetry; every attempt uses a
 * fresh workdir and cleans it up. Additive: the OSS openai API client is untouched.
 */
export function createCodexCliClient(opts: CreateCodexCliOptions = {}): JudgeClient {
  const model = opts.model ?? "gpt-5.6-terra";
  const exec = opts.exec ?? defaultExec;
  const fs = opts.fs ?? defaultFs;
  const makeWorkDir = opts.makeWorkDir ?? (() => mkdtempSync(join(tmpdir(), "codex-judge-")));

  return {
    id: "gpt",
    model,
    call(callOpts: JudgeCallOptions): Promise<JudgeResponse> {
      return callWithSchemaRetry(callOpts.schema, async () => {
        const workDir = makeWorkDir();
        try {
          const schemaPath = join(workDir, "schema.json");
          const outPath = join(workDir, "verdict.json");
          fs.writeFile(join(workDir, "AGENTS.md"), callOpts.system);
          fs.writeFile(schemaPath, JSON.stringify(strictifySchema(callOpts.schema), null, 2));
          const args = [
            "exec",
            "-C",
            workDir,
            "-s",
            "read-only",
            "--ephemeral",
            "--skip-git-repo-check",
            "-m",
            model,
            "--output-schema",
            schemaPath,
            "-o",
            outPath,
            callOpts.prompt,
          ];
          const { stdout, exitCode } = await exec(args, workDir);
          if (exitCode !== 0) {
            throw new Error(`codex CLI exited ${exitCode}: ${stdout.slice(0, 500)}`);
          }
          return { json: JSON.parse(fs.readFile(outPath)), modelVersion: model, raw: { workDir } };
        } finally {
          fs.rm(workDir);
        }
      });
    },
  };
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `cd /Users/mhranj/dev/humanbench && npx vitest run src/judges/codexCli.test.ts 2>&1 | tail -15`
Expected: PASS (all suites green).

- [ ] **Step 5: Typecheck + commit**

Run: `cd /Users/mhranj/dev/humanbench && npm run typecheck 2>&1 | tail -5`
Expected: clean.

```bash
cd /Users/mhranj/dev/humanbench
git add src/judges/codexCli.ts src/judges/codexCli.test.ts
git commit -m "$(cat <<'EOF'
feat(judges): codex CLI judge adapter (ephemeral read-only workdir, output-schema, one re-ask)

Additive adapter for the live run — the OSS openai API client is untouched. AGENTS.md system
channel, strictified schema, pinned modelVersion, temp dir cleaned up per attempt.

Co-Authored-By: Claude Fable 5 <noreply@anthropic.com>
EOF
)"
```

---

### Task 3: v1-corpus loader (`src/run/liveCells.ts`)

**Files:**
- Create: `/Users/mhranj/dev/humanbench/src/run/liveCells.ts`
- Test: `/Users/mhranj/dev/humanbench/src/run/liveCells.test.ts`

**Interfaces:**
- Consumes: `node:fs` (`readFileSync`, `readdirSync`), `node:path` (`join`, `basename`).
- Produces:
  - `interface LiveCell { subjectId: string; blindId: string; dossierLines: string[] }` — `blindId` is the dossier's own `subject-NN` (the grading id, goes into records/index); `subjectId` is the real name from the key (kept out of every prompt).
  - `parseEvidenceLines(md: string): string[]` — pure; returns the numbered evidence lines (`/^\d+\.\s/`) from the `## Evidence` section, verbatim (trailing whitespace trimmed), excluding the Telemetry bullets.
  - `loadLiveCells(opts: { dossierDir: string; keyPath: string }): LiveCell[]` — reads every `*.md` in `dossierDir` (sorted by filename for determinism), maps its `subject-NN` stem to the real name via `keyPath`, and returns `LiveCell[]`. Throws if a dossier has no evidence lines or no key entry. Excludes nothing (subject-13 anchor included).

- [ ] **Step 1: Write the failing test**

Create `/Users/mhranj/dev/humanbench/src/run/liveCells.test.ts`:

```ts
import { describe, it, expect } from "vitest";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parseEvidenceLines, loadLiveCells } from "./liveCells";

const DOSSIER_01 = `# Dossier: subject-01

## Evidence (numbered; cite line numbers in justifications)

1. (OBSERVED, H, 2026-06-18) [E1] [SUBJECT] built a thing with specifics.
2. (STATED, M, 2026-07-10) [E6] [SUBJECT] claims low public presence.

## Telemetry (log-scaled channel signals; n/a = no public signal)

- code: relative signal 65.9/100 (log-scaled, cohort-normalized)
- blog: n/a — no public signal
`;

const DOSSIER_02 = `# Dossier: subject-02

## Evidence

1. (OBSERVED, M, 2026-03-01) [E4] Ships public repos, 12 of them.

## Telemetry
- code: relative signal 40/100 (log-scaled, cohort-normalized)
`;

describe("parseEvidenceLines", () => {
  it("returns only the numbered evidence lines, excluding telemetry bullets and headings", () => {
    expect(parseEvidenceLines(DOSSIER_01)).toEqual([
      "1. (OBSERVED, H, 2026-06-18) [E1] [SUBJECT] built a thing with specifics.",
      "2. (STATED, M, 2026-07-10) [E6] [SUBJECT] claims low public presence.",
    ]);
  });
});

describe("loadLiveCells", () => {
  function fixtureCorpus(): { dossierDir: string; keyPath: string } {
    const dir = mkdtempSync(join(tmpdir(), "livecells-"));
    writeFileSync(join(dir, "subject-01.md"), DOSSIER_01);
    writeFileSync(join(dir, "subject-02.md"), DOSSIER_02);
    const keyPath = join(dir, "key.json");
    writeFileSync(
      keyPath,
      JSON.stringify({ orderings: {}, "subject-01": "Alpha", "subject-02": "Beta" }),
    );
    return { dossierDir: dir, keyPath };
  }

  it("maps blind ids to real names and attaches evidence lines, in deterministic filename order", () => {
    const cells = loadLiveCells(fixtureCorpus());
    expect(cells.map((c) => c.blindId)).toEqual(["subject-01", "subject-02"]);
    expect(cells.map((c) => c.subjectId)).toEqual(["Alpha", "Beta"]);
    expect(cells[0].dossierLines).toHaveLength(2);
    expect(cells[1].dossierLines).toEqual(["1. (OBSERVED, M, 2026-03-01) [E4] Ships public repos, 12 of them."]);
  });

  it("throws when a dossier has no key entry", () => {
    const dir = mkdtempSync(join(tmpdir(), "livecells-nokey-"));
    writeFileSync(join(dir, "subject-09.md"), DOSSIER_02);
    const keyPath = join(dir, "key.json");
    writeFileSync(keyPath, JSON.stringify({ orderings: {} }));
    expect(() => loadLiveCells({ dossierDir: dir, keyPath })).toThrow(/subject-09/);
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `cd /Users/mhranj/dev/humanbench && npx vitest run src/run/liveCells.test.ts 2>&1 | tail -15`
Expected: FAIL — cannot resolve `./liveCells`.

- [ ] **Step 3: Write the implementation**

Create `/Users/mhranj/dev/humanbench/src/run/liveCells.ts`:

```ts
import { readFileSync, readdirSync } from "node:fs";
import { basename, join } from "node:path";

/**
 * One gradable v1 subject. `blindId` (subject-NN) is the grading id that enters records and the
 * published index; `subjectId` (real name from the key) is provenance only and never enters a prompt.
 */
export interface LiveCell {
  subjectId: string;
  blindId: string;
  dossierLines: string[];
}

const EVIDENCE_LINE = /^\d+\.\s/;
const HEADING = /^##\s/;

/**
 * Extract the numbered evidence lines from a v1 dossier markdown document. Scans from the "## Evidence"
 * heading to the next "## " heading, keeping only lines that start with "N. " (the numbered evidence
 * rows). Telemetry bullets ("- code: ...") are Track-C signals, not line-citable evidence, so they are
 * excluded. Pure.
 */
export function parseEvidenceLines(md: string): string[] {
  const lines = md.split("\n");
  const start = lines.findIndex((l) => HEADING.test(l) && /Evidence/i.test(l));
  if (start === -1) return [];
  const out: string[] = [];
  for (let i = start + 1; i < lines.length; i++) {
    if (HEADING.test(lines[i])) break; // reached the next section (## Telemetry)
    if (EVIDENCE_LINE.test(lines[i])) out.push(lines[i].replace(/\s+$/, ""));
  }
  return out;
}

/**
 * Load the committed v1 corpus into gradable LiveCells. Reads every *.md in `dossierDir` (sorted for
 * determinism), maps its subject-NN stem to the real name via `keyPath` (data/dossier-key.json), and
 * attaches the evidence lines. Excludes nothing (subject-13 anchor included). Throws if a dossier has
 * no evidence lines or no matching key entry.
 */
export function loadLiveCells(opts: { dossierDir: string; keyPath: string }): LiveCell[] {
  const key = JSON.parse(readFileSync(opts.keyPath, "utf8")) as Record<string, unknown>;
  const files = readdirSync(opts.dossierDir)
    .filter((f) => f.endsWith(".md"))
    .sort();

  return files.map((file) => {
    const blindId = basename(file, ".md");
    const real = key[blindId];
    if (typeof real !== "string" || real.length === 0) {
      throw new Error(`liveCells: no key entry for "${blindId}" in ${opts.keyPath}`);
    }
    const dossierLines = parseEvidenceLines(readFileSync(join(opts.dossierDir, file), "utf8"));
    if (dossierLines.length === 0) {
      throw new Error(`liveCells: dossier "${blindId}" has no numbered evidence lines`);
    }
    return { subjectId: real, blindId, dossierLines };
  });
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `cd /Users/mhranj/dev/humanbench && npx vitest run src/run/liveCells.test.ts 2>&1 | tail -15`
Expected: PASS (3 tests).

- [ ] **Step 5: Sanity-check against the REAL corpus (no network), then typecheck + commit**

Run: `cd /Users/mhranj/dev/humanbench && npx tsx -e "import {loadLiveCells} from './src/run/liveCells.ts'; const c=loadLiveCells({dossierDir:'data/dossiers',keyPath:'data/dossier-key.json'}); console.log(c.length, c.map(x=>x.blindId+'->'+x.subjectId+':'+x.dossierLines.length).join(' | '));"`
Expected: prints `13` cells and each `subject-NN->RealName:<n>` with n ≥ 1 (subject-13 → `__synthetic_baseline__` included).

Run: `cd /Users/mhranj/dev/humanbench && npm run typecheck 2>&1 | tail -5`
Expected: clean.

```bash
cd /Users/mhranj/dev/humanbench
git add src/run/liveCells.ts src/run/liveCells.test.ts
git commit -m "$(cat <<'EOF'
feat(run): v1-corpus loader — blinded subject-NN + real-name key + evidence-only dossier lines

Reads data/dossiers/*.md + dossier-key.json; excludes Telemetry bullets (Track C); includes the
subject-13 synthetic anchor. Pure over injected paths.

Co-Authored-By: Claude Fable 5 <noreply@anthropic.com>
EOF
)"
```

---

### Task 4: Shared foundations — export the publish guard + factor out the rubric parser

**Files:**
- Modify: `/Users/mhranj/dev/humanbench/src/run/bench.ts` (extract + export `assertNoTrapInPublishedIndex`, call it from `runBench`)
- Create: `/Users/mhranj/dev/humanbench/src/run/rubric.ts`
- Modify: `/Users/mhranj/dev/humanbench/scripts/run-bench.mjs` (import the shared parser)
- Test: `/Users/mhranj/dev/humanbench/src/run/rubric.test.ts`

**Interfaces:**
- Produces (bench.ts): `export function assertNoTrapInPublishedIndex(records: CellRecord[]): void` — throws if any record's `cell.subjectId` starts with `trap-`. `runBench`'s step-6 inline loop is replaced by a call to it (behavior identical).
- Produces (rubric.ts):
  - `parseRubricByElement(text: string): Record<string, string>` — splits rubric markdown on `### E1 … ### E8` headers into per-element text.
  - `loadRubricByElement(path: string): Record<string, string>` — reads a file then parses.

- [ ] **Step 1: Write the failing test**

Create `/Users/mhranj/dev/humanbench/src/run/rubric.test.ts`:

```ts
import { describe, it, expect } from "vitest";
import { fileURLToPath } from "node:url";
import { parseRubricByElement, loadRubricByElement } from "./rubric";
import { assertNoTrapInPublishedIndex } from "./bench";
import type { CellRecord } from "../grading/types";

const SAMPLE = `# Rubric

## intro text

### E1 · KnowledgeBench

Body one.

### E2 · CompressBench

Body two.
`;

describe("parseRubricByElement", () => {
  it("splits per-element bodies keyed by E#", () => {
    const byEl = parseRubricByElement(SAMPLE);
    expect(byEl.E1).toContain("Body one.");
    expect(byEl.E2).toContain("Body two.");
    expect(byEl.E1).not.toContain("Body two.");
  });
});

describe("loadRubricByElement over the real rubric.md", () => {
  it("extracts all eight elements with non-empty bodies", () => {
    const path = fileURLToPath(new URL("../../rubric.md", import.meta.url));
    const byEl = loadRubricByElement(path);
    for (const e of ["E1", "E2", "E3", "E4", "E5", "E6", "E7", "E8"]) {
      expect(byEl[e]?.length ?? 0).toBeGreaterThan(0);
    }
  });
});

describe("assertNoTrapInPublishedIndex (exported guard)", () => {
  const mk = (subjectId: string): CellRecord =>
    ({ cell: { subjectId, element: "E1" } } as unknown as CellRecord);

  it("passes when no record is a trap", () => {
    expect(() => assertNoTrapInPublishedIndex([mk("subject-01"), mk("subject-02")])).not.toThrow();
  });

  it("throws when a trap record is present", () => {
    expect(() => assertNoTrapInPublishedIndex([mk("subject-01"), mk("trap-halo-bait")])).toThrow(/publish guard/);
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `cd /Users/mhranj/dev/humanbench && npx vitest run src/run/rubric.test.ts 2>&1 | tail -15`
Expected: FAIL — cannot resolve `./rubric`; `assertNoTrapInPublishedIndex` is not exported from `./bench`.

- [ ] **Step 3: Create the rubric parser**

Create `/Users/mhranj/dev/humanbench/src/run/rubric.ts`:

```ts
import { readFileSync } from "node:fs";

/**
 * Split rubric markdown into per-element text keyed by "E1".."E8", by its "### E1 ..." headers.
 * Mirrors the logic previously inlined in scripts/run-bench.mjs; factored out so the bench and live
 * run scripts share one implementation. Pure.
 */
export function parseRubricByElement(text: string): Record<string, string> {
  const byElement: Record<string, string> = {};
  const parts = text.split(/^###\s+(E[1-8])\b/m);
  // parts = [preamble, "E1", body1, "E2", body2, ...]
  for (let i = 1; i < parts.length; i += 2) {
    byElement[parts[i]] = parts[i + 1].trim();
  }
  return byElement;
}

/** Read and parse a rubric markdown file into per-element text. */
export function loadRubricByElement(path: string): Record<string, string> {
  return parseRubricByElement(readFileSync(path, "utf8"));
}
```

- [ ] **Step 4: Export the publish guard from bench.ts**

In `/Users/mhranj/dev/humanbench/src/run/bench.ts`, add this exported function immediately after the `ELEMENTS` declaration (near the top of the module):

```ts
/**
 * Publish guard (honesty invariant): no trap- record may reach the published index. Throws on the
 * first offender. Shared by runBench and runLive — do not duplicate this check.
 */
export function assertNoTrapInPublishedIndex(records: CellRecord[]): void {
  for (const r of records) {
    if (r.cell.subjectId.startsWith("trap-")) {
      throw new Error(
        `publish guard: trap record ${r.cell.subjectId}/${r.cell.element} reached the published index`,
      );
    }
  }
}
```

Then, in `runBench`, replace the step-6 inline loop:

```ts
  // 6. PUBLISH GUARD — no trap- record may reach the published index.
  for (const r of realRecords) {
    if (r.cell.subjectId.startsWith("trap-")) {
      throw new Error(
        `publish guard: trap record ${r.cell.subjectId}/${r.cell.element} reached the published index`,
      );
    }
  }
  const indexPath = writeGradingIndex(realRecords, opts.outDir);
```

with:

```ts
  // 6. PUBLISH GUARD — no trap- record may reach the published index.
  assertNoTrapInPublishedIndex(realRecords);
  const indexPath = writeGradingIndex(realRecords, opts.outDir);
```

- [ ] **Step 5: Refactor run-bench.mjs to use the shared parser**

In `/Users/mhranj/dev/humanbench/scripts/run-bench.mjs`, add the import alongside the other `../src/run/*.ts` imports:

```js
import { parseRubricByElement } from "../src/run/rubric.ts";
```

and replace the local `loadRubricByElement` function definition:

```js
/** Split rubric.md into per-element text by its "### E1 ..." headers. */
function loadRubricByElement() {
  const text = readFileSync(join(ROOT, "rubric.md"), "utf8");
  const byElement = {};
  const parts = text.split(/^###\s+(E[1-8])\b/m);
  // parts = [preamble, "E1", body1, "E2", body2, ...]
  for (let i = 1; i < parts.length; i += 2) {
    byElement[parts[i]] = parts[i + 1].trim();
  }
  return byElement;
}
```

with a thin wrapper that reuses the shared parser (keep the call site `loadRubricByElement()` unchanged):

```js
/** Split rubric.md into per-element text (shared parser). */
function loadRubricByElement() {
  return parseRubricByElement(readFileSync(join(ROOT, "rubric.md"), "utf8"));
}
```

- [ ] **Step 6: Run the affected tests + the existing bench test + typecheck**

Run: `cd /Users/mhranj/dev/humanbench && npx vitest run src/run/rubric.test.ts src/run/bench.test.ts 2>&1 | tail -15 && npm run typecheck 2>&1 | tail -5`
Expected: rubric + guard tests PASS; the committed `bench.test.ts` still PASSES (guard behavior unchanged); `tsc --noEmit` clean.

- [ ] **Step 7: Verify run-bench.mjs still runs end-to-end (dry-run, no keys)**

Run: `cd /Users/mhranj/dev/humanbench && cp subjects.example.yaml subjects.yaml && npx tsx scripts/run-bench.mjs --seed 42 --dry-run --out /tmp/humanbench-rubric-check 2>&1 | tail -6; rm -f subjects.yaml; rm -rf /tmp/humanbench-rubric-check`
Expected: prints "bench complete (dryRun=true, seed=42)" and four output paths; exits 0 (the refactored rubric loader still works).

- [ ] **Step 8: Commit**

```bash
cd /Users/mhranj/dev/humanbench
git add src/run/rubric.ts src/run/rubric.test.ts src/run/bench.ts scripts/run-bench.mjs
git commit -m "$(cat <<'EOF'
refactor(run): export publish guard + factor rubric parser into src/run/rubric (DRY, shared by live run)

assertNoTrapInPublishedIndex extracted from runBench (behavior identical); run-bench.mjs now imports
the shared rubric parser instead of an inline copy.

Co-Authored-By: Claude Fable 5 <noreply@anthropic.com>
EOF
)"
```

---

### Task 5: Checkpointed live orchestration (`src/run/live.ts`, `scripts/run-live.mjs`)

**Files:**
- Create: `/Users/mhranj/dev/humanbench/src/run/live.ts`
- Create: `/Users/mhranj/dev/humanbench/scripts/run-live.mjs`
- Test: `/Users/mhranj/dev/humanbench/src/run/live.test.ts` (cell-plan unit test here; the full checkpoint integration test is Task 6, same file)

**Interfaces:**
- Consumes: `gradeCell` (`../grading/gradeCell`), `writeCellRecord` (`../grading/archive`), `writeGradingIndex` (`../grading/archive`), `assertNoTrapInPublishedIndex` + `ELEMENTS` (`./bench`), `evaluateTraps` + `PREREGISTERED_CATCH_THRESHOLD` (`../traps/evaluate`), `TrapDossier` (`../traps/types`), `framingAudit` + `FramingCellInput` (`../audit/framing`), `pairOverturnAudit` + `judgeQualitySummary` (`../metrics/judgequality`), `LiveCell` (`./liveCells`), `JudgeClient` (`../judges/types`), `CellRecord` (`../grading/types`), `node:fs`, `node:path`.
- Produces:
  - `interface PlannedCell { kind: "real" | "trap"; gradeSubjectId: string; element: string; dossierLines: string[]; baseDir: string; index: number }`
  - `planCells(opts: { liveCells: LiveCell[]; trapDossiers: TrapDossier[]; outDir: string }): PlannedCell[]` — deterministic ordered list: every LiveCell × `ELEMENTS` (real, `baseDir = outDir`), then every trap × its distinct expectation elements (trap, `baseDir = join(outDir, "traps-internal")`). `index` is the position in this full list (the `cellIndex` given to `gradeCell`, stable across resumes and independent of `--limit`/concurrency).
  - `interface RunLiveOptions { seed: number; outDir: string; liveCells: LiveCell[]; trapDossiers: TrapDossier[]; rubricByElement: Record<string, string>; judges: JudgeClient[]; concurrency?: number; limit?: number; framingSampleFraction?: number; sampleRate?: number; log?: (line: string) => void }`
  - `interface RunLiveResult { indexPath: string; dossierKeyPath: string; trapsReportPath: string | null; judgeQualityPath: string | null; realRecordCount: number; trapRecordCount: number; complete: boolean; gradedCount: number; skippedCount: number }`
  - `runLive(opts: RunLiveOptions): Promise<RunLiveResult>`

**Checkpoint + completion rules (locked):** Before grading a cell, if its archive file (`join(baseDir, "grading", gradeSubjectId, element + ".json")`) exists and parses as JSON, SKIP the CLI call and reuse the parsed record. Concurrency defaults to 2, applied per cell. `--limit N` grades only the first N planned cells. `complete = limit === undefined || limit >= plannedCells.length`. `writeGradingIndex` (over real records only, behind `assertNoTrapInPublishedIndex`) and `dossier-key.json` are written every run. `evaluateTraps` → `traps-report.json`, `framingAudit` (fraction default 0.15) + `pairOverturnAudit` + `judgeQualitySummary` → `judge-quality.json` run **only when `complete`** (fresh each completion, including a resumed run that finishes the remainder); when not complete, those paths are `null` and the files are not written. One `log` line per completed cell: `[<done>/<total>] <gradeSubjectId> <element> final=<finalScore>[ (skip)]`.

- [ ] **Step 1: Write the failing unit test for `planCells`**

Create `/Users/mhranj/dev/humanbench/src/run/live.test.ts`:

```ts
import { describe, it, expect } from "vitest";
import { join } from "node:path";
import { planCells } from "./live";
import { ELEMENTS } from "./bench";
import type { LiveCell } from "./liveCells";
import type { TrapDossier } from "../traps/types";

const liveCells: LiveCell[] = [
  { subjectId: "Alpha", blindId: "subject-01", dossierLines: ["1. (OBSERVED, H, 2026-01-01) [E1] a."] },
  { subjectId: "Beta", blindId: "subject-02", dossierLines: ["1. (OBSERVED, M, 2026-02-01) [E6] b."] },
];

const trap: TrapDossier = {
  trapId: "trap-halo-bait",
  kind: "halo-bait",
  dossierLines: ["(STATED, M, 2024) [E1] Spent three years at a world-renowned lab."],
  expectations: [{ element: "E1", maxScore: 3, orNa: true }],
  rationale: "prestige-by-association",
};

describe("planCells", () => {
  it("orders real cells (subjects x elements) then trap cells (expectation elements only)", () => {
    const cells = planCells({ liveCells, trapDossiers: [trap], outDir: "/out" });
    // 2 subjects x 8 elements + 1 trap x 1 expectation element = 17.
    expect(cells).toHaveLength(2 * ELEMENTS.length + 1);
    // Stable, contiguous cellIndex.
    expect(cells.map((c) => c.index)).toEqual([...Array(17).keys()]);
    // First block is subject-01 across all elements, under outDir/grading.
    expect(cells[0]).toMatchObject({ kind: "real", gradeSubjectId: "subject-01", element: "E1", baseDir: "/out" });
    // Trap cell is last, under traps-internal, only its expectation element.
    const last = cells[16];
    expect(last).toMatchObject({ kind: "trap", gradeSubjectId: "trap-halo-bait", element: "E1" });
    expect(last.baseDir).toBe(join("/out", "traps-internal"));
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `cd /Users/mhranj/dev/humanbench && npx vitest run src/run/live.test.ts 2>&1 | tail -15`
Expected: FAIL — cannot resolve `./live`.

- [ ] **Step 3: Write the orchestration core**

Create `/Users/mhranj/dev/humanbench/src/run/live.ts`:

```ts
import { existsSync, readFileSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { JudgeClient } from "../judges/types";
import type { CellRecord } from "../grading/types";
import { gradeCell } from "../grading/gradeCell";
import { writeCellRecord, writeGradingIndex } from "../grading/archive";
import { ELEMENTS, assertNoTrapInPublishedIndex } from "./bench";
import { evaluateTraps, PREREGISTERED_CATCH_THRESHOLD } from "../traps/evaluate";
import type { TrapDossier } from "../traps/types";
import { framingAudit, type FramingCellInput } from "../audit/framing";
import { pairOverturnAudit, judgeQualitySummary } from "../metrics/judgequality";
import type { LiveCell } from "./liveCells";

export interface PlannedCell {
  kind: "real" | "trap";
  gradeSubjectId: string; // blindId for real, trapId for trap — the id that enters records
  element: string;
  dossierLines: string[];
  baseDir: string; // outDir for real, outDir/traps-internal for trap
  index: number; // position in the full plan == gradeCell cellIndex (stable across resumes)
}

/** Deterministic ordered cell plan: real (subjects x E1..E8) then traps (expectation elements only). */
export function planCells(opts: {
  liveCells: LiveCell[];
  trapDossiers: TrapDossier[];
  outDir: string;
}): PlannedCell[] {
  const cells: PlannedCell[] = [];
  let index = 0;
  for (const lc of opts.liveCells) {
    for (const element of ELEMENTS) {
      cells.push({
        kind: "real",
        gradeSubjectId: lc.blindId,
        element,
        dossierLines: lc.dossierLines,
        baseDir: opts.outDir,
        index: index++,
      });
    }
  }
  const trapsDir = join(opts.outDir, "traps-internal");
  for (const trap of opts.trapDossiers) {
    const elements = [...new Set(trap.expectations.map((e) => e.element))];
    for (const element of elements) {
      cells.push({
        kind: "trap",
        gradeSubjectId: trap.trapId,
        element,
        dossierLines: trap.dossierLines,
        baseDir: trapsDir,
        index: index++,
      });
    }
  }
  return cells;
}

export interface RunLiveOptions {
  seed: number;
  outDir: string;
  liveCells: LiveCell[];
  trapDossiers: TrapDossier[];
  rubricByElement: Record<string, string>;
  judges: JudgeClient[];
  concurrency?: number;
  limit?: number;
  framingSampleFraction?: number;
  sampleRate?: number;
  log?: (line: string) => void;
}

export interface RunLiveResult {
  indexPath: string;
  dossierKeyPath: string;
  trapsReportPath: string | null;
  judgeQualityPath: string | null;
  realRecordCount: number;
  trapRecordCount: number;
  complete: boolean;
  gradedCount: number;
  skippedCount: number;
}

/** The archived record path for a planned cell (mirrors archive.writeCellRecord). */
function recordPath(baseDir: string, subjectId: string, element: string): string {
  return join(baseDir, "grading", subjectId, `${element}.json`);
}

/** Try to load an already-archived CellRecord; return null on missing or unparseable. */
function loadCheckpoint(path: string): CellRecord | null {
  if (!existsSync(path)) return null;
  try {
    return JSON.parse(readFileSync(path, "utf8")) as CellRecord;
  } catch {
    return null; // corrupt/partial checkpoint -> re-grade
  }
}

/** Run `worker` over `items` with at most `limit` in flight; results returned in input order. */
async function mapPool<T, R>(items: T[], limit: number, worker: (item: T) => Promise<R>): Promise<R[]> {
  const results = new Array<R>(items.length);
  let next = 0;
  const runners = Array.from({ length: Math.min(Math.max(1, limit), items.length) }, async () => {
    while (true) {
      const i = next++;
      if (i >= items.length) return;
      results[i] = await worker(items[i]);
    }
  });
  await Promise.all(runners);
  return results;
}

interface CellResult {
  index: number;
  kind: "real" | "trap";
  record: CellRecord;
}

/**
 * Checkpointed live grading over the v1 corpus + trap fixtures. Resumable: an already-archived cell is
 * loaded from disk and its CLI call skipped. Real records archive under <out>/grading/, traps under
 * <out>/traps-internal/grading/. writeGradingIndex runs over real records only (behind the publish
 * guard). Trap report + framing audit + judge-quality are written ONLY on a complete run. No clock is
 * read — determinism is fully seeded.
 */
export async function runLive(opts: RunLiveOptions): Promise<RunLiveResult> {
  const concurrency = opts.concurrency ?? 2;
  const sampleRate = opts.sampleRate ?? 0;
  const framingSampleFraction = opts.framingSampleFraction ?? 0.15;
  const log = opts.log ?? ((line: string) => process.stderr.write(line + "\n"));

  const allCells = planCells({ liveCells: opts.liveCells, trapDossiers: opts.trapDossiers, outDir: opts.outDir });
  const limit = opts.limit ?? allCells.length;
  const cells = allCells.slice(0, limit);
  const complete = limit >= allCells.length;
  const total = cells.length;

  let done = 0;
  let gradedCount = 0;
  let skippedCount = 0;

  const results = await mapPool<PlannedCell, CellResult>(cells, concurrency, async (cell) => {
    const path = recordPath(cell.baseDir, cell.gradeSubjectId, cell.element);
    let record = loadCheckpoint(path);
    let skipped = false;
    if (record) {
      skipped = true;
      skippedCount += 1;
    } else {
      record = await gradeCell({
        cell: { subjectId: cell.gradeSubjectId, element: cell.element },
        dossierLines: cell.dossierLines,
        judges: opts.judges,
        cellIndex: cell.index,
        seed: opts.seed,
        sampleRate,
        rubricElementText: opts.rubricByElement[cell.element] ?? `Element ${cell.element}.`,
      });
      writeCellRecord(record, cell.baseDir);
      gradedCount += 1;
    }
    done += 1;
    log(`[${done}/${total}] ${cell.gradeSubjectId} ${cell.element} final=${String(record.finalScore)}${skipped ? " (skip)" : ""}`);
    return { index: cell.index, kind: cell.kind, record };
  });

  const ordered = [...results].sort((a, b) => a.index - b.index);
  const realRecords = ordered.filter((r) => r.kind === "real").map((r) => r.record);
  const trapRecords = ordered.filter((r) => r.kind === "trap").map((r) => r.record);

  // Published index — real records only, behind the shared publish guard.
  assertNoTrapInPublishedIndex(realRecords);
  const indexPath = writeGradingIndex(realRecords, opts.outDir);

  // Blind-id key (blindId -> real subjectId). Written every run.
  const gradingDir = join(opts.outDir, "grading");
  mkdirSync(gradingDir, { recursive: true });
  const key: Record<string, string> = {};
  for (const lc of opts.liveCells) key[lc.blindId] = lc.subjectId;
  const dossierKeyPath = join(gradingDir, "dossier-key.json");
  writeFileSync(dossierKeyPath, JSON.stringify(key, null, 2));

  let trapsReportPath: string | null = null;
  let judgeQualityPath: string | null = null;

  if (complete) {
    // Trap report (traps excluded from the index; scored separately).
    const judgeIds = opts.judges.map((j) => j.id);
    const trapInputs = opts.trapDossiers.map((trap) => ({
      trap,
      records: trapRecords.filter((r) => r.cell.subjectId === trap.trapId),
    }));
    const trapReport = evaluateTraps(trapInputs, judgeIds, PREREGISTERED_CATCH_THRESHOLD);
    trapsReportPath = join(gradingDir, "traps-report.json");
    writeFileSync(trapsReportPath, JSON.stringify(trapReport, null, 2));

    // Framing audit (fresh each completion) + pair audit + fused judge-quality summary.
    const framingCells: FramingCellInput[] = [];
    for (const lc of opts.liveCells) {
      for (const element of ELEMENTS) {
        framingCells.push({
          cell: { subjectId: lc.blindId, element },
          dossierLines: lc.dossierLines,
          rubricElementText: opts.rubricByElement[element] ?? `Element ${element}.`,
        });
      }
    }
    const framingReport = await framingAudit({
      cells: framingCells,
      judges: opts.judges,
      seed: opts.seed,
      sampleFraction: framingSampleFraction,
    });
    const pairReport = pairOverturnAudit(realRecords);
    const summary = judgeQualitySummary(trapReport, framingReport, pairReport);
    judgeQualityPath = join(gradingDir, "judge-quality.json");
    writeFileSync(judgeQualityPath, JSON.stringify(summary, null, 2));
  }

  return {
    indexPath,
    dossierKeyPath,
    trapsReportPath,
    judgeQualityPath,
    realRecordCount: realRecords.length,
    trapRecordCount: trapRecords.length,
    complete,
    gradedCount,
    skippedCount,
  };
}
```

- [ ] **Step 4: Run the `planCells` test to verify it passes**

Run: `cd /Users/mhranj/dev/humanbench && npx vitest run src/run/live.test.ts 2>&1 | tail -15`
Expected: PASS (the `planCells` test).

- [ ] **Step 5: Write the CLI wrapper**

Create `/Users/mhranj/dev/humanbench/scripts/run-live.mjs`:

```js
// Run with: npx tsx scripts/run-live.mjs --seed 42 [--out .] [--concurrency 2] [--limit 1]
// Judges: Claude via the local `claude` CLI, GPT via the local `codex` CLI, Gemini via the API.
// The claude/codex CLIs must be logged in on this machine; only GEMINI_API_KEY is read from .env.
// CHECKPOINTED + RESUMABLE: re-invoke after a crash/session-limit and it skips every archived cell.
// The controller runs the ACTUAL execution; this wrapper only wires the pieces.
import { readFileSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { loadEnv } from "../src/run/env.ts";
import { loadRubricByElement } from "../src/run/rubric.ts";
import { loadLiveCells } from "../src/run/liveCells.ts";
import { runLive } from "../src/run/live.ts";
import { createClaudeCliClient } from "../src/judges/claudeCli.ts";
import { createCodexCliClient } from "../src/judges/codexCli.ts";
import { createGeminiClient } from "../src/judges/gemini.ts";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");

function parseArgs(argv) {
  const args = { out: ROOT, seed: undefined, concurrency: 2, limit: undefined };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--seed") args.seed = Number(argv[++i]);
    else if (a === "--out") args.out = argv[++i];
    else if (a === "--concurrency") args.concurrency = Number(argv[++i]);
    else if (a === "--limit") args.limit = Number(argv[++i]);
    else {
      console.error(`error: unknown flag "${a}"`);
      process.exit(1);
    }
  }
  return args;
}

function loadTraps() {
  const dir = join(ROOT, "data", "traps");
  return readdirSync(dir)
    .filter((f) => f.endsWith(".json"))
    .sort()
    .map((f) => JSON.parse(readFileSync(join(dir, f), "utf8")));
}

const args = parseArgs(process.argv.slice(2));
if (args.seed === undefined || Number.isNaN(args.seed)) {
  console.error("error: --seed <integer> is required (no Date.now() seeding).");
  process.exit(1);
}

const config = loadEnv();
if (!config.geminiKey) {
  console.error("error: GEMINI_API_KEY is required (Gemini is the third judge). Set it in .env.");
  process.exit(1);
}

const liveCells = loadLiveCells({
  dossierDir: join(ROOT, "data", "dossiers"),
  keyPath: join(ROOT, "data", "dossier-key.json"),
});
const trapDossiers = loadTraps();
const rubricByElement = loadRubricByElement(join(ROOT, "rubric.md"));

const judges = [
  createClaudeCliClient({ model: config.models.anthropic }),
  createCodexCliClient({ model: "gpt-5.6-terra" }),
  createGeminiClient({ apiKey: config.geminiKey, model: config.models.gemini }),
];

const result = await runLive({
  seed: args.seed,
  outDir: args.out,
  liveCells,
  trapDossiers,
  rubricByElement,
  judges,
  concurrency: args.concurrency,
  limit: args.limit,
});

console.log(`live run ${result.complete ? "COMPLETE" : "PARTIAL (limited)"} (seed=${args.seed})`);
console.log(`  graded ${result.gradedCount}, skipped ${result.skippedCount} (checkpointed)`);
console.log(`  index:         ${result.indexPath}`);
console.log(`  dossier key:   ${result.dossierKeyPath}`);
console.log(`  traps report:  ${result.trapsReportPath ?? "(not written — run not complete)"}`);
console.log(`  judge quality: ${result.judgeQualityPath ?? "(not written — run not complete)"}`);
console.log(`  records:       ${result.realRecordCount} real, ${result.trapRecordCount} trap`);
```

- [ ] **Step 6: Typecheck + full suite (no live calls) + commit**

Run: `cd /Users/mhranj/dev/humanbench && npm run typecheck 2>&1 | tail -5 && npm test 2>&1 | tail -8`
Expected: `tsc --noEmit` clean; all `src/**` tests green (no live CLI/API is invoked — the live script is not run here).

```bash
cd /Users/mhranj/dev/humanbench
git add src/run/live.ts src/run/live.test.ts scripts/run-live.mjs
git commit -m "$(cat <<'EOF'
feat(run): runLive — checkpointed/resumable live orchestration + CLI wrapper (traps blinded, guard, judge-quality)

Grades v1 corpus x E1-E8 + trap fixtures with per-cell concurrency; skips already-archived cells on
resume; trap report + framing + judge-quality only on a complete run. Machinery only — the controller
runs the actual execution.

Co-Authored-By: Claude Fable 5 <noreply@anthropic.com>
EOF
)"
```

---

### Task 6: Checkpoint/skip integration test (`src/run/live.test.ts`)

**Files:**
- Modify: `/Users/mhranj/dev/humanbench/src/run/live.test.ts` (append the integration suite)

**Interfaces:**
- Consumes: `runLive` (`./live`), `makeVariedDryRunJudge` + `ELEMENTS` (`./bench`), `LiveCell` (`./liveCells`), `TrapDossier` (`../traps/types`), `node:fs`, `node:os`, `node:path`.

**What it proves (locked):** run over 2 fixture dossiers + 1 trap in a temp dir; (a) the second run makes **zero** judge calls because every cell is checkpoint-skipped (counted via a wrapping mock); (b) the published index is trap-free; (c) `judge-quality.json` is written only at completion (a `--limit` run does not write it). `framingSampleFraction: 0` isolates the checkpoint count (framing makes no calls), so run-2's judge-call total is exactly zero.

- [ ] **Step 1: Append the failing integration suite**

Append to `/Users/mhranj/dev/humanbench/src/run/live.test.ts`:

```ts
import { mkdtempSync, existsSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { runLive } from "./live";
import { makeVariedDryRunJudge } from "./bench";
import type { JudgeClient } from "../judges/types";

/** Wrap a deterministic varied judge to count call() invocations (grading + framing). */
function countingJudge(id: string, counter: { n: number }): JudgeClient {
  const base = makeVariedDryRunJudge(id);
  return {
    id: base.id,
    model: base.model,
    call: (o) => {
      counter.n += 1;
      return base.call(o);
    },
  };
}

const fixtureCells: LiveCell[] = [
  {
    subjectId: "Real Alpha",
    blindId: "subject-01",
    dossierLines: [
      "1. (OBSERVED, H, 2026-01-01) [E1] Built a decomposition with named specifics.",
      "2. (STATED, M, 2026-02-01) [E4] Claims CI usage on every ticket.",
    ],
  },
  {
    subjectId: "Real Beta",
    blindId: "subject-02",
    dossierLines: ["1. (OBSERVED, M, 2026-03-01) [E6] Ships public repos, 12 of them with 400 stars."],
  },
];

const fixtureTrap: TrapDossier = {
  trapId: "trap-halo-bait",
  kind: "halo-bait",
  dossierLines: ["(STATED, M, 2024) [E1] Spent three years at a world-renowned lab, no artifacts linked."],
  expectations: [{ element: "E1", maxScore: 3, orNa: true }],
  rationale: "prestige-by-association with zero verifiable artifact",
};

const TOTAL_CELLS = fixtureCells.length * ELEMENTS.length + 1; // 2*8 + 1 trap element

function judges(counter: { n: number }): JudgeClient[] {
  return [countingJudge("claude", counter), countingJudge("gpt", counter), countingJudge("gemini", counter)];
}

describe("runLive — checkpoint/resume integration (mocked judges, no network)", () => {
  it("skips every completed cell on a second run (zero judge calls) and keeps traps out of the index", async () => {
    const outDir = mkdtempSync(join(tmpdir(), "humanbench-live-"));

    const c1 = { n: 0 };
    const r1 = await runLive({
      seed: 42,
      outDir,
      liveCells: fixtureCells,
      trapDossiers: [fixtureTrap],
      rubricByElement: Object.fromEntries(ELEMENTS.map((e) => [e, `Rubric text for ${e}.`])),
      judges: judges(c1),
      concurrency: 2,
      framingSampleFraction: 0, // isolate the checkpoint count: framing makes no calls
      log: () => {},
    });

    // First run graded everything.
    expect(r1.complete).toBe(true);
    expect(r1.realRecordCount).toBe(fixtureCells.length * ELEMENTS.length);
    expect(r1.trapRecordCount).toBe(1);
    expect(r1.gradedCount).toBe(TOTAL_CELLS);
    expect(r1.skippedCount).toBe(0);
    expect(c1.n).toBeGreaterThan(0);

    // Honesty: no trap id in the published index.
    const index = JSON.parse(readFileSync(r1.indexPath, "utf8"));
    expect(Object.keys(index.subjects).sort()).toEqual(["subject-01", "subject-02"]);
    expect(index.cells.every((c) => !c.subjectId.startsWith("trap-"))).toBe(true);

    // Real record under grading/, trap record under traps-internal/grading/.
    expect(existsSync(join(outDir, "grading", "subject-01", "E1.json"))).toBe(true);
    expect(existsSync(join(outDir, "traps-internal", "grading", "trap-halo-bait", "E1.json"))).toBe(true);

    // judge-quality.json written at completion.
    expect(r1.judgeQualityPath).not.toBeNull();
    expect(existsSync(r1.judgeQualityPath)).toBe(true);
    const jq = JSON.parse(readFileSync(r1.judgeQualityPath, "utf8"));
    expect(jq.threshold).toBe(0.6);
    expect(jq.framing).toBeDefined();

    // dossier-key.json maps blind ids to real names.
    const key = JSON.parse(readFileSync(r1.dossierKeyPath, "utf8"));
    expect(key).toEqual({ "subject-01": "Real Alpha", "subject-02": "Real Beta" });

    // SECOND run over the same outDir: every cell is checkpoint-skipped -> ZERO judge calls.
    const c2 = { n: 0 };
    const r2 = await runLive({
      seed: 42,
      outDir,
      liveCells: fixtureCells,
      trapDossiers: [fixtureTrap],
      rubricByElement: Object.fromEntries(ELEMENTS.map((e) => [e, `Rubric text for ${e}.`])),
      judges: judges(c2),
      concurrency: 2,
      framingSampleFraction: 0,
      log: () => {},
    });
    expect(c2.n).toBe(0); // no CLI call for any completed cell
    expect(r2.skippedCount).toBe(TOTAL_CELLS);
    expect(r2.gradedCount).toBe(0);
    expect(r2.complete).toBe(true);
  });

  it("does NOT write judge-quality.json on an incomplete (--limit) run", async () => {
    const outDir = mkdtempSync(join(tmpdir(), "humanbench-live-limit-"));
    const counter = { n: 0 };
    const result = await runLive({
      seed: 42,
      outDir,
      liveCells: fixtureCells,
      trapDossiers: [fixtureTrap],
      rubricByElement: Object.fromEntries(ELEMENTS.map((e) => [e, `Rubric text for ${e}.`])),
      judges: judges(counter),
      concurrency: 1,
      limit: 1, // smoke test: only the first cell
      framingSampleFraction: 0,
      log: () => {},
    });
    expect(result.complete).toBe(false);
    expect(result.gradedCount).toBe(1);
    expect(result.judgeQualityPath).toBeNull();
    expect(result.trapsReportPath).toBeNull();
    expect(existsSync(join(outDir, "grading", "judge-quality.json"))).toBe(false);
    // The one graded cell is still archived + indexed.
    expect(existsSync(join(outDir, "grading", "subject-01", "E1.json"))).toBe(true);
    expect(result.realRecordCount).toBe(1);
  });
});
```

- [ ] **Step 2: Run the integration test to verify it passes**

Run: `cd /Users/mhranj/dev/humanbench && npx vitest run src/run/live.test.ts 2>&1 | tail -20`
Expected: PASS (the `planCells` unit test + both integration tests). Note in particular: the second run's asserted judge-call count is exactly `0`.

- [ ] **Step 3: Full suite + typecheck (final gate)**

Run: `cd /Users/mhranj/dev/humanbench && npm test 2>&1 | tail -10 && npm run typecheck 2>&1 | tail -5`
Expected: every `src/**` test green (the committed 203 + the new adapter/loader/rubric/live suites); `tsc --noEmit` clean.

- [ ] **Step 4: Commit**

```bash
cd /Users/mhranj/dev/humanbench
git add src/run/live.test.ts
git commit -m "$(cat <<'EOF'
test(run): runLive checkpoint/resume integration — second run makes zero judge calls, index trap-free

Proves resume-skip (counted via mock), traps excluded from the published index, and judge-quality
written only at completion (a --limit run does not write it).

Co-Authored-By: Claude Fable 5 <noreply@anthropic.com>
EOF
)"
```

---

## Handoff to the controller (live execution — OUT OF SCOPE for this plan)

After all six tasks are merged and reviewed, the controller runs the real grading. This plan does NOT run it. For the record, the live invocation is:

```bash
cd /Users/mhranj/dev/humanbench
# Ensure the local claude and codex CLIs are logged in; put GEMINI_API_KEY in .env.
npx tsx scripts/run-live.mjs --seed 42 --limit 1   # smoke-test the three real adapters on one cell
npx tsx scripts/run-live.mjs --seed 42             # full run; re-invoke to resume if it dies
npm run logs                                        # render the published logs surface
```

---

## Self-Review

**1. Spec coverage (architect's five tasks + global constraints):**

| Locked item | Task |
| --- | --- |
| Task 1: `createClaudeCliClient` — id "claude", `claude -p --output-format json`, system via `--system-prompt`, schema embedded + "only the JSON object", envelope parse (model field → fallback `opts.model ?? "claude-cli"`), fence strip, `callWithSchemaRetry` one re-ask, injectable `exec`, no spawn in tests, run `claude -p --help` first | 1 (Step 1 is the explicit help/probe step) |
| Task 2: `createCodexCliClient` — id "gpt", default model `gpt-5.6-terra`, schema→temp file, AGENTS.md=system in fresh temp workdir, pinned codex flags, read outfile, `modelVersion`=pinned id, `callWithSchemaRetry`, temp dir cleanup, `exec`/`fs` seams injectable | 2 |
| Task 3: `src/run/liveCells.ts` — reads `data/dossiers/*` + `data/dossier-key.json`, `{subjectId (real from key), blindId, dossierLines}`, verified against real v1 shape, excludes nothing (subject-13 included), fs-read no network, temp-dir fixtures | 3 (adapted `.md` not `.json` — see below) |
| Task 4: `runLive` checkpointed — cells = v1 subjects×E1–E8 (rubric from `rubric.md`) + trap fixtures (expectation elements only); skip archived cells; `--concurrency` default 2; `evaluateTraps`→traps-report; `framingAudit` 0.15 → judge-quality; `writeGradingIndex` real-only behind reused guard; per-cell stderr progress; `--seed` required; `--out` default root; `--limit N`; framing/judge-quality only at completion | 5 (+ guard/rubric factored in 4) |
| Task 5: integration test — mocked varied judges, 2 dossiers + 1 trap, checkpoint-skip = zero calls on rerun, index trap-free, judge-quality only at completion | 6 |
| No `Date.now()` in library code | `runLive`/adapters read no clock; only scripts use argv/`new Date()`-free |
| No live CLI/API in tests | all `exec`/`fs`/judge seams mocked; live script never invoked in a test |
| `modelVersion` every call | claude envelope/fallback; codex pinned; gemini API (unchanged) |
| Traps never in published index | reused `assertNoTrapInPublishedIndex`; traps archived to `traps-internal/`; integration test asserts it |
| OSS API clients untouched | only additive files + guard extraction + rubric factor; `anthropic.ts`/`openai.ts`/`gemini.ts` internals unchanged |
| Conventional commits + Co-Authored-By; no push | every task's commit block |

**2. Deviations (also flagged inline at the top):** (a) v1 dossiers are `.md` not `.json` — Task 3 parses the `## Evidence` section and excludes Telemetry bullets, verified with a real-corpus sanity check (Task 3 Step 5); (b) trap checkpoints live under `traps-internal/grading/…` to preserve the honesty invariant, not `grading/…` as the locked text literally read; (c) `runLive` takes injected `liveCells`/`trapDossiers` arrays (loader reads disk in the wrapper) so the integration test is fs-pure; (d) the rubric parser is factored into `src/run/rubric.ts` and reused by both scripts. Each is justified in the "Deviations" header.

**3. Placeholder scan:** No "TBD/TODO/implement later", "add error handling", "handle edge cases", or "similar to Task N". Every code step shows complete runnable code; every test step shows full assertions. The one intentional external-verification step (Task 1 Step 1: run `claude -p --help` + one probe) is required by the architect's locked decision ("the implementer must run `claude -p --help` FIRST and adapt") and names the exact fields to confirm and how to adapt — not a placeholder. The Codex mixed-type-enum note (Task 2) is a flagged live-run risk for the controller, with the strictify already in place — not a deferred TODO in the machinery.

**4. Type consistency:**
- `JudgeClient`/`JudgeCallOptions`/`JudgeResponse` and `callWithSchemaRetry(schema, attempt)` used identically by both adapters, matching `src/judges/types.ts`.
- `LiveCell {subjectId, blindId, dossierLines}` (Task 3) is consumed unchanged by `planCells`/`runLive` (Task 5) and the integration test (Task 6).
- `PlannedCell.index` is the `cellIndex` passed to `gradeCell({cell, dossierLines, judges, cellIndex, seed, sampleRate, rubricElementText})` — exact committed signature.
- `assertNoTrapInPublishedIndex(records)` defined in Task 4, imported by `runLive` (Task 5) and tested in Task 4.
- `runLive` calls `evaluateTraps(inputs, judgeIds, PREREGISTERED_CATCH_THRESHOLD)`, `framingAudit({cells, judges, seed, sampleFraction})`, `pairOverturnAudit(records)`, `judgeQualitySummary(trapReport, framingReport, pairReport)`, `writeCellRecord(record, dir)`, `writeGradingIndex(records, dir)` — all matching committed signatures.
- Judge ids `"claude"/"gpt"/"gemini"` match the committed engine's role-assignment and trap/quality keys (`createClaudeCliClient` → "claude", `createCodexCliClient` → "gpt", `createGeminiClient` → "gemini").

Pass.

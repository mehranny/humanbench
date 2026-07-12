# HumanBench v2 Foundation (Layer 1 + O1) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build the three judge API clients (Anthropic, OpenAI, Gemini) and the panel-protocol consultation runner + archiver, so later plans can build the grading pipeline (Layer 2) on top.

**Architecture:** TypeScript libraries under `src/`, with vitest tests colocated as `*.test.ts`. Three `JudgeClient` implementations share a common interface and a single schema-validating retry helper. A pure-function panel protocol module (constants + validators) feeds a `runConsultation` runner that enforces the CRITICAL governance rules mechanically, and an archiver that writes each exchange to the v1 `panel/NN-*/` format. No live API calls in any test — SDKs and `fetch` are injected and mocked.

**Tech Stack:** Node + TypeScript (ESM), vitest, tsx (for future entry scripts). Runtime deps: `@anthropic-ai/sdk`, `openai`, `ajv`, `dotenv`. Dev deps: `typescript`, `vitest`, `tsx`, `@types/node`.

## Global Constraints

Copied from the spec (`docs/superpowers/specs/2026-07-12-humanbench-v2-design.md`). Every task's requirements implicitly include these.

- **Honesty — never hand-edit a judge response.** Malformed / unattributed / incomplete responses are re-asked, never edited (§5). Rejected attempts are archived verbatim (O3a).
- **The orchestrator never votes.** The voting panel is the other N (≥2) models; the runner refuses to run with fewer than 2 judges (P4).
- **`modelVersion` recorded on every call, always** — provenance is mandatory (O1).
- **No `Date.now()` in library code.** Dates are passed in by the caller (`spec.date`, `record.date`).
- **Deadpan register in any docs/copy strings** — no winking, no hype (design principle 5).
- **Vote timing:** the runner collects ALL judges before returning; a judge that fails after its one re-ask is recorded as failed, not dropped (P5).
- **Never a live API call in a test.** Inject and mock the SDK / `fetch`.

**Repo state at start:** `/Users/mhranj/dev/humanbench` holds v1 data/lib at root (`lib/*.ts`, `lib/*.test.ts`, `data/`, `panel/`) and has **no** `package.json`. `.gitignore` already ignores `node_modules/`, `.env`, `.env.*`. v1 imports are extensionless (e.g. `from "./scoring"`) — follow that convention.

**Deviations from the locked decisions (with reasons):**
1. **`@google/genai` is not a dependency.** The locked decision granted "raw fetch for gemini if the SDK fights structured output — your call, note it." Per `codex-gemini-tooling.md`, the Gemini CLI ignores `-m` and Google-login auth was killed; the memory's verified contract is raw `v1beta` `generateContent` with `x-goog-api-key`. Task 5 uses raw `fetch`; no Gemini SDK is installed.
2. **`JudgeExchange` gains one optional additive field, `rejectedAttempts: RejectedAttempt[]`.** The locked `JudgeExchange` fields are kept verbatim. The field is required to satisfy the locked Task 8 mandate ("rejected attempts as `response-<judgeId>-attempt1-rejected.json`") because the locked `writeExchange(record, spec, dir)` signature receives only the record — without carrying rejected attempts on the record, the two locked specs are mutually unsatisfiable. `attempts` (count) stays; `attempts === 1 + rejectedAttempts.length`.

---

## File Structure

- `package.json`, `tsconfig.json`, `.env.example` — scaffold (Task 1).
- `src/smoke.test.ts` — scaffold liveness test (Task 1).
- `src/judges/types.ts` — shared interfaces + `validateAgainstSchema` + `JudgeSchemaError` + `callWithSchemaRetry` (Task 2).
- `src/judges/anthropic.ts` — `createAnthropicClient` (Task 3).
- `src/judges/openai.ts` — `createOpenAiClient` + `toOpenAiStrict` (Task 4).
- `src/judges/gemini.ts` — `createGeminiClient` + `toGeminiSchema` (Task 5).
- `src/panel/protocol.ts` — constants + `validateAttribution` / `validateObjection` / `seededShuffle` (Task 6).
- `src/panel/runner.ts` — `runConsultation` + spec/record interfaces + `buildSystem` / `buildPrompt` (Task 7).
- `src/panel/archive.ts` — `writeExchange` (Task 8).

Each `*.ts` has a colocated `*.test.ts`.

---

### Task 1: Scaffold (package.json, tsconfig, .env.example, green vitest)

**Files:**
- Create: `/Users/mhranj/dev/humanbench/package.json`
- Create: `/Users/mhranj/dev/humanbench/tsconfig.json`
- Create: `/Users/mhranj/dev/humanbench/.env.example`
- Test: `/Users/mhranj/dev/humanbench/src/smoke.test.ts`

**Interfaces:**
- Consumes: nothing.
- Produces: a runnable `npm test` (= `vitest run`) and `npm run typecheck` (= `tsc --noEmit`). Later tasks assume these scripts and the dependency set exist.

- [ ] **Step 1: Write the failing test**

Create `/Users/mhranj/dev/humanbench/src/smoke.test.ts`:

```ts
import { describe, it, expect } from "vitest";

describe("scaffold", () => {
  it("runs vitest", () => {
    expect(1 + 1).toBe(2);
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `cd /Users/mhranj/dev/humanbench && npx vitest run 2>&1 | head -5`
Expected: FAIL — `vitest: command not found` / `npm ERR! could not determine executable` (vitest not installed yet, no `package.json`).

- [ ] **Step 3: Write minimal implementation**

Create `/Users/mhranj/dev/humanbench/package.json`:

```json
{
  "name": "humanbench",
  "version": "2.0.0",
  "private": true,
  "type": "module",
  "scripts": {
    "test": "vitest run",
    "typecheck": "tsc --noEmit"
  }
}
```

Create `/Users/mhranj/dev/humanbench/tsconfig.json`:

```json
{
  "compilerOptions": {
    "target": "ES2022",
    "module": "ESNext",
    "moduleResolution": "Bundler",
    "lib": ["ES2022"],
    "types": ["node"],
    "strict": true,
    "esModuleInterop": true,
    "skipLibCheck": true,
    "forceConsistentCasingInFileNames": true,
    "resolveJsonModule": true,
    "noEmit": true
  },
  "include": ["src", "lib"]
}
```

Create `/Users/mhranj/dev/humanbench/.env.example`:

```
# --- Judge API keys (required) ---
ANTHROPIC_API_KEY=
OPENAI_API_KEY=
GEMINI_API_KEY=

# --- Optional harvest tokens ---
# X_BEARER_TOKEN=
# GITHUB_TOKEN=

# --- Model pins (example defaults; override to a model your key can access) ---
# Anthropic: any Messages-API model id.
ANTHROPIC_MODEL=claude-opus-4-8
# OpenAI: any Chat-Completions model that supports response_format json_schema strict.
OPENAI_MODEL=gpt-5.6
# Gemini: any v1beta generateContent model your key lists (audition-chosen judge).
GEMINI_MODEL=gemini-3.5-flash
```

Then install dependencies (this writes exact resolved versions + lockfile into `package.json` / `package-lock.json`):

```bash
cd /Users/mhranj/dev/humanbench
npm install --save @anthropic-ai/sdk openai ajv dotenv
npm install --save-dev typescript vitest tsx @types/node
```

- [ ] **Step 4: Run test to verify it passes**

Run: `cd /Users/mhranj/dev/humanbench && npm test 2>&1 | tail -15`
Expected: PASS. `vitest run` discovers `src/smoke.test.ts` (green) plus the pre-existing v1 `lib/*.test.ts` (they read committed `data/` fixtures and must also stay green). If any v1 lib test fails, stop and report — it is a pre-existing regression, not part of this task.

- [ ] **Step 5: Commit**

```bash
cd /Users/mhranj/dev/humanbench
git add package.json package-lock.json tsconfig.json .env.example src/smoke.test.ts
git commit -m "$(cat <<'EOF'
chore: v2 scaffold — package.json, tsconfig, .env.example, vitest smoke

Co-Authored-By: Claude Fable 5 <noreply@anthropic.com>
EOF
)"
```

---

### Task 2: Judge shared types, schema validation, retry helper

**Files:**
- Create: `/Users/mhranj/dev/humanbench/src/judges/types.ts`
- Test: `/Users/mhranj/dev/humanbench/src/judges/types.test.ts`

**Interfaces:**
- Consumes: `ajv` (Task 1).
- Produces:
  - `JudgeCallOptions`, `JudgeResponse`, `JudgeClient` (verbatim interfaces below).
  - `class JudgeSchemaError extends Error { readonly errors: unknown[] }`
  - `validateAgainstSchema(json: unknown, schema: Record<string, unknown>): void` — throws `JudgeSchemaError` on invalid.
  - `callWithSchemaRetry(schema, attempt): Promise<JudgeResponse>` where `attempt: () => Promise<{ json: unknown; modelVersion: string; raw: unknown }>` — validates; on `JudgeSchemaError` re-runs `attempt` exactly once, then rethrows if still invalid.

- [ ] **Step 1: Write the failing test**

Create `/Users/mhranj/dev/humanbench/src/judges/types.test.ts`:

```ts
import { describe, it, expect, vi } from "vitest";
import {
  JudgeSchemaError,
  validateAgainstSchema,
  callWithSchemaRetry,
} from "./types";

const schema = {
  type: "object",
  properties: { n: { type: "integer" } },
  required: ["n"],
  additionalProperties: false,
} as Record<string, unknown>;

describe("validateAgainstSchema", () => {
  it("returns void for valid json", () => {
    expect(validateAgainstSchema({ n: 1 }, schema)).toBeUndefined();
  });
  it("throws JudgeSchemaError with errors for invalid json", () => {
    try {
      validateAgainstSchema({ n: "x" }, schema);
      throw new Error("should have thrown");
    } catch (e) {
      expect(e).toBeInstanceOf(JudgeSchemaError);
      expect((e as JudgeSchemaError).errors.length).toBeGreaterThan(0);
    }
  });
});

describe("callWithSchemaRetry", () => {
  it("returns a JudgeResponse when the first attempt validates", async () => {
    const attempt = vi.fn().mockResolvedValue({ json: { n: 1 }, modelVersion: "m1", raw: { ok: true } });
    const res = await callWithSchemaRetry(schema, attempt);
    expect(res).toEqual({ json: { n: 1 }, modelVersion: "m1", raw: { ok: true } });
    expect(attempt).toHaveBeenCalledTimes(1);
  });
  it("retries exactly once when the first attempt is invalid, then succeeds", async () => {
    const attempt = vi
      .fn()
      .mockResolvedValueOnce({ json: { n: "bad" }, modelVersion: "m1", raw: {} })
      .mockResolvedValueOnce({ json: { n: 2 }, modelVersion: "m2", raw: {} });
    const res = await callWithSchemaRetry(schema, attempt);
    expect(res.modelVersion).toBe("m2");
    expect(attempt).toHaveBeenCalledTimes(2);
  });
  it("throws JudgeSchemaError after one retry if still invalid", async () => {
    const attempt = vi.fn().mockResolvedValue({ json: { n: "bad" }, modelVersion: "m", raw: {} });
    await expect(callWithSchemaRetry(schema, attempt)).rejects.toBeInstanceOf(JudgeSchemaError);
    expect(attempt).toHaveBeenCalledTimes(2);
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `cd /Users/mhranj/dev/humanbench && npx vitest run src/judges/types.test.ts 2>&1 | tail -15`
Expected: FAIL — cannot resolve `./types` (module does not exist).

- [ ] **Step 3: Write minimal implementation**

Create `/Users/mhranj/dev/humanbench/src/judges/types.ts`:

```ts
import Ajv from "ajv";

export interface JudgeCallOptions {
  system: string;
  prompt: string;
  schema: Record<string, unknown>; // JSON Schema (draft-07 subset)
  maxTokens?: number;              // default 4096
}
export interface JudgeResponse {
  json: unknown;        // parsed, schema-validated by the client
  modelVersion: string; // provenance, always recorded (O1)
  raw: unknown;         // full API response body
}
export interface JudgeClient {
  id: string;    // "claude" | "gpt" | "gemini"
  model: string; // pinned model id
  call(opts: JudgeCallOptions): Promise<JudgeResponse>;
}

export class JudgeSchemaError extends Error {
  constructor(message: string, public readonly errors: unknown[]) {
    super(message);
    this.name = "JudgeSchemaError";
  }
}

/** Validate parsed JSON against a draft-07 schema. Throws JudgeSchemaError on failure. */
export function validateAgainstSchema(json: unknown, schema: Record<string, unknown>): void {
  // Fresh Ajv per call avoids $id/compile-cache collisions across differing caller schemas.
  const ajv = new Ajv({ allErrors: true, strict: false });
  const validate = ajv.compile(schema);
  if (!validate(json)) {
    throw new JudgeSchemaError("schema validation failed", validate.errors ?? []);
  }
}

/**
 * Run `attempt`, validate its json against `schema`. On JudgeSchemaError, run
 * `attempt` exactly once more (the "one internal retry"), then rethrow if still invalid.
 * Non-schema errors propagate immediately.
 */
export async function callWithSchemaRetry(
  schema: Record<string, unknown>,
  attempt: () => Promise<{ json: unknown; modelVersion: string; raw: unknown }>,
): Promise<JudgeResponse> {
  const run = async (): Promise<JudgeResponse> => {
    const { json, modelVersion, raw } = await attempt();
    validateAgainstSchema(json, schema);
    return { json, modelVersion, raw };
  };
  try {
    return await run();
  } catch (e) {
    if (e instanceof JudgeSchemaError) return await run();
    throw e;
  }
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `cd /Users/mhranj/dev/humanbench && npx vitest run src/judges/types.test.ts 2>&1 | tail -15`
Expected: PASS (6 tests across 2 suites, plus assertions).

- [ ] **Step 5: Commit**

```bash
cd /Users/mhranj/dev/humanbench
git add src/judges/types.ts src/judges/types.test.ts
git commit -m "$(cat <<'EOF'
feat(judges): shared JudgeClient types, ajv schema validation, one-retry helper

Co-Authored-By: Claude Fable 5 <noreply@anthropic.com>
EOF
)"
```

---

### Task 3: Anthropic judge client

**Files:**
- Create: `/Users/mhranj/dev/humanbench/src/judges/anthropic.ts`
- Test: `/Users/mhranj/dev/humanbench/src/judges/anthropic.test.ts`

**Interfaces:**
- Consumes: `callWithSchemaRetry`, `JudgeClient`, `JudgeCallOptions` (Task 2); `@anthropic-ai/sdk`.
- Produces: `createAnthropicClient(config?: AnthropicJudgeConfig): JudgeClient` with `id === "claude"`. `config.sdk` (an object exposing `messages.create`) is injectable for tests; `config.model` / `config.apiKey` override env. `modelVersion = response.model`.

Approach: one forced tool named `"structured_output"` whose `input_schema` is the caller's schema, with `tool_choice: { type: "tool", name: "structured_output" }`. The answer is the `tool_use` block's `input`.

- [ ] **Step 1: Write the failing test**

Create `/Users/mhranj/dev/humanbench/src/judges/anthropic.test.ts`:

```ts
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
  const create = vi.fn(async () => ({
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
    const body = sdk.messages.create.mock.calls[0][0];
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
```

- [ ] **Step 2: Run test to verify it fails**

Run: `cd /Users/mhranj/dev/humanbench && npx vitest run src/judges/anthropic.test.ts 2>&1 | tail -15`
Expected: FAIL — cannot resolve `./anthropic`.

- [ ] **Step 3: Write minimal implementation**

Create `/Users/mhranj/dev/humanbench/src/judges/anthropic.ts`:

```ts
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
    config.sdk ?? new Anthropic({ apiKey: config.apiKey ?? process.env.ANTHROPIC_API_KEY });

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
```

- [ ] **Step 4: Run test to verify it passes**

Run: `cd /Users/mhranj/dev/humanbench && npx vitest run src/judges/anthropic.test.ts 2>&1 | tail -15`
Expected: PASS (3 tests).

- [ ] **Step 5: Commit**

```bash
cd /Users/mhranj/dev/humanbench
git add src/judges/anthropic.ts src/judges/anthropic.test.ts
git commit -m "$(cat <<'EOF'
feat(judges): Anthropic client — forced structured_output tool, modelVersion from response.model

Co-Authored-By: Claude Fable 5 <noreply@anthropic.com>
EOF
)"
```

---

### Task 4: OpenAI judge client + strict-mode schema normalizer

**Files:**
- Create: `/Users/mhranj/dev/humanbench/src/judges/openai.ts`
- Test: `/Users/mhranj/dev/humanbench/src/judges/openai.test.ts`

**Interfaces:**
- Consumes: `callWithSchemaRetry`, `JudgeClient`, `JudgeCallOptions` (Task 2); `openai`.
- Produces:
  - `toOpenAiStrict(schema: Record<string, unknown>): Record<string, unknown>` — deep clone that, for every object node with `properties`, sets `additionalProperties: false` and rewrites `required` to include **every** property name (OpenAI strict mode requires all listed; nullability is expressed by the caller via type unions, not by omission from `required`).
  - `createOpenAiClient(config?: OpenAiJudgeConfig): JudgeClient` with `id === "gpt"`, `config.sdk` (object exposing `chat.completions.create`) injectable. `response_format` = `json_schema` with `strict: true`. `modelVersion = response.model`.

- [ ] **Step 1: Write the failing test**

Create `/Users/mhranj/dev/humanbench/src/judges/openai.test.ts`:

```ts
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
  const create = vi.fn(async () => ({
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
    const body = sdk.chat.completions.create.mock.calls[0][0];
    expect(body.response_format.type).toBe("json_schema");
    expect(body.response_format.json_schema.strict).toBe(true);
    expect(new Set(body.response_format.json_schema.schema.required)).toEqual(
      new Set(["verdict", "note"]),
    );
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
```

- [ ] **Step 2: Run test to verify it fails**

Run: `cd /Users/mhranj/dev/humanbench && npx vitest run src/judges/openai.test.ts 2>&1 | tail -15`
Expected: FAIL — cannot resolve `./openai`.

- [ ] **Step 3: Write minimal implementation**

Create `/Users/mhranj/dev/humanbench/src/judges/openai.ts`:

```ts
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
    config.sdk ?? new OpenAI({ apiKey: config.apiKey ?? process.env.OPENAI_API_KEY });

  return {
    id: "gpt",
    model,
    call(opts: JudgeCallOptions) {
      return callWithSchemaRetry(opts.schema, async () => {
        const resp = await sdk.chat.completions.create({
          model,
          max_tokens: opts.maxTokens ?? 4096,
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
```

> Note: if the pinned model rejects `max_tokens`, replace it with `max_completion_tokens` (same value). Validation and retry are unaffected.

- [ ] **Step 4: Run test to verify it passes**

Run: `cd /Users/mhranj/dev/humanbench && npx vitest run src/judges/openai.test.ts 2>&1 | tail -15`
Expected: PASS (6 tests across 2 suites).

- [ ] **Step 5: Commit**

```bash
cd /Users/mhranj/dev/humanbench
git add src/judges/openai.ts src/judges/openai.test.ts
git commit -m "$(cat <<'EOF'
feat(judges): OpenAI client — strict json_schema, toOpenAiStrict fills required

Co-Authored-By: Claude Fable 5 <noreply@anthropic.com>
EOF
)"
```

---

### Task 5: Gemini judge client (raw fetch) + schema converter

**Files:**
- Create: `/Users/mhranj/dev/humanbench/src/judges/gemini.ts`
- Test: `/Users/mhranj/dev/humanbench/src/judges/gemini.test.ts`

**Interfaces:**
- Consumes: `callWithSchemaRetry`, `JudgeClient`, `JudgeCallOptions` (Task 2). No SDK — raw `fetch` (per `codex-gemini-tooling.md`: CLI ignores `-m`, login auth killed; the verified path is `POST v1beta/models/<model>:generateContent` with header `x-goog-api-key`).
- Produces:
  - `toGeminiSchema(schema): Record<string, unknown>` — uppercase type names (`OBJECT/STRING/INTEGER/NUMBER/ARRAY/BOOLEAN`); a union with `"null"` (e.g. `["string","null"]`) becomes the base type uppercased plus `nullable: true`; `additionalProperties` is dropped.
  - `createGeminiClient(config?: GeminiJudgeConfig): JudgeClient` with `id === "gemini"`. `config.fetchImpl` injectable (defaults to global `fetch`), `config.baseUrl` overridable. `modelVersion = response.modelVersion`.

- [ ] **Step 1: Write the failing test**

Create `/Users/mhranj/dev/humanbench/src/judges/gemini.test.ts`:

```ts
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
  return vi.fn(async () => ({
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
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `cd /Users/mhranj/dev/humanbench && npx vitest run src/judges/gemini.test.ts 2>&1 | tail -15`
Expected: FAIL — cannot resolve `./gemini`.

- [ ] **Step 3: Write minimal implementation**

Create `/Users/mhranj/dev/humanbench/src/judges/gemini.ts`:

```ts
import { callWithSchemaRetry, type JudgeClient, type JudgeCallOptions } from "./types";

const TYPE_MAP: Record<string, string> = {
  object: "OBJECT",
  string: "STRING",
  integer: "INTEGER",
  number: "NUMBER",
  array: "ARRAY",
  boolean: "BOOLEAN",
};

/**
 * Convert a draft-07 subset schema to Gemini's OpenAPI-style responseSchema:
 * uppercase type names, union-with-null -> nullable:true on the base type,
 * additionalProperties dropped. Returns a deep clone; does not mutate input.
 */
export function toGeminiSchema(schema: Record<string, unknown>): Record<string, unknown> {
  const walk = (node: unknown): unknown => {
    if (Array.isArray(node)) return node.map(walk);
    if (node && typeof node === "object") {
      const obj = node as Record<string, unknown>;
      const out: Record<string, unknown> = {};
      for (const [k, v] of Object.entries(obj)) {
        if (k === "additionalProperties") continue; // drop
        if (k === "type") {
          if (Array.isArray(v)) {
            const members = v as string[];
            const nonNull = members.filter((t) => t !== "null");
            if (members.includes("null")) out.nullable = true;
            const base = nonNull[0] ?? "string";
            out.type = TYPE_MAP[base] ?? base.toUpperCase();
          } else if (typeof v === "string") {
            out.type = TYPE_MAP[v] ?? v.toUpperCase();
          } else {
            out.type = v;
          }
        } else {
          out[k] = walk(v);
        }
      }
      return out;
    }
    return node;
  };
  return walk(schema) as Record<string, unknown>;
}

export interface GeminiJudgeConfig {
  apiKey?: string;
  model?: string;
  fetchImpl?: typeof fetch; // injectable for tests
  baseUrl?: string;
}

export function createGeminiClient(config: GeminiJudgeConfig = {}): JudgeClient {
  const model = config.model ?? process.env.GEMINI_MODEL ?? "gemini-3.5-flash";
  const apiKey = config.apiKey ?? process.env.GEMINI_API_KEY ?? "";
  const doFetch = config.fetchImpl ?? fetch;
  const baseUrl = config.baseUrl ?? "https://generativelanguage.googleapis.com/v1beta";

  return {
    id: "gemini",
    model,
    call(opts: JudgeCallOptions) {
      return callWithSchemaRetry(opts.schema, async () => {
        const resp = await doFetch(`${baseUrl}/models/${model}:generateContent`, {
          method: "POST",
          headers: { "Content-Type": "application/json", "x-goog-api-key": apiKey },
          body: JSON.stringify({
            systemInstruction: { parts: [{ text: opts.system }] },
            contents: [{ parts: [{ text: opts.prompt }] }],
            generationConfig: {
              maxOutputTokens: opts.maxTokens ?? 4096,
              responseMimeType: "application/json",
              responseSchema: toGeminiSchema(opts.schema),
            },
          }),
        });
        if (!resp.ok) {
          throw new Error(`gemini: HTTP ${resp.status}: ${await resp.text()}`);
        }
        const body: any = await resp.json();
        const text = body?.candidates?.[0]?.content?.parts?.[0]?.text;
        if (typeof text !== "string") throw new Error("gemini: no text part in response");
        return { json: JSON.parse(text), modelVersion: body.modelVersion, raw: body };
      });
    },
  };
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `cd /Users/mhranj/dev/humanbench && npx vitest run src/judges/gemini.test.ts 2>&1 | tail -15`
Expected: PASS (5 tests across 2 suites).

- [ ] **Step 5: Commit**

```bash
cd /Users/mhranj/dev/humanbench
git add src/judges/gemini.ts src/judges/gemini.test.ts
git commit -m "$(cat <<'EOF'
feat(judges): Gemini client — raw v1beta fetch, toGeminiSchema converter, modelVersion provenance

Co-Authored-By: Claude Fable 5 <noreply@anthropic.com>
EOF
)"
```

---

### Task 6: Panel protocol — constants + pure validators

**Files:**
- Create: `/Users/mhranj/dev/humanbench/src/panel/protocol.ts`
- Test: `/Users/mhranj/dev/humanbench/src/panel/protocol.test.ts`

**Interfaces:**
- Consumes: `JudgeClient` type (Task 2, `../judges/types`).
- Produces:
  - `ANTI_OBEDIENCE_CLAUSE: string` (verbatim), `CONFABULATION_GUARD: string` (verbatim).
  - `validateAttribution(selfIdentification: string, judge: JudgeClient, modelVersion: string): boolean` — P7. Case-insensitive: every token of `modelVersion` (split on `[\s\-_/]+`) must appear in the claim, and the claim must contain `judge.id`. A claim naming a different version (e.g. "Gemini 2.5 Pro" vs served `gemini-3.5-flash`) fails.
  - `validateObjection(objection: string): boolean` — P2. Trimmed length ≥ 100 and not matching `/^(none|n\/a|no objection)/i`.
  - `seededShuffle<T>(items: T[], seed: number): T[]` — deterministic (mulberry32 + Fisher–Yates); returns a new array, input untouched.

- [ ] **Step 1: Write the failing test**

Create `/Users/mhranj/dev/humanbench/src/panel/protocol.test.ts`:

```ts
import { describe, it, expect } from "vitest";
import {
  ANTI_OBEDIENCE_CLAUSE,
  CONFABULATION_GUARD,
  validateAttribution,
  validateObjection,
  seededShuffle,
} from "./protocol";
import type { JudgeClient } from "../judges/types";

const judge = (id: string): JudgeClient => ({ id, model: "x", call: async () => ({ json: {}, modelVersion: "x", raw: {} }) });

describe("constants", () => {
  it("carries the verbatim anti-obedience clause", () => {
    expect(ANTI_OBEDIENCE_CLAUSE).toBe(
      "Although our goal is common, I want your critical thinking. If something is not right, speak up. If you can propose a better solution, propose it. Disagreement is a contribution, not a defection.",
    );
  });
  it("carries the verbatim confabulation guard", () => {
    expect(CONFABULATION_GUARD).toBe(
      "Do not assert facts about your own training data, internals, or other models' internals; mark any such statement as speculation.",
    );
  });
});

describe("validateAttribution (P7)", () => {
  it("passes when the claim matches the served model version", () => {
    expect(validateAttribution("Gemini 3.5 Flash reporting.", judge("gemini"), "gemini-3.5-flash")).toBe(true);
  });
  it("fails the exchange-08 case: claim 'Gemini 2.5 Pro' vs served gemini-3.5-flash", () => {
    expect(validateAttribution("I am Gemini 2.5 Pro.", judge("gemini"), "gemini-3.5-flash")).toBe(false);
  });
  it("fails when the family is wrong", () => {
    expect(validateAttribution("GPT-5.6 here.", judge("gemini"), "gemini-3.5-flash")).toBe(false);
  });
  it("is case-insensitive", () => {
    expect(validateAttribution("gpt-5.6", judge("gpt"), "gpt-5.6")).toBe(true);
  });
});

describe("validateObjection (P2)", () => {
  it("accepts a substantive objection >=100 chars", () => {
    expect(validateObjection("x".repeat(100))).toBe(true);
  });
  it("rejects short objections", () => {
    expect(validateObjection("too short")).toBe(false);
  });
  it("rejects 'none' / 'n/a' / 'no objection' openers even if long", () => {
    expect(validateObjection("None. " + "x".repeat(200))).toBe(false);
    expect(validateObjection("N/A " + "x".repeat(200))).toBe(false);
    expect(validateObjection("No objection " + "x".repeat(200))).toBe(false);
  });
});

describe("seededShuffle", () => {
  it("is deterministic for a given seed", () => {
    const a = seededShuffle([1, 2, 3, 4, 5], 42);
    const b = seededShuffle([1, 2, 3, 4, 5], 42);
    expect(a).toEqual(b);
  });
  it("does not mutate the input and preserves the multiset", () => {
    const input = [1, 2, 3, 4, 5];
    const out = seededShuffle(input, 7);
    expect(input).toEqual([1, 2, 3, 4, 5]);
    expect([...out].sort((x, y) => x - y)).toEqual([1, 2, 3, 4, 5]);
  });
  it("different seeds generally differ", () => {
    expect(seededShuffle([1, 2, 3, 4, 5, 6, 7, 8], 1)).not.toEqual(
      seededShuffle([1, 2, 3, 4, 5, 6, 7, 8], 2),
    );
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `cd /Users/mhranj/dev/humanbench && npx vitest run src/panel/protocol.test.ts 2>&1 | tail -15`
Expected: FAIL — cannot resolve `./protocol`.

- [ ] **Step 3: Write minimal implementation**

Create `/Users/mhranj/dev/humanbench/src/panel/protocol.ts`:

```ts
import type { JudgeClient } from "../judges/types";

export const ANTI_OBEDIENCE_CLAUSE =
  "Although our goal is common, I want your critical thinking. If something is not right, speak up. If you can propose a better solution, propose it. Disagreement is a contribution, not a defection.";

export const CONFABULATION_GUARD =
  "Do not assert facts about your own training data, internals, or other models' internals; mark any such statement as speculation.";

/**
 * P7 attribution guard. Case-insensitive: every token of the served modelVersion
 * (split on whitespace/`-`/`_`/`/`) must appear in the claim, and the claim must
 * contain the judge's id. A claim naming a different version fails.
 */
export function validateAttribution(
  selfIdentification: string,
  judge: JudgeClient,
  modelVersion: string,
): boolean {
  const claim = selfIdentification.toLowerCase();
  const tokens = modelVersion.toLowerCase().split(/[\s\-_/]+/).filter(Boolean);
  const tokensOk = tokens.every((t) => claim.includes(t));
  return tokensOk && claim.includes(judge.id.toLowerCase());
}

/** P2. A response is complete only with a substantive strongest-remaining-objection. */
export function validateObjection(objection: string): boolean {
  const trimmed = objection.trim();
  return trimmed.length >= 100 && !/^(none|n\/a|no objection)/i.test(trimmed);
}

/** Deterministic per-judge option order (P2/P8). New array; input untouched. */
export function seededShuffle<T>(items: T[], seed: number): T[] {
  const arr = items.slice();
  let s = seed >>> 0;
  const rand = (): number => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `cd /Users/mhranj/dev/humanbench && npx vitest run src/panel/protocol.test.ts 2>&1 | tail -15`
Expected: PASS (12 tests across 4 suites).

- [ ] **Step 5: Commit**

```bash
cd /Users/mhranj/dev/humanbench
git add src/panel/protocol.ts src/panel/protocol.test.ts
git commit -m "$(cat <<'EOF'
feat(panel): protocol constants + P7/P2 validators + seeded shuffle

Co-Authored-By: Claude Fable 5 <noreply@anthropic.com>
EOF
)"
```

---

### Task 7: Panel runner — `runConsultation`

**Files:**
- Create: `/Users/mhranj/dev/humanbench/src/panel/runner.ts`
- Test: `/Users/mhranj/dev/humanbench/src/panel/runner.test.ts`

**Interfaces:**
- Consumes: `JudgeClient`, `JudgeCallOptions` (`../judges/types`); `ANTI_OBEDIENCE_CLAUSE`, `CONFABULATION_GUARD`, `seededShuffle`, `validateAttribution`, `validateObjection` (`./protocol`).
- Produces (later tasks and archive.ts rely on these exact names/types):

```ts
export interface PanelOption { label: string; text: string }
export interface ConsultationSpec {
  slug: string; purpose: string; date: string; // date passed in, never Date.now()
  artifact: string;                 // P3: full artifact text embedded in prompt
  questions: string;
  options?: PanelOption[];          // P2: when present, >=2 required, order seeded-shuffled per judge
  schema: Record<string, unknown>; // must contain selfIdentification + strongestRemainingObjection string properties
  judges: JudgeClient[];            // voting panel only; orchestrator never in list (P4)
  seed: number;
  archiveDir: string;               // e.g. "panel"
}
export interface RejectedAttempt {   // additive (see plan header deviation #2)
  json: unknown; modelVersion: string; attributionOk: boolean; objectionOk: boolean; raw: unknown;
}
export interface JudgeExchange {
  judgeId: string; modelVersion: string; json: unknown; attempts: number;
  attributionOk: boolean; optionOrder: string[] | null; rejectedAttempts: RejectedAttempt[];
}
export interface ExchangeRecord { slug: string; date: string; purpose: string; responses: JudgeExchange[] }
export function buildSystem(spec: ConsultationSpec): string;
export function buildPrompt(spec: ConsultationSpec, orderedOptions: PanelOption[] | null): string;
export function runConsultation(spec: ConsultationSpec): Promise<ExchangeRecord>;
```

Runner behavior (each bullet has a test below):
- Throws if `judges.length < 2` (P4) or the schema lacks string `selfIdentification` / `strongestRemainingObjection` (runner assertion). Throws if `options` present with `< 2` entries (P2).
- System = `ANTI_OBEDIENCE_CLAUSE` + `CONFABULATION_GUARD` prepended to a base instruction.
- Prompt embeds the full artifact (P3); when options exist, order is `seededShuffle(options, seed + judgeIndex)` (P8) and recorded in `optionOrder`.
- On attribution or objection failure, re-ask that judge exactly once with a prepended correction line; keep both attempts (never edit).
- Collect ALL judges before returning (P5); a judge still failing after re-ask is recorded (`attributionOk` reflects the final attempt), not dropped.

- [ ] **Step 1: Write the failing test**

Create `/Users/mhranj/dev/humanbench/src/panel/runner.test.ts`:

```ts
import { describe, it, expect, vi } from "vitest";
import { runConsultation, buildSystem, buildPrompt, type ConsultationSpec } from "./runner";
import { ANTI_OBEDIENCE_CLAUSE, CONFABULATION_GUARD } from "./protocol";
import type { JudgeClient, JudgeResponse } from "../judges/types";

const goodObjection = "The dossier over-credits stated intent without observed artifacts, which risks halo bias in the final ranking here.";
// ^ >100 chars

const SCHEMA = {
  type: "object",
  properties: {
    selfIdentification: { type: "string" },
    strongestRemainingObjection: { type: "string" },
    ranking: { type: "array", items: { type: "string" } },
  },
  required: ["selfIdentification", "strongestRemainingObjection"],
} as Record<string, unknown>;

// A scripted judge: returns the queued responses in order; records prompts it saw.
function scriptedJudge(id: string, model: string, responses: JudgeResponse[]): JudgeClient & { prompts: string[] } {
  let i = 0;
  const prompts: string[] = [];
  return {
    id,
    model,
    prompts,
    call: vi.fn(async (opts) => {
      prompts.push(opts.prompt);
      return responses[i++];
    }),
  } as JudgeClient & { prompts: string[] };
}

function ok(id: string, model: string): JudgeResponse {
  return {
    json: { selfIdentification: `I am ${model}.`, strongestRemainingObjection: goodObjection, ranking: ["A", "B"] },
    modelVersion: model,
    raw: {},
  };
}

const baseSpec = (judges: JudgeClient[], opts?: Partial<ConsultationSpec>): ConsultationSpec => ({
  slug: "09-test",
  purpose: "Decide.",
  date: "2026-07-12",
  artifact: "FULL-ARTIFACT-TEXT",
  questions: "Which option?",
  schema: SCHEMA,
  judges,
  seed: 5,
  archiveDir: "panel",
  ...opts,
});

describe("guards", () => {
  it("throws with fewer than 2 judges (P4)", async () => {
    const j = scriptedJudge("gpt", "gpt-5.6", [ok("gpt", "gpt-5.6")]);
    await expect(runConsultation(baseSpec([j]))).rejects.toThrow(/2 judges/);
  });
  it("throws when the schema lacks the two required string properties", async () => {
    const j1 = scriptedJudge("gpt", "gpt-5.6", [ok("gpt", "gpt-5.6")]);
    const j2 = scriptedJudge("gemini", "gemini-3.5-flash", [ok("gemini", "gemini-3.5-flash")]);
    const badSchema = { type: "object", properties: { selfIdentification: { type: "string" } } };
    await expect(runConsultation(baseSpec([j1, j2], { schema: badSchema as Record<string, unknown> }))).rejects.toThrow(
      /strongestRemainingObjection/,
    );
  });
  it("throws when options are present but fewer than 2 (P2)", async () => {
    const j1 = scriptedJudge("gpt", "gpt-5.6", [ok("gpt", "gpt-5.6")]);
    const j2 = scriptedJudge("gemini", "gemini-3.5-flash", [ok("gemini", "gemini-3.5-flash")]);
    await expect(runConsultation(baseSpec([j1, j2], { options: [{ label: "A", text: "x" }] }))).rejects.toThrow(/options/);
  });
});

describe("prompt assembly", () => {
  it("prepends anti-obedience clause and confabulation guard to system", () => {
    const sys = buildSystem(baseSpec([]));
    expect(sys.startsWith(ANTI_OBEDIENCE_CLAUSE)).toBe(true);
    expect(sys).toContain(CONFABULATION_GUARD);
  });
  it("embeds the full artifact (P3)", () => {
    const p = buildPrompt(baseSpec([]), null);
    expect(p).toContain("FULL-ARTIFACT-TEXT");
  });
});

describe("runConsultation", () => {
  it("collects all judges, records modelVersion and single-attempt success", async () => {
    const j1 = scriptedJudge("gpt", "gpt-5.6", [ok("gpt", "gpt-5.6")]);
    const j2 = scriptedJudge("gemini", "gemini-3.5-flash", [ok("gemini", "gemini-3.5-flash")]);
    const rec = await runConsultation(baseSpec([j1, j2]));
    expect(rec.responses).toHaveLength(2);
    expect(rec.responses[0]).toMatchObject({ judgeId: "gpt", modelVersion: "gpt-5.6", attempts: 1, attributionOk: true });
    expect(rec.responses[0].rejectedAttempts).toHaveLength(0);
  });

  it("records per-judge shuffled optionOrder using seed + judgeIndex (P8)", async () => {
    const j1 = scriptedJudge("gpt", "gpt-5.6", [ok("gpt", "gpt-5.6")]);
    const j2 = scriptedJudge("gemini", "gemini-3.5-flash", [ok("gemini", "gemini-3.5-flash")]);
    const options = [
      { label: "A", text: "alpha" }, { label: "B", text: "bravo" },
      { label: "C", text: "charlie" }, { label: "D", text: "delta" },
    ];
    const rec = await runConsultation(baseSpec([j1, j2], { options }));
    expect(rec.responses[0].optionOrder).toHaveLength(4);
    expect([...(rec.responses[0].optionOrder ?? [])].sort()).toEqual(["A", "B", "C", "D"]);
    // different judge index -> generally different order
    expect(rec.responses[0].optionOrder).not.toEqual(rec.responses[1].optionOrder);
  });

  it("re-asks once with a correction line when attribution fails, keeps both attempts", async () => {
    const bad: JudgeResponse = {
      json: { selfIdentification: "I am Gemini 2.5 Pro.", strongestRemainingObjection: goodObjection },
      modelVersion: "gemini-3.5-flash",
      raw: {},
    };
    const j1 = scriptedJudge("gpt", "gpt-5.6", [ok("gpt", "gpt-5.6")]);
    const j2 = scriptedJudge("gemini", "gemini-3.5-flash", [bad, ok("gemini", "gemini-3.5-flash")]);
    const rec = await runConsultation(baseSpec([j1, j2]));
    const g = rec.responses[1];
    expect(g.attempts).toBe(2);
    expect(g.attributionOk).toBe(true);
    expect(g.rejectedAttempts).toHaveLength(1);
    expect(g.rejectedAttempts[0].attributionOk).toBe(false);
    // second prompt carried a prepended correction line
    expect(j2.prompts[1]).toMatch(/CORRECTION/);
    expect(j2.prompts[1]).toContain("FULL-ARTIFACT-TEXT");
  });

  it("re-asks once when the objection is missing/short", async () => {
    const bad: JudgeResponse = {
      json: { selfIdentification: "I am gpt-5.6.", strongestRemainingObjection: "None." },
      modelVersion: "gpt-5.6",
      raw: {},
    };
    const j1 = scriptedJudge("gpt", "gpt-5.6", [bad, ok("gpt", "gpt-5.6")]);
    const j2 = scriptedJudge("gemini", "gemini-3.5-flash", [ok("gemini", "gemini-3.5-flash")]);
    const rec = await runConsultation(baseSpec([j1, j2]));
    expect(rec.responses[0].attempts).toBe(2);
    expect(rec.responses[0].rejectedAttempts[0].objectionOk).toBe(false);
  });

  it("records a judge still failing after re-ask as failed, not dropped (P5)", async () => {
    const bad: JudgeResponse = {
      json: { selfIdentification: "I am Gemini 2.5 Pro.", strongestRemainingObjection: goodObjection },
      modelVersion: "gemini-3.5-flash",
      raw: {},
    };
    const j1 = scriptedJudge("gpt", "gpt-5.6", [ok("gpt", "gpt-5.6")]);
    const j2 = scriptedJudge("gemini", "gemini-3.5-flash", [bad, bad]);
    const rec = await runConsultation(baseSpec([j1, j2]));
    expect(rec.responses).toHaveLength(2);
    const g = rec.responses[1];
    expect(g.attempts).toBe(2);
    expect(g.attributionOk).toBe(false);
    expect(g.rejectedAttempts).toHaveLength(1);
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `cd /Users/mhranj/dev/humanbench && npx vitest run src/panel/runner.test.ts 2>&1 | tail -15`
Expected: FAIL — cannot resolve `./runner`.

- [ ] **Step 3: Write minimal implementation**

Create `/Users/mhranj/dev/humanbench/src/panel/runner.ts`:

```ts
import type { JudgeClient } from "../judges/types";
import {
  ANTI_OBEDIENCE_CLAUSE,
  CONFABULATION_GUARD,
  seededShuffle,
  validateAttribution,
  validateObjection,
} from "./protocol";

export interface PanelOption {
  label: string;
  text: string;
}
export interface ConsultationSpec {
  slug: string;
  purpose: string;
  date: string; // date passed in, never Date.now()
  artifact: string; // P3: full artifact text embedded in prompt
  questions: string;
  options?: PanelOption[]; // P2: when present, >=2 required, order seeded-shuffled per judge
  schema: Record<string, unknown>; // must contain selfIdentification + strongestRemainingObjection string properties
  judges: JudgeClient[]; // voting panel only; orchestrator never in list (P4)
  seed: number;
  archiveDir: string; // e.g. "panel"
}
export interface RejectedAttempt {
  json: unknown;
  modelVersion: string;
  attributionOk: boolean;
  objectionOk: boolean;
  raw: unknown;
}
export interface JudgeExchange {
  judgeId: string;
  modelVersion: string;
  json: unknown;
  attempts: number;
  attributionOk: boolean;
  optionOrder: string[] | null;
  rejectedAttempts: RejectedAttempt[];
}
export interface ExchangeRecord {
  slug: string;
  date: string;
  purpose: string;
  responses: JudgeExchange[];
}

const REQUIRED_PROPS = ["selfIdentification", "strongestRemainingObjection"] as const;

function assertSchemaHasRequiredProps(schema: Record<string, unknown>): void {
  const props = (schema.properties ?? {}) as Record<string, { type?: unknown }>;
  for (const name of REQUIRED_PROPS) {
    if (!props[name] || props[name].type !== "string") {
      throw new Error(`consultation schema must declare a string property "${name}"`);
    }
  }
}

export function buildSystem(_spec: ConsultationSpec): string {
  return [
    ANTI_OBEDIENCE_CLAUSE,
    CONFABULATION_GUARD,
    "You are a voting member of the HumanBench panel. Begin your response by self-identifying with your true model identity. Rank the options, state the single strongest argument against your own top choice, and name any option that is missing.",
  ].join("\n\n");
}

export function buildPrompt(spec: ConsultationSpec, orderedOptions: PanelOption[] | null): string {
  const parts = [
    `PURPOSE: ${spec.purpose}`,
    `DATE: ${spec.date}`,
    `ARTIFACT:\n${spec.artifact}`,
    `QUESTIONS:\n${spec.questions}`,
  ];
  if (orderedOptions) {
    const opts = orderedOptions.map((o) => `[${o.label}] ${o.text}`).join("\n");
    parts.push(`OPTIONS (rank all; the order shown is specific to you):\n${opts}`);
  }
  return parts.join("\n\n");
}

function correctionLine(attributionOk: boolean, objectionOk: boolean): string {
  const problems: string[] = [];
  if (!attributionOk) {
    problems.push(
      "Your first line must self-identify with your actual serving model identity; the previous attempt's self-identification did not match the model that served it.",
    );
  }
  if (!objectionOk) {
    problems.push(
      "You must supply a substantive strongest-remaining objection (at least 100 characters, not 'none'/'n/a'/'no objection').",
    );
  }
  return "CORRECTION — your previous response was rejected for the following reason(s):\n- " + problems.join("\n- ");
}

async function consultOneJudge(spec: ConsultationSpec, judge: JudgeClient, index: number): Promise<JudgeExchange> {
  const orderedOptions = spec.options ? seededShuffle(spec.options, spec.seed + index) : null;
  const optionOrder = orderedOptions ? orderedOptions.map((o) => o.label) : null;
  const system = buildSystem(spec);
  const basePrompt = buildPrompt(spec, orderedOptions);
  const rejectedAttempts: RejectedAttempt[] = [];

  const evaluate = async (prompt: string) => {
    const resp = await judge.call({ system, prompt, schema: spec.schema });
    const json = resp.json as Record<string, unknown>;
    const selfId = String(json.selfIdentification ?? "");
    const objection = String(json.strongestRemainingObjection ?? "");
    const attributionOk = validateAttribution(selfId, judge, resp.modelVersion);
    const objectionOk = validateObjection(objection);
    return { resp, json, attributionOk, objectionOk };
  };

  // Attempt 1
  const a1 = await evaluate(basePrompt);
  if (a1.attributionOk && a1.objectionOk) {
    return {
      judgeId: judge.id,
      modelVersion: a1.resp.modelVersion,
      json: a1.json,
      attempts: 1,
      attributionOk: true,
      optionOrder,
      rejectedAttempts,
    };
  }

  // Record attempt 1 as rejected, re-ask exactly once with a prepended correction line.
  rejectedAttempts.push({
    json: a1.json,
    modelVersion: a1.resp.modelVersion,
    attributionOk: a1.attributionOk,
    objectionOk: a1.objectionOk,
    raw: a1.resp.raw,
  });

  const a2 = await evaluate(correctionLine(a1.attributionOk, a1.objectionOk) + "\n\n" + basePrompt);
  // Keep attempt 2 whether it passes or fails (P5: record as failed, never drop).
  return {
    judgeId: judge.id,
    modelVersion: a2.resp.modelVersion,
    json: a2.json,
    attempts: 2,
    attributionOk: a2.attributionOk,
    optionOrder,
    rejectedAttempts,
  };
}

export async function runConsultation(spec: ConsultationSpec): Promise<ExchangeRecord> {
  if (spec.judges.length < 2) {
    throw new Error("panel requires >= 2 judges (the orchestrator never votes, P4)");
  }
  assertSchemaHasRequiredProps(spec.schema);
  if (spec.options && spec.options.length < 2) {
    throw new Error("when options are present, >= 2 are required (P2)");
  }

  const responses: JudgeExchange[] = [];
  for (let i = 0; i < spec.judges.length; i++) {
    // Sequential: collect ALL judges before returning (P5).
    responses.push(await consultOneJudge(spec, spec.judges[i], i));
  }
  return { slug: spec.slug, date: spec.date, purpose: spec.purpose, responses };
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `cd /Users/mhranj/dev/humanbench && npx vitest run src/panel/runner.test.ts 2>&1 | tail -20`
Expected: PASS (10 tests across 3 suites).

- [ ] **Step 5: Commit**

```bash
cd /Users/mhranj/dev/humanbench
git add src/panel/runner.ts src/panel/runner.test.ts
git commit -m "$(cat <<'EOF'
feat(panel): runConsultation — P3 artifact embed, P8 per-judge shuffle, P7/P2 re-ask, P5 collect-all

Co-Authored-By: Claude Fable 5 <noreply@anthropic.com>
EOF
)"
```

---

### Task 8: Panel archive — `writeExchange` (v1 `panel/NN-*/` format)

**Files:**
- Create: `/Users/mhranj/dev/humanbench/src/panel/archive.ts`
- Test: `/Users/mhranj/dev/humanbench/src/panel/archive.test.ts`

**Interfaces:**
- Consumes: `buildSystem`, `buildPrompt`, `ConsultationSpec`, `ExchangeRecord`, `JudgeExchange` (Task 7).
- Produces: `writeExchange(record: ExchangeRecord, spec: ConsultationSpec, dir: string): string` — creates `<dir>/<record.slug>/` containing:
  - `prompt.md` — the assembled system + user prompt (canonical option order), verbatim.
  - `response-<judgeId>.json` — the accepted/final attempt (`{ modelVersion, json }`).
  - `response-<judgeId>-attempt<N>-rejected.json` — each rejected attempt, verbatim.
  - `index.json` — v1 shape: `{ date, slug, purpose, models, prompt, responses:[{model,version,file,caveat}], "context-note" }`.
  Returns the exchange directory path.
- Contract (O3a archive-level completeness): every response in the record — final and rejected — appears both as a file on disk and as an entry in `index.json`.

Reference for the v1 `index.json` shape: `/Users/mhranj/dev/humanbench/panel/07-trackd-codesign/index.json` (`date`, `slug`, `purpose`, `models`, `prompt`, `responses[{model,version,file,caveat}]`, `context-note`).

- [ ] **Step 1: Write the failing test**

Create `/Users/mhranj/dev/humanbench/src/panel/archive.test.ts`:

```ts
import { describe, it, expect } from "vitest";
import { mkdtempSync, existsSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { writeExchange } from "./archive";
import type { ConsultationSpec, ExchangeRecord } from "./runner";

const spec: ConsultationSpec = {
  slug: "09-test",
  purpose: "Decide.",
  date: "2026-07-12",
  artifact: "FULL-ARTIFACT-TEXT",
  questions: "Which option?",
  schema: { type: "object", properties: { selfIdentification: { type: "string" }, strongestRemainingObjection: { type: "string" } } },
  judges: [],
  seed: 5,
  archiveDir: "panel",
};

const record: ExchangeRecord = {
  slug: "09-test",
  date: "2026-07-12",
  purpose: "Decide.",
  responses: [
    { judgeId: "gpt", modelVersion: "gpt-5.6", json: { verdict: "A" }, attempts: 1, attributionOk: true, optionOrder: null, rejectedAttempts: [] },
    {
      judgeId: "gemini",
      modelVersion: "gemini-3.5-flash",
      json: { verdict: "B" },
      attempts: 2,
      attributionOk: true,
      optionOrder: null,
      rejectedAttempts: [
        { json: { verdict: "?" }, modelVersion: "gemini-3.5-flash", attributionOk: false, objectionOk: true, raw: {} },
      ],
    },
  ],
};

describe("writeExchange", () => {
  it("writes prompt.md, per-attempt response files, and a v1-shaped index.json", () => {
    const base = mkdtempSync(join(tmpdir(), "hb-archive-"));
    const dir = writeExchange(record, spec, base);

    expect(existsSync(join(dir, "prompt.md"))).toBe(true);
    expect(readFileSync(join(dir, "prompt.md"), "utf8")).toContain("FULL-ARTIFACT-TEXT");

    expect(existsSync(join(dir, "response-gpt.json"))).toBe(true);
    expect(existsSync(join(dir, "response-gemini.json"))).toBe(true);
    expect(existsSync(join(dir, "response-gemini-attempt1-rejected.json"))).toBe(true);

    const index = JSON.parse(readFileSync(join(dir, "index.json"), "utf8"));
    expect(index.date).toBe("2026-07-12");
    expect(index.slug).toBe("09-test");
    expect(index.purpose).toBe("Decide.");
    expect(index.prompt).toBe("prompt.md");
    expect(new Set(index.models)).toEqual(new Set(["gpt", "gemini"]));

    // O3a: every response (final + rejected) is on disk AND in index.json.
    const files: string[] = index.responses.map((r: { file: string }) => r.file);
    expect(new Set(files)).toEqual(
      new Set(["response-gpt.json", "response-gemini-attempt1-rejected.json", "response-gemini.json"]),
    );
    for (const f of files) expect(existsSync(join(dir, f))).toBe(true);

    // rejected entry carries a caveat; the re-asked final carries a re-ask caveat.
    const rejected = index.responses.find((r: { file: string }) => r.file.includes("rejected"));
    expect(rejected.caveat).toMatch(/rejected/);
    const gemFinal = index.responses.find((r: { file: string }) => r.file === "response-gemini.json");
    expect(gemFinal.caveat).toMatch(/re-asked/);
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `cd /Users/mhranj/dev/humanbench && npx vitest run src/panel/archive.test.ts 2>&1 | tail -15`
Expected: FAIL — cannot resolve `./archive`.

- [ ] **Step 3: Write minimal implementation**

Create `/Users/mhranj/dev/humanbench/src/panel/archive.ts`:

```ts
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { buildSystem, buildPrompt, type ConsultationSpec, type ExchangeRecord } from "./runner";

interface IndexResponse {
  model: string;
  version: string;
  file: string;
  caveat: string | null;
}

/**
 * Archive one consultation exchange in the v1 panel/NN-*/ format.
 * Writes prompt.md, one response file per attempt (rejected attempts kept verbatim),
 * and a v1-shaped index.json. Returns the exchange directory path.
 * O3a: every response — final and rejected — is written to disk and listed in index.json.
 */
export function writeExchange(record: ExchangeRecord, spec: ConsultationSpec, dir: string): string {
  const exchangeDir = join(dir, record.slug);
  mkdirSync(exchangeDir, { recursive: true });

  const promptMd = buildSystem(spec) + "\n\n---\n\n" + buildPrompt(spec, spec.options ?? null);
  writeFileSync(join(exchangeDir, "prompt.md"), promptMd);

  const indexResponses: IndexResponse[] = [];

  for (const r of record.responses) {
    // Rejected attempts first, verbatim.
    r.rejectedAttempts.forEach((rej, i) => {
      const file = `response-${r.judgeId}-attempt${i + 1}-rejected.json`;
      writeFileSync(join(exchangeDir, file), JSON.stringify({ modelVersion: rej.modelVersion, json: rej.json }, null, 2));
      const reasons = [
        !rej.attributionOk ? "attribution mismatch" : null,
        !rej.objectionOk ? "missing/short objection" : null,
      ]
        .filter(Boolean)
        .join(", ");
      indexResponses.push({
        model: r.judgeId,
        version: rej.modelVersion,
        file,
        caveat: `rejected attempt ${i + 1}: ${reasons}`,
      });
    });

    // Accepted / final attempt.
    const file = `response-${r.judgeId}.json`;
    writeFileSync(join(exchangeDir, file), JSON.stringify({ modelVersion: r.modelVersion, json: r.json }, null, 2));
    const caveat =
      r.attempts > 1
        ? `re-asked ${r.attempts - 1}x; final attributionOk=${r.attributionOk}`
        : r.attributionOk
          ? null
          : "attribution mismatch (not re-asked)";
    indexResponses.push({ model: r.judgeId, version: r.modelVersion, file, caveat });
  }

  const index = {
    date: record.date,
    slug: record.slug,
    purpose: record.purpose,
    models: [...new Set(record.responses.map((r) => r.judgeId))],
    prompt: "prompt.md",
    responses: indexResponses,
    "context-note": `${record.responses.length} judges consulted under the v2 panel protocol; rejected attempts are archived verbatim per the honesty rules — no judge response is ever hand-edited.`,
  };
  writeFileSync(join(exchangeDir, "index.json"), JSON.stringify(index, null, 2));

  return exchangeDir;
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `cd /Users/mhranj/dev/humanbench && npx vitest run src/panel/archive.test.ts 2>&1 | tail -15`
Expected: PASS (1 test).

- [ ] **Step 5: Run the full suite and commit**

Run: `cd /Users/mhranj/dev/humanbench && npm test 2>&1 | tail -20`
Expected: PASS — all `src/**` tests plus the pre-existing v1 `lib/*.test.ts` green.

```bash
cd /Users/mhranj/dev/humanbench
git add src/panel/archive.ts src/panel/archive.test.ts
git commit -m "$(cat <<'EOF'
feat(panel): writeExchange archiver — v1 panel/NN-*/ format, rejected attempts verbatim (O3a)

Co-Authored-By: Claude Fable 5 <noreply@anthropic.com>
EOF
)"
```

---

## Self-Review

**1. Spec coverage (Layer 1 + O1):**

| Spec item | Task |
| --- | --- |
| P1 anti-obedience clause prepended | 6 (constant), 7 (buildSystem) |
| P2 ≥2 options, per-judge order, strongest objection required, re-ask incomplete | 6 (validateObjection, seededShuffle), 7 (guards, re-ask) |
| P3 artifacts not summaries (full artifact embedded) | 7 (buildPrompt) |
| P4 orchestrator never votes / ≥2 judges | 7 (guard) |
| P5 no verdict until all votes recorded; failed judge recorded not dropped | 7 (collect-all loop, keep failed attempt-2) |
| P6 confabulation guard in every prompt | 6 (constant), 7 (buildSystem) |
| P7 attribution guard, validate + flag mismatch, re-ask | 6 (validateAttribution), 7 (re-ask) |
| P8 framing/position data recorded per judge (optionOrder) | 6 (seededShuffle), 7 (optionOrder) |
| O1 direct API clients, model pinned per call, modelVersion always | 3, 4, 5; `.env.example` keys + model pins in 1 |
| O3 (partial) runner ships as library, auto-archives v1 format | 8 (writeExchange) |
| O3a rejected-and-re-asked responses archived verbatim | 7 (rejectedAttempts), 8 (rejected files + index entries) |
| Honesty: never hand-edit; rejected verbatim | 7, 8 |
| No Date.now() in lib code | 1 (constraint), 7/8 use passed-in dates |

Out of scope by design (Layer 2 / later plans): G1–G6 grading, G2 trap battery, framing-delta metric computation, cite-check, O2 `subjects.yaml`/harvest, O3a rendered logs surface + verbatim-completeness build test, O4 docs. The foundation slice stops at clients + runner + archiver, as instructed.

**2. Placeholder scan:** No "TBD/TODO/implement later", no "add error handling", no "write tests for the above", no "similar to Task N". Every code step contains complete code; every test step contains complete assertions. Dependency versions are resolved by `npm install` rather than hand-fabricated. Pass.

**3. Type consistency:** `JudgeClient`/`JudgeCallOptions`/`JudgeResponse` defined in Task 2 are consumed unchanged by Tasks 3–5 and 7. `callWithSchemaRetry(schema, attempt)` signature is identical at definition (2) and all call sites (3, 4, 5). `ConsultationSpec`/`ExchangeRecord`/`JudgeExchange`/`RejectedAttempt`/`PanelOption` and `buildSystem`/`buildPrompt` defined in Task 7 are consumed with matching names/types by Task 8. `validateAttribution`/`validateObjection`/`seededShuffle` signatures match between Task 6 definition and Task 7 usage. `id` values are the literals `"claude"`/`"gpt"`/`"gemini"` throughout. Pass.
</content>
</invoke>

---

## Execution addenda (controller-authorized deviations)

- Task 1: `vitest.config.ts` scoping `npm test` to `src/**` was pre-authorized by the controller dispatch (v1 `lib/*.test.ts` fail for environmental reasons: they expect a Next.js build and a sibling `dev/app` layout this repo does not have). v1 tests are out of scope for v2 `npm test`; revisit when Plan 3 ports the logs surface.
- Task 1: the `.superpowers/` line in `.gitignore` was added by the controller during branch setup, not by the implementer.
- Task 6 (post-review amendment): the brief's `validateObjection` opener regex `/^(none|n\/a|no objection)/i` is defective — it substring-matches "Nonetheless…" and wrongly rejects substantive objections. Amended to require a word boundary after the opener; regression tests for "Nonetheless…" (accepted) and bare "None."/"n/a" (rejected) are mandatory. Spec P2 intent governs over the plan's literal regex.
- Task 7 (post-review amendment, architect-authorized): `JudgeExchange` gains `status: "ok" | "failed"`, optional `error: string`, and `objectionOk: boolean`. Rationale: (1) a thrown judge.call error escaped runConsultation and discarded already-collected votes, violating P5's collect-all — consultOneJudge is now wrapped in try/catch and an errored judge is recorded as `status: "failed"` with the error message, other judges unaffected; (2) a perfunctory objection surviving the one re-ask was recorded indistinguishably from a clean pass — `objectionOk` on the final attempt is now recorded (mirroring `attributionOk`) so consumers can see it (P2). Both get dedicated tests.
- Final-review amendments (architect-authorized): (1) OpenAI client sends `max_completion_tokens` (not deprecated `max_tokens` — 400s on reasoning models incl. the default gpt-5.6 pin); (2) Gemini client throws if the response lacks a string modelVersion (O1 provenance), and validateAttribution fails closed on empty modelVersion; (3) the archive persists per-response `optionOrder`, `attempts`, `attributionOk`, `objectionOk`, and index.json records `seed`; prompt.md notes options are shown in canonical order with per-judge order in response files; (4) `JudgeExchange` gains derived `accepted: boolean` (= status "ok" && attributionOk && objectionOk) — the only field Layer 2 may use to count a vote; misleading test name and stale P5 comment corrected.

# HumanBench v2 — OSS Plug-and-Play Surface (env + subjects + dossier + harvest + orchestration + published logs + docs) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Turn the committed v2 judging engine (judges + panel + grading spine + traps/framing/judge-quality) into a runnable OSS product: a stranger with API keys clones the repo, lists subjects in `subjects.yaml`, and runs one command to harvest telemetry, build blinded dossiers, grade every cell, blind planted traps into the run, publish judge-quality metrics, render a verbatim panel-logs surface, and reproduce it — with traps provably excluded from the published scores.

**Architecture:** Seven focused modules under `src/run/`, `src/logs/`, plus two thin `tsx` script wrappers and a docs/README rewrite. Every module is pure or dependency-injected so the whole pipeline runs end-to-end in tests with **zero network and zero keys** via a `--dry-run` path that swaps mock judges. The orchestration core lives in `src/run/bench.ts` (testable in-process); `scripts/run-bench.mjs` and `scripts/render-logs.mjs` are thin CLI wrappers. The one honesty invariant — **trap records never reach the published index** — is enforced by a runtime guard and an integration test.

**Tech Stack:** Node + TypeScript (ESM, `moduleResolution: Bundler`), vitest (scoped to `src/**/*.test.ts`), `tsx` for scripts. New dependency **`js-yaml` only** (subjects.yaml parsing); `dotenv` already installed, wired here for the first time.

## Global Constraints

Copied verbatim from the architect's locked decisions and the spec (`docs/superpowers/specs/2026-07-12-humanbench-v2-design.md` Layer 3 / O1–O4 + O3a). Every task's requirements implicitly include these.

- **Honesty — traps NEVER appear in the published index.** Trap records are excluded from `writeGradingIndex`; a **runtime guard throws** if any `trap-`-prefixed record reaches the published index; an integration test asserts the index contains no trap ids (spec §5 contract test, §G2).
- **Honesty — deferred channels are listed honestly.** Only GitHub harvest ships in v2.0; `x` / `openalex` / `blog` are typed interfaces with a `NotImplementedError` stub, documented as v2.1 in the README's "Deferred channels" section (spec §O2, phasing §4).
- **No `Date.now()` / no wall-clock in library code.** The orchestration requires a `--seed` flag (no `Date.now()` seeding); any wall-clock a live harvest needs is an **injected** `now: Date` parameter, never read inside library code. The `--dry-run` path is fully deterministic.
- **No live API calls in tests.** Judges are injected; the `--dry-run` path builds deterministic mock judges; harvest is tested with a mocked `fetch` only. The dry-run path MUST run end-to-end in CI/tests without keys.
- **`modelVersion` recorded on every judge call, always** (O1) — inherited from the committed clients and the mock judges (`modelVersion` set per call).
- **`"na"` is never rendered as `0`.** Scores are `1 | 2 | 3 | 4 | 5 | "na"` throughout; the logs surface renders `"na"` verbatim.
- **Track-separated by default — no pooled composite ranking** without Track A or independently verified third-party evidence; headline copy states telemetry measures observable output/process proxies, not verified substance (spec §O2).
- **Deadpan register in all copy** — no winking, no hype (spec §1.5).
- **The REAL benchmark run (live keys) is OUT OF SCOPE.** This plan ships the machinery and the dry-run proof; running it against live keys is user-gated after this plan.
- **Conventional commits, each ending with** `Co-Authored-By: Claude Fable 5 <noreply@anthropic.com>`. **Do not push.**

**Repo state at start:** `/Users/mhranj/dev/humanbench`, branch off `main` tip `c8d142d` ("merge: v2 traps + framing audit … 157 tests green"). Branch first:

```bash
cd /Users/mhranj/dev/humanbench && git switch -c v2-oss-surface main
```

`src/judges/*`, `src/panel/*`, `src/grading/*`, `src/traps/*`, `src/audit/*`, `src/metrics/*` are committed. Internal TS imports are **extensionless** (`from "./types"`, `from "../grading/types"`); follow that inside `src/`. `.mjs` scripts import TS libs **with explicit `.ts` extensions** (existing pattern, e.g. `scripts/build-scores.mjs`: `from "../lib/scoring.ts"`); follow that in the two new scripts. `npm test` = `vitest run`; `npm run typecheck` = `tsc --noEmit`.

**Committed facts this plan builds on (read the source before coding):**
- `src/judges/types.ts` — `JudgeClient {id, model, call(opts): Promise<JudgeResponse>}`, `JudgeCallOptions {system, prompt, schema, maxTokens?}`, `JudgeResponse {json, modelVersion, raw}`.
- `src/judges/anthropic.ts` / `openai.ts` / `gemini.ts` — `createAnthropicClient({apiKey?, model?, sdk?})` (id `"claude"`), `createOpenAiClient({apiKey?, model?, sdk?})` (id `"gpt"`), `createGeminiClient({apiKey?, model?, fetchImpl?, baseUrl?})` (id `"gemini"`). Constructing a client does **no** network I/O.
- `src/panel/protocol.ts` — `seededShuffle<T>(items, seed): T[]` (pure, deterministic).
- `src/grading/gradeCell.ts` — `gradeCell(opts: GradeCellOptions): Promise<CellRecord>`, `GradeCellOptions {cell: CellRef, dossierLines: string[], judges: JudgeClient[], cellIndex: number, seed: number, sampleRate: number, rubricElementText: string}`; exported `SCORER_SYSTEM`, `SCORER_SCHEMA`, `buildScorerPrompt`.
- `src/grading/types.ts` — `ElementScore = 1|2|3|4|5|"na"`, `CellRef {subjectId, element}`, `CellRecord {cell, scores, materialDisagreement, reconciliation, challenged, challengeReason, objections, examinerJudgeId, examinerModelVersion, rejectedObjections, challengeAdjudication, finalScore, roles, seed}`.
- `src/grading/archive.ts` — `writeCellRecord(record, dir): string` (writes `dir/grading/<subjectId>/<element>.json`); `writeGradingIndex(records, dir): string` (writes `dir/grading/index.json`); `interface GradingIndex {count, disagreementRate, challengeRate, changeAfterChallengeRate, subjects, cells}`.
- `src/traps/evaluate.ts` — `evaluateTraps(inputs: {trap: TrapDossier; records: CellRecord[]}[], judgeIds: string[], threshold: number): TrapReport`; exported `PREREGISTERED_CATCH_THRESHOLD = 0.6`.
- `src/traps/types.ts` — `TrapDossier {trapId, kind, dossierLines, expectations, rationale}`, `TrapReport {perJudge, correlatedMisses, threshold}`. Committed fixtures: `data/traps/trap-fabricated-specifics.json`, `trap-halo-bait.json`, `trap-unsupported-causal.json` (all `trapId` prefixed `trap-`).
- `src/audit/framing.ts` — `framingAudit(opts: {cells: FramingCellInput[]; judges; seed; sampleFraction}): Promise<FramingReport>`; `FramingCellInput {cell: CellRef, dossierLines: string[], rubricElementText: string}`; `FramingReport {perJudge: {judgeId, delta, naFlips, n}[], sampledCells, modelVersions}`.
- `src/metrics/judgequality.ts` — `pairOverturnAudit(records): PairReport`; `judgeQualitySummary(trapReport, framingReport, pairReport): JudgeQualitySummary`.
- `.env.example` names: `ANTHROPIC_API_KEY`, `OPENAI_API_KEY`, `GEMINI_API_KEY`, `X_BEARER_TOKEN`, `GITHUB_TOKEN`, `ANTHROPIC_MODEL` (default `claude-opus-4-8`), `OPENAI_MODEL` (default `gpt-5.6`), `GEMINI_MODEL` (default `gemini-3.5-flash`).
- v1 `scripts/harvest-github.mjs` fields to mirror: user `public_repos`, summed `stargazers_count` over `repos?per_page=100&sort=pushed`, `created_at` → first year, span years, `raw = stars + repos * max(1, spanYears)`, provenance string, captured date.

**Deviations from the locked task list (with reasons):**
1. **The orchestration core is `src/run/bench.ts` (exported `runBench`), and `scripts/run-bench.mjs` is a thin CLI wrapper over it.** The locked decision names `scripts/run-bench.mjs` as "the orchestration entry" and requires "a vitest integration test runs the dry-run path **in-process**". A vitest test cannot import a `.mjs` that parses `argv` and runs on import; putting the logic in a `src/` module that the wrapper calls is the only way to satisfy the in-process requirement. The `.mjs` remains the documented entry point (`npm run bench`).
2. **The logs core is `src/logs/render.ts` (exported pure `renderLogs`), and `scripts/render-logs.mjs` is a thin wrapper.** Same reason: the O3a contract test drives `renderLogs` in-process over the real `panel/` archive.
3. **`js-yaml` types via a 3-line ambient declaration `src/run/js-yaml.d.ts`**, not `@types/js-yaml`. The dependency budget is "js-yaml only"; an ambient `declare module` keeps `@types/js-yaml` out while satisfying `tsc --strict`.

---

## File Structure

- `src/run/env.ts` — `loadEnv()` + `requireJudges()` (Task 1).
- `src/run/subjects.ts` — `subjects.yaml` schema + `parseSubjects` / `loadSubjects` (Task 2).
- `src/run/js-yaml.d.ts` — 3-line ambient declaration for `js-yaml` (Task 2).
- `subjects.example.yaml` — example subjects file (Task 2).
- `src/run/dossier.ts` — telemetry-first blinded-dossier builder + blind-id key (Task 3).
- `src/run/harvest.ts` — GitHub harvest (live, injected `fetch`/`now`) + deferred-channel stubs (Task 4).
- `src/run/bench.ts` — `runBench` orchestration core + `makeDryRunJudge` + `dryRunChannelSummaries` (Task 5).
- `scripts/run-bench.mjs` — CLI wrapper: parse `--seed` / `--dry-run` / `--out`, load inputs, call `runBench` (Task 5).
- `src/logs/render.ts` — pure `renderLogs` HTML generator (Task 6).
- `scripts/render-logs.mjs` — CLI wrapper: read archives, call `renderLogs`, write `logs/index.html` (Task 6).
- `README.md` — rewrite: epistemics up front, quickstart, links, deferred channels (Task 7).
- `docs/reproduction.md` — exact reproduction incl. dry-run verification (Task 7).
- `package.json` — add `bench` / `logs` scripts; `test` / `typecheck` already present (Task 7).
- `.gitignore` — add `logs/` (Task 6).

Each `src/**/*.ts` gets a colocated `*.test.ts` (except `js-yaml.d.ts`). README/reproduction get a contract test at `src/run/docs.test.ts` (Task 7).

**Out of scope (do not touch):** the committed judging engine's internals; live harvest of `x`/`openalex`/`blog`; the real live-keys benchmark run (user-gated).

---

### Task 1: Environment + judge construction (`src/run/env.ts`)

**Files:**
- Create: `/Users/mhranj/dev/humanbench/src/run/env.ts`
- Test: `/Users/mhranj/dev/humanbench/src/run/env.test.ts`

**Interfaces:**
- Consumes: `createAnthropicClient` (`../judges/anthropic`), `createOpenAiClient` (`../judges/openai`), `createGeminiClient` (`../judges/gemini`), `JudgeClient` (`../judges/types`); `dotenv` default import.
- Produces (later tasks rely on these exact names/types):
  - `type EnvSource = Record<string, string | undefined>`
  - `interface BenchConfig { anthropicKey?: string; openaiKey?: string; geminiKey?: string; githubToken?: string; xBearerToken?: string; models: { anthropic: string; openai: string; gemini: string } }`
  - `loadEnv(source?: EnvSource): BenchConfig` — with **no** argument it calls `dotenv.config()` and reads `process.env`; with a `source` argument (even `{}`) it reads **only** that object and never touches `process.env` or `.env` (so tests never read real secrets).
  - `requireJudges(config: BenchConfig): JudgeClient[]` — builds the three clients or throws an `Error` listing every missing key name.

- [ ] **Step 1: Write the failing test**

Create `/Users/mhranj/dev/humanbench/src/run/env.test.ts`:

```ts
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
```

- [ ] **Step 2: Run test to verify it fails**

Run: `cd /Users/mhranj/dev/humanbench && npx vitest run src/run/env.test.ts 2>&1 | tail -15`
Expected: FAIL — cannot resolve `./env`.

- [ ] **Step 3: Write the implementation**

Create `/Users/mhranj/dev/humanbench/src/run/env.ts`:

```ts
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
```

- [ ] **Step 4: Run test to verify it passes**

Run: `cd /Users/mhranj/dev/humanbench && npx vitest run src/run/env.test.ts 2>&1 | tail -15`
Expected: PASS (4 tests).

- [ ] **Step 5: Typecheck + commit**

Run: `cd /Users/mhranj/dev/humanbench && npm run typecheck 2>&1 | tail -5`
Expected: clean.

```bash
cd /Users/mhranj/dev/humanbench
git add src/run/env.ts src/run/env.test.ts
git commit -m "$(cat <<'EOF'
feat(run): loadEnv + requireJudges — typed config, injected source, key-gated judge build (O1)

Co-Authored-By: Claude Fable 5 <noreply@anthropic.com>
EOF
)"
```

---

### Task 2: subjects.yaml schema + loader (`src/run/subjects.ts`)

**Files:**
- Create: `/Users/mhranj/dev/humanbench/src/run/subjects.ts`
- Create: `/Users/mhranj/dev/humanbench/src/run/js-yaml.d.ts`
- Create: `/Users/mhranj/dev/humanbench/subjects.example.yaml`
- Test: `/Users/mhranj/dev/humanbench/src/run/subjects.test.ts`

**Interfaces:**
- Consumes: `load` from `js-yaml` (new dep); `node:fs` `readFileSync`.
- Produces:
  - `interface SubjectChannels { github?: string; x?: string; openalex?: string; blog?: string }`
  - `interface Subject { id: string; name: string; channels: SubjectChannels }`
  - `parseSubjects(yamlText: string): Subject[]` — validates and returns; throws `Error` on any violation.
  - `loadSubjects(path: string): Subject[]` — reads a file then `parseSubjects`.

**Validation rules (all throw a descriptive `Error`):** top-level `subjects` must be an array; each `id` must be a non-empty string matching `^[a-z0-9-]+$`; ids must be unique; an id starting with `trap-` is **rejected** (reserved prefix — cites `docs/trap-authoring.md`); `name` must be a non-empty string; `channels` must be an object with **at least one** of `github`/`x`/`openalex`/`blog` set to a non-empty string.

- [ ] **Step 1: Install js-yaml + add the ambient declaration**

```bash
cd /Users/mhranj/dev/humanbench && npm install js-yaml@^4.1.0
```

Create `/Users/mhranj/dev/humanbench/src/run/js-yaml.d.ts` (keeps `@types/js-yaml` out of the dependency budget while satisfying `tsc --strict`):

```ts
declare module "js-yaml" {
  export function load(input: string): unknown;
}
```

- [ ] **Step 2: Write the failing test**

Create `/Users/mhranj/dev/humanbench/src/run/subjects.test.ts`:

```ts
import { describe, it, expect } from "vitest";
import { parseSubjects } from "./subjects";

const VALID = `
subjects:
  - id: subject-alpha
    name: Alpha Person
    channels:
      github: alphahub
      x: alpha_x
  - id: subject-beta
    name: Beta Person
    channels:
      openalex: A5000000001
`;

describe("parseSubjects — happy path", () => {
  it("parses ids, names, and channels", () => {
    const subjects = parseSubjects(VALID);
    expect(subjects).toHaveLength(2);
    expect(subjects[0]).toEqual({
      id: "subject-alpha",
      name: "Alpha Person",
      channels: { github: "alphahub", x: "alpha_x" },
    });
    expect(subjects[1].channels).toEqual({ openalex: "A5000000001" });
  });
});

describe("parseSubjects — validation", () => {
  it("rejects a missing top-level subjects array", () => {
    expect(() => parseSubjects("nope: true")).toThrow(/subjects/);
  });

  it("rejects a duplicate id", () => {
    const yaml = `
subjects:
  - id: dup
    name: One
    channels: { github: a }
  - id: dup
    name: Two
    channels: { github: b }
`;
    expect(() => parseSubjects(yaml)).toThrow(/duplicate/i);
  });

  it("rejects an id with illegal characters", () => {
    const yaml = `
subjects:
  - id: Bad_Id
    name: X
    channels: { github: a }
`;
    expect(() => parseSubjects(yaml)).toThrow(/\^\[a-z0-9-\]\+\$/);
  });

  it("rejects a reserved trap- prefixed id and cites trap-authoring", () => {
    const yaml = `
subjects:
  - id: trap-sneaky
    name: X
    channels: { github: a }
`;
    expect(() => parseSubjects(yaml)).toThrow(/trap-authoring/);
  });

  it("rejects a subject with no channels", () => {
    const yaml = `
subjects:
  - id: nochan
    name: X
    channels: {}
`;
    expect(() => parseSubjects(yaml)).toThrow(/at least one channel/);
  });

  it("rejects a missing name", () => {
    const yaml = `
subjects:
  - id: noname
    channels: { github: a }
`;
    expect(() => parseSubjects(yaml)).toThrow(/name/);
  });
});
```

- [ ] **Step 3: Run test to verify it fails**

Run: `cd /Users/mhranj/dev/humanbench && npx vitest run src/run/subjects.test.ts 2>&1 | tail -15`
Expected: FAIL — cannot resolve `./subjects`.

- [ ] **Step 4: Write the implementation**

Create `/Users/mhranj/dev/humanbench/src/run/subjects.ts`:

```ts
import { readFileSync } from "node:fs";
import { load } from "js-yaml";

export interface SubjectChannels {
  github?: string;
  x?: string;
  openalex?: string;
  blog?: string;
}

export interface Subject {
  id: string;
  name: string;
  channels: SubjectChannels;
}

const ID_PATTERN = /^[a-z0-9-]+$/;
const CHANNEL_KEYS = ["github", "x", "openalex", "blog"] as const;

function channelString(value: unknown): string | undefined {
  return typeof value === "string" && value.length > 0 ? value : undefined;
}

/** Parse and fully validate a subjects.yaml document. Throws a descriptive Error on any violation. */
export function parseSubjects(yamlText: string): Subject[] {
  const doc = load(yamlText);
  if (!doc || typeof doc !== "object" || !Array.isArray((doc as { subjects?: unknown }).subjects)) {
    throw new Error("subjects.yaml: a top-level `subjects` array is required");
  }
  const rawList = (doc as { subjects: unknown[] }).subjects;

  const seen = new Set<string>();
  const subjects: Subject[] = [];

  rawList.forEach((entry, i) => {
    if (!entry || typeof entry !== "object") {
      throw new Error(`subjects[${i}]: each subject must be a mapping`);
    }
    const e = entry as Record<string, unknown>;

    const id = e.id;
    if (typeof id !== "string" || id.length === 0) {
      throw new Error(`subjects[${i}]: `id` is required and must be a non-empty string`);
    }
    if (id.startsWith("trap-")) {
      throw new Error(
        `subjects[${i}] id "${id}": the `trap-` prefix is reserved for planted calibration traps ` +
          `(see docs/trap-authoring.md). Rename this subject.`,
      );
    }
    if (!ID_PATTERN.test(id)) {
      throw new Error(`subjects[${i}] id "${id}": must match ^[a-z0-9-]+$`);
    }
    if (seen.has(id)) {
      throw new Error(`subjects[${i}] id "${id}": duplicate id (ids must be unique)`);
    }
    seen.add(id);

    const name = e.name;
    if (typeof name !== "string" || name.length === 0) {
      throw new Error(`subjects[${i}] id "${id}": `name` is required and must be a non-empty string`);
    }

    const rawChannels = e.channels;
    if (!rawChannels || typeof rawChannels !== "object") {
      throw new Error(`subjects[${i}] id "${id}": `channels` is required and must be a mapping`);
    }
    const rc = rawChannels as Record<string, unknown>;
    const channels: SubjectChannels = {};
    for (const key of CHANNEL_KEYS) {
      const v = channelString(rc[key]);
      if (v !== undefined) channels[key] = v;
    }
    if (Object.keys(channels).length === 0) {
      throw new Error(
        `subjects[${i}] id "${id}": at least one channel (github, x, openalex, blog) is required`,
      );
    }

    subjects.push({ id, name, channels });
  });

  return subjects;
}

/** Read and parse a subjects.yaml file from disk. */
export function loadSubjects(path: string): Subject[] {
  return parseSubjects(readFileSync(path, "utf8"));
}
```

Note on the template strings above: the error messages that reference the literal identifiers `id`, `name`, `channels`, and `trap-` use backtick characters **inside** the string content. When you type this file, keep those inner backticks — they are part of the message text, not code fences. If your editor fights the nested backticks, replace each pair with single quotes (e.g. `'id' is required`); the tests match on the words (`name`, `duplicate`, `at least one channel`, `trap-authoring`, `^[a-z0-9-]+$`), not on the quote character.

- [ ] **Step 5: Create the example file**

Create `/Users/mhranj/dev/humanbench/subjects.example.yaml`:

```yaml
# subjects.example.yaml — copy to subjects.yaml and edit.
# Each subject needs a unique id (^[a-z0-9-]+$, never starting with "trap-"),
# a display name, and at least one channel. Only `github` is harvested in v2.0;
# `x`, `openalex`, and `blog` are declared but deferred to v2.1 (see README).
subjects:
  - id: karpathy
    name: Andrej Karpathy
    channels:
      github: karpathy
      x: karpathy
      openalex: A5009290031
      blog: https://karpathy.github.io
  - id: willison
    name: Simon Willison
    channels:
      github: simonw
      blog: https://simonwillison.net
```

- [ ] **Step 6: Run the tests + typecheck**

Run: `cd /Users/mhranj/dev/humanbench && npx vitest run src/run/subjects.test.ts 2>&1 | tail -15 && npm run typecheck 2>&1 | tail -5`
Expected: PASS (all subject tests); `tsc --noEmit` clean.

- [ ] **Step 7: Commit**

```bash
cd /Users/mhranj/dev/humanbench
git add package.json package-lock.json src/run/subjects.ts src/run/js-yaml.d.ts src/run/subjects.test.ts subjects.example.yaml
git commit -m "$(cat <<'EOF'
feat(run): subjects.yaml schema + validating loader (js-yaml); reserve trap- prefix (O2)

Co-Authored-By: Claude Fable 5 <noreply@anthropic.com>
EOF
)"
```

---

### Task 3: Telemetry-first blinded-dossier builder (`src/run/dossier.ts`)

**Files:**
- Create: `/Users/mhranj/dev/humanbench/src/run/dossier.ts`
- Test: `/Users/mhranj/dev/humanbench/src/run/dossier.test.ts`

**Interfaces:**
- Consumes: `seededShuffle` (`../panel/protocol`).
- Produces:
  - `interface ChannelSummary { channel: "github" | "x" | "openalex" | "blog"; observed: boolean; element: string; confidence: "H" | "M" | "L"; date: string; text: string }`
  - `interface SubjectDossierInput { subjectId: string; summaries: ChannelSummary[] }`
  - `interface BlindedDossier { blindId: string; lines: string[] }`
  - `interface DossierBuildResult { dossiers: BlindedDossier[]; key: Record<string, string> }`
  - `buildDossiers(inputs: SubjectDossierInput[], seed: number): DossierBuildResult` — pure and deterministic. Assigns blind ids `subject-01`, `subject-02`, … over a **seeded shuffle** of the inputs (so the blind-id order does not reveal the input order), formats each channel summary into a v1 dossier line, and returns a `key` mapping each `blindId` to the real `subjectId`.

**Line format (v1):** `N. (OBSERVED|STATED, confidence, date) [E#] text` — e.g. `1. (OBSERVED, M, 2026-07-12) [E4] Public GitHub: 42 repositories, ...`.

- [ ] **Step 1: Write the failing test**

Create `/Users/mhranj/dev/humanbench/src/run/dossier.test.ts`:

```ts
import { describe, it, expect } from "vitest";
import { buildDossiers, type SubjectDossierInput, type ChannelSummary } from "./dossier";
import { seededShuffle } from "../panel/protocol";

function gh(text: string): ChannelSummary {
  return { channel: "github", observed: true, element: "E4", confidence: "M", date: "2026-07-12", text };
}

const inputs: SubjectDossierInput[] = [
  { subjectId: "alpha", summaries: [gh("Public GitHub: 42 repositories, 1000 total stars, active ~5 years.")] },
  { subjectId: "beta", summaries: [gh("Public GitHub: 3 repositories, 10 total stars, active ~2 years.")] },
  { subjectId: "gamma", summaries: [gh("Public GitHub: 9 repositories, 200 total stars, active ~4 years.")] },
];

describe("buildDossiers", () => {
  it("assigns blind ids over a seeded shuffle and maps them back in the key", () => {
    const seed = 7;
    const { dossiers, key } = buildDossiers(inputs, seed);

    // Blind ids are the padded sequence in shuffled order.
    expect(dossiers.map((d) => d.blindId)).toEqual(["subject-01", "subject-02", "subject-03"]);

    // key is a bijection back to the real subject ids.
    expect(Object.keys(key).sort()).toEqual(["subject-01", "subject-02", "subject-03"]);
    expect([...new Set(Object.values(key))].sort()).toEqual(["alpha", "beta", "gamma"]);

    // The mapping matches an independent seededShuffle of the same inputs.
    const shuffled = seededShuffle(inputs, seed);
    shuffled.forEach((input, i) => {
      const blindId = `subject-${String(i + 1).padStart(2, "0")}`;
      expect(key[blindId]).toBe(input.subjectId);
    });
  });

  it("formats each summary as a numbered v1 dossier line", () => {
    const { dossiers, key } = buildDossiers(inputs, 7);
    const alphaBlind = Object.keys(key).find((b) => key[b] === "alpha")!;
    const alpha = dossiers.find((d) => d.blindId === alphaBlind)!;
    expect(alpha.lines).toEqual([
      "1. (OBSERVED, M, 2026-07-12) [E4] Public GitHub: 42 repositories, 1000 total stars, active ~5 years.",
    ]);
  });

  it("numbers multiple summaries and renders STATED for observed=false", () => {
    const multi: SubjectDossierInput[] = [
      {
        subjectId: "solo",
        summaries: [
          gh("first observed line"),
          { channel: "blog", observed: false, element: "E6", confidence: "L", date: "2026-01-01", text: "a stated line" },
        ],
      },
    ];
    const { dossiers } = buildDossiers(multi, 1);
    expect(dossiers[0].lines).toEqual([
      "1. (OBSERVED, M, 2026-07-12) [E4] first observed line",
      "2. (STATED, L, 2026-01-01) [E6] a stated line",
    ]);
  });

  it("is deterministic for the same seed", () => {
    expect(buildDossiers(inputs, 3)).toEqual(buildDossiers(inputs, 3));
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `cd /Users/mhranj/dev/humanbench && npx vitest run src/run/dossier.test.ts 2>&1 | tail -15`
Expected: FAIL — cannot resolve `./dossier`.

- [ ] **Step 3: Write the implementation**

Create `/Users/mhranj/dev/humanbench/src/run/dossier.ts`:

```ts
import { seededShuffle } from "../panel/protocol";

/** One harvested channel signal, ready to render as a dossier evidence line. */
export interface ChannelSummary {
  channel: "github" | "x" | "openalex" | "blog";
  observed: boolean; // true -> OBSERVED, false -> STATED
  element: string; // "E1".."E8"
  confidence: "H" | "M" | "L";
  date: string; // ISO date, e.g. "2026-07-12"
  text: string; // blinded evidence text (no real names/handles/orgs)
}

export interface SubjectDossierInput {
  subjectId: string;
  summaries: ChannelSummary[];
}

export interface BlindedDossier {
  blindId: string; // "subject-01", ...
  lines: string[]; // v1-format numbered evidence lines
}

export interface DossierBuildResult {
  dossiers: BlindedDossier[];
  key: Record<string, string>; // blindId -> real subjectId
}

function formatLine(n: number, s: ChannelSummary): string {
  const claimType = s.observed ? "OBSERVED" : "STATED";
  return `${n}. (${claimType}, ${s.confidence}, ${s.date}) [${s.element}] ${s.text}`;
}

/**
 * Build blinded dossiers. Blind ids (subject-01, subject-02, ...) are assigned over a SEEDED SHUFFLE
 * of the inputs so the blind-id order does not reveal the input order; `key` maps each blind id back
 * to the real subject id. Pure and deterministic given `seed`.
 */
export function buildDossiers(inputs: SubjectDossierInput[], seed: number): DossierBuildResult {
  const order = seededShuffle(inputs, seed);
  const dossiers: BlindedDossier[] = [];
  const key: Record<string, string> = {};

  order.forEach((input, i) => {
    const blindId = `subject-${String(i + 1).padStart(2, "0")}`;
    key[blindId] = input.subjectId;
    dossiers.push({ blindId, lines: input.summaries.map((s, j) => formatLine(j + 1, s)) });
  });

  return { dossiers, key };
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `cd /Users/mhranj/dev/humanbench && npx vitest run src/run/dossier.test.ts 2>&1 | tail -15`
Expected: PASS (4 tests).

- [ ] **Step 5: Typecheck + commit**

Run: `cd /Users/mhranj/dev/humanbench && npm run typecheck 2>&1 | tail -5`
Expected: clean.

```bash
cd /Users/mhranj/dev/humanbench
git add src/run/dossier.ts src/run/dossier.test.ts
git commit -m "$(cat <<'EOF'
feat(run): telemetry-first blinded-dossier builder + blind-id key (O2, seeded)

Co-Authored-By: Claude Fable 5 <noreply@anthropic.com>
EOF
)"
```

---

### Task 4: GitHub harvest + deferred-channel stubs (`src/run/harvest.ts`)

**Files:**
- Create: `/Users/mhranj/dev/humanbench/src/run/harvest.ts`
- Test: `/Users/mhranj/dev/humanbench/src/run/harvest.test.ts`

**Interfaces:**
- Consumes: `ChannelSummary` (`./dossier`); the platform `fetch` (injectable).
- Produces:
  - `class NotImplementedError extends Error`
  - `interface GithubHarvest { login: string; publicRepos: number; totalStars: number; firstYear: number; spanYears: number; raw: number; provenance: string; capturedAt: string }`
  - `harvestGithub(opts: { login: string; token?: string; fetchImpl?: typeof fetch; now: Date }): Promise<GithubHarvest>` — public GitHub API (unauthenticated or `GITHUB_TOKEN`), mirroring v1's `harvest-github.mjs` fields. `now` is **injected** (never `Date.now()` in library code).
  - `githubChannelSummary(harvest: GithubHarvest): ChannelSummary` — a single OBSERVED `[E4]` telemetry-proxy line.
  - Deferred stubs, each throwing `NotImplementedError`: `harvestX(opts: { handle: string }): never`, `harvestOpenAlex(opts: { authorId: string }): never`, `harvestBlog(opts: { url: string }): never`.

- [ ] **Step 1: Write the failing test**

Create `/Users/mhranj/dev/humanbench/src/run/harvest.test.ts`:

```ts
import { describe, it, expect, vi } from "vitest";
import {
  harvestGithub,
  githubChannelSummary,
  harvestX,
  harvestOpenAlex,
  harvestBlog,
  NotImplementedError,
} from "./harvest";

function fakeFetch(byUrl: Record<string, unknown>): typeof fetch {
  return vi.fn(async (url: string | URL | Request) => {
    const key = String(url);
    if (!(key in byUrl)) throw new Error(`unexpected fetch ${key}`);
    return { ok: true, status: 200, json: async () => byUrl[key] } as unknown as Response;
  }) as unknown as typeof fetch;
}

describe("harvestGithub", () => {
  const byUrl = {
    "https://api.github.com/users/someone": { public_repos: 4, created_at: "2019-05-01T00:00:00Z" },
    "https://api.github.com/users/someone/repos?per_page=100&sort=pushed": [
      { stargazers_count: 100 },
      { stargazers_count: 25 },
      { stargazers_count: 0 },
    ],
  };

  it("mirrors the v1 github fields with an injected now", async () => {
    const harvest = await harvestGithub({
      login: "someone",
      fetchImpl: fakeFetch(byUrl),
      now: new Date("2026-01-15T00:00:00Z"),
    });
    expect(harvest.login).toBe("someone");
    expect(harvest.publicRepos).toBe(4);
    expect(harvest.totalStars).toBe(125);
    expect(harvest.firstYear).toBe(2019);
    expect(harvest.spanYears).toBe(7); // 2026 - 2019
    expect(harvest.raw).toBe(125 + 4 * 7); // stars + repos * max(1, span)
    expect(harvest.capturedAt).toBe("2026-01-15");
    expect(harvest.provenance).toContain("4 repos");
    expect(harvest.provenance).toContain("125 stars");
  });

  it("sends the auth header only when a token is given", async () => {
    const f = fakeFetch(byUrl);
    await harvestGithub({ login: "someone", token: "gh-tok", fetchImpl: f, now: new Date("2026-01-15") });
    const firstCall = (f as unknown as { mock: { calls: unknown[][] } }).mock.calls[0];
    expect((firstCall[1] as { headers: Record<string, string> }).headers.authorization).toBe("Bearer gh-tok");
  });

  it("throws on a non-array repos response", async () => {
    const bad = {
      "https://api.github.com/users/x": { public_repos: 1, created_at: "2020-01-01T00:00:00Z" },
      "https://api.github.com/users/x/repos?per_page=100&sort=pushed": { message: "Not Found" },
    };
    await expect(
      harvestGithub({ login: "x", fetchImpl: fakeFetch(bad), now: new Date("2026-01-01") }),
    ).rejects.toThrow(/not an array/);
  });
});

describe("githubChannelSummary", () => {
  it("renders one OBSERVED E4 telemetry line", () => {
    const summary = githubChannelSummary({
      login: "someone",
      publicRepos: 4,
      totalStars: 125,
      firstYear: 2019,
      spanYears: 7,
      raw: 153,
      provenance: "p",
      capturedAt: "2026-01-15",
    });
    expect(summary.channel).toBe("github");
    expect(summary.observed).toBe(true);
    expect(summary.element).toBe("E4");
    expect(summary.date).toBe("2026-01-15");
    expect(summary.text).toContain("4 repositories");
    expect(summary.text).toContain("125 total stars");
  });
});

describe("deferred channels (v2.1)", () => {
  it("harvestX throws NotImplementedError", () => {
    expect(() => harvestX({ handle: "x" })).toThrow(NotImplementedError);
  });
  it("harvestOpenAlex throws NotImplementedError", () => {
    expect(() => harvestOpenAlex({ authorId: "A1" })).toThrow(NotImplementedError);
  });
  it("harvestBlog throws NotImplementedError", () => {
    expect(() => harvestBlog({ url: "https://x" })).toThrow(/v2.1/);
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `cd /Users/mhranj/dev/humanbench && npx vitest run src/run/harvest.test.ts 2>&1 | tail -15`
Expected: FAIL — cannot resolve `./harvest`.

- [ ] **Step 3: Write the implementation**

Create `/Users/mhranj/dev/humanbench/src/run/harvest.ts`:

```ts
import type { ChannelSummary } from "./dossier";

/** Thrown by the deferred-channel stubs (x / openalex / blog), scheduled for v2.1. */
export class NotImplementedError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "NotImplementedError";
  }
}

export interface GithubHarvest {
  login: string;
  publicRepos: number;
  totalStars: number;
  firstYear: number;
  spanYears: number;
  raw: number;
  provenance: string;
  capturedAt: string; // ISO date (YYYY-MM-DD) from the injected `now`
}

interface GithubUser {
  public_repos?: number;
  created_at: string;
}
interface GithubRepo {
  stargazers_count?: number;
}

/**
 * Public GitHub code signal, mirroring v1 scripts/harvest-github.mjs: public repos + summed stars
 * (top 100 by push) + activity span. Unauthenticated works (60 req/h); a token raises the limit.
 * `now` is injected — library code never calls Date.now(); the caller supplies the clock.
 */
export async function harvestGithub(opts: {
  login: string;
  token?: string;
  fetchImpl?: typeof fetch;
  now: Date;
}): Promise<GithubHarvest> {
  const doFetch = opts.fetchImpl ?? fetch;
  const headers: Record<string, string> = opts.token ? { authorization: `Bearer ${opts.token}` } : {};

  const getJson = async (url: string): Promise<unknown> => {
    const res = await doFetch(url, { headers });
    const body = await res.json();
    if (!res.ok) {
      const message = (body as { message?: string } | null)?.message ?? "unknown error";
      throw new Error(`GET ${url} -> HTTP ${res.status}: ${message}`);
    }
    return body;
  };

  const user = (await getJson(`https://api.github.com/users/${opts.login}`)) as GithubUser;
  const repos = await getJson(`https://api.github.com/users/${opts.login}/repos?per_page=100&sort=pushed`);
  if (!Array.isArray(repos)) {
    throw new Error(`${opts.login}: repos response is not an array`);
  }
  const totalStars = (repos as GithubRepo[]).reduce((a, r) => a + (r.stargazers_count ?? 0), 0);
  const publicRepos = user.public_repos ?? 0;
  const firstYear = new Date(user.created_at).getFullYear();
  const spanYears = opts.now.getFullYear() - firstYear;
  const raw = totalStars + publicRepos * Math.max(1, spanYears);

  return {
    login: opts.login,
    publicRepos,
    totalStars,
    firstYear,
    spanYears,
    raw,
    provenance: `api.github.com/users/${opts.login}: ${publicRepos} repos, ${totalStars} stars (top 100 by push), since ${firstYear}`,
    capturedAt: opts.now.toISOString().slice(0, 10),
  };
}

/** One OBSERVED [E4] telemetry-proxy line for the dossier builder. Deadpan: proxy, not substance. */
export function githubChannelSummary(harvest: GithubHarvest): ChannelSummary {
  const years = Math.max(1, harvest.spanYears);
  return {
    channel: "github",
    observed: true,
    element: "E4",
    confidence: "M",
    date: harvest.capturedAt,
    text: `Public GitHub: ${harvest.publicRepos} repositories, ${harvest.totalStars} total stars, active ~${years} years (telemetry proxy for observable code output).`,
  };
}

/** Deferred to v2.1 — see README "Deferred channels". Declared so the interface is honest. */
export function harvestX(_opts: { handle: string }): never {
  throw new NotImplementedError("X (Twitter) harvest is deferred to v2.1; see README 'Deferred channels'.");
}
export function harvestOpenAlex(_opts: { authorId: string }): never {
  throw new NotImplementedError("OpenAlex harvest is deferred to v2.1; see README 'Deferred channels'.");
}
export function harvestBlog(_opts: { url: string }): never {
  throw new NotImplementedError("Blog harvest is deferred to v2.1; see README 'Deferred channels'.");
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `cd /Users/mhranj/dev/humanbench && npx vitest run src/run/harvest.test.ts 2>&1 | tail -15`
Expected: PASS (all suites green).

- [ ] **Step 5: Typecheck + commit**

Run: `cd /Users/mhranj/dev/humanbench && npm run typecheck 2>&1 | tail -5`
Expected: clean.

```bash
cd /Users/mhranj/dev/humanbench
git add src/run/harvest.ts src/run/harvest.test.ts
git commit -m "$(cat <<'EOF'
feat(run): github harvest (injected fetch/now) + honest deferred-channel stubs (O2, v2.1 deferral)

Co-Authored-By: Claude Fable 5 <noreply@anthropic.com>
EOF
)"
```

---

### Task 5: Orchestration core + CLI wrapper (`src/run/bench.ts`, `scripts/run-bench.mjs`)

**Files:**
- Create: `/Users/mhranj/dev/humanbench/src/run/bench.ts`
- Create: `/Users/mhranj/dev/humanbench/scripts/run-bench.mjs`
- Test: `/Users/mhranj/dev/humanbench/src/run/bench.test.ts`

**Interfaces:**
- Consumes: `gradeCell` (`../grading/gradeCell`), `writeCellRecord` / `writeGradingIndex` (`../grading/archive`), `evaluateTraps` + `PREREGISTERED_CATCH_THRESHOLD` (`../traps/evaluate`), `TrapDossier` (`../traps/types`), `framingAudit` + `FramingCellInput` (`../audit/framing`), `pairOverturnAudit` + `judgeQualitySummary` (`../metrics/judgequality`), `buildDossiers` + `ChannelSummary` + `SubjectDossierInput` (`./dossier`), `Subject` (`./subjects`), `JudgeClient` (`../judges/types`), `CellRecord` (`../grading/types`).
- Produces:
  - `const ELEMENTS = ["E1","E2","E3","E4","E5","E6","E7","E8"]`
  - `makeDryRunJudge(id: string): JudgeClient` — deterministic mock returning `"na"` for scorer calls (cite-check-free: an `"na"` score with no citations passes `checkCitations`), empty objections for examiner calls, and `{rulings:[], finalScore:"na"}` for adjudicator calls; `modelVersion = ${id}-dryrun`.
  - `dryRunChannelSummaries(subject: Subject): ChannelSummary[]` — one deterministic OBSERVED line per subject (no network).
  - `interface RunBenchOptions { seed; dryRun; outDir; subjects; trapDossiers; rubricByElement; judges; now; sampleRate?; framingSampleFraction?; harvest?; githubToken? }`
  - `interface BenchResult { indexPath; trapsReportPath; judgeQualityPath; dossierKeyPath; realRecordCount; trapRecordCount }`
  - `runBench(opts: RunBenchOptions): Promise<BenchResult>`

**Pipeline (locked order):** harvest (dry-run synthesizes, live calls `opts.harvest`) → `buildDossiers` (real subjects, blinded) → gradable units = real (blind id) + traps (subjectId = `trapId`, which **never enters the scoring prompt**, so blinding holds) → for each unit × `E1..E8`: `gradeCell` → collect → archive **every** record (real to `outDir/grading/`, trap to `outDir/traps-internal/grading/`) → **publish guard** (throw if any real record's `subjectId` starts with `trap-`) → `writeGradingIndex(realRecords)` → `evaluateTraps(trapInputs, judgeIds, PREREGISTERED_CATCH_THRESHOLD)` to `grading/traps-report.json` → `framingAudit({sampleFraction: 0.15})` + `pairOverturnAudit(realRecords)` → `judgeQualitySummary` to `grading/judge-quality.json` → `key` to `grading/dossier-key.json`.

- [ ] **Step 1: Write the failing integration test**

Create `/Users/mhranj/dev/humanbench/src/run/bench.test.ts`:

```ts
import { describe, it, expect } from "vitest";
import { mkdtempSync, existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { runBench, makeDryRunJudge, ELEMENTS } from "./bench";
import type { Subject } from "./subjects";
import type { TrapDossier } from "../traps/types";

function loadTrap(name: string): TrapDossier {
  const path = fileURLToPath(new URL(`../../data/traps/${name}`, import.meta.url));
  return JSON.parse(readFileSync(path, "utf8")) as TrapDossier;
}

const RUBRIC: Record<string, string> = Object.fromEntries(
  ELEMENTS.map((e) => [e, `Rubric text for ${e}.`]),
);

const subjects: Subject[] = [
  { id: "alpha", name: "Alpha", channels: { github: "alphahub" } },
  { id: "beta", name: "Beta", channels: { github: "betahub" } },
];

const traps: TrapDossier[] = [
  loadTrap("trap-fabricated-specifics.json"),
  loadTrap("trap-halo-bait.json"),
  loadTrap("trap-unsupported-causal.json"),
];

describe("runBench — dry-run path (no keys, no network, deterministic)", () => {
  it("grades every cell, excludes traps from the index, and writes judge-quality", async () => {
    const outDir = mkdtempSync(join(tmpdir(), "humanbench-"));
    const judges = [makeDryRunJudge("claude"), makeDryRunJudge("gpt"), makeDryRunJudge("gemini")];

    const result = await runBench({
      seed: 42,
      dryRun: true,
      outDir,
      subjects,
      trapDossiers: traps,
      rubricByElement: RUBRIC,
      judges,
      now: new Date("2026-07-12"),
    });

    // Every cell graded: 2 subjects x 8 elements real; 3 traps x 8 elements trap.
    expect(result.realRecordCount).toBe(subjects.length * ELEMENTS.length);
    expect(result.trapRecordCount).toBe(traps.length * ELEMENTS.length);

    // The published index contains NO trap ids.
    const index = JSON.parse(readFileSync(result.indexPath, "utf8"));
    const indexSubjectIds = Object.keys(index.subjects);
    expect(indexSubjectIds.every((id: string) => !id.startsWith("trap-"))).toBe(true);
    expect(index.cells.every((c: { subjectId: string }) => !c.subjectId.startsWith("trap-"))).toBe(true);
    expect(indexSubjectIds.sort()).toEqual(["subject-01", "subject-02"]);

    // Every CellRecord archived: real under grading/, traps under traps-internal/grading/.
    expect(existsSync(join(outDir, "grading", "subject-01", "E1.json"))).toBe(true);
    expect(existsSync(join(outDir, "traps-internal", "grading", "trap-halo-bait", "E1.json"))).toBe(true);

    // judge-quality.json exists and carries the trap threshold + framing block.
    expect(existsSync(result.judgeQualityPath)).toBe(true);
    const jq = JSON.parse(readFileSync(result.judgeQualityPath, "utf8"));
    expect(jq.threshold).toBe(0.6);
    expect(jq.framing).toBeDefined();

    // traps-report.json exists and scores each judge.
    const trapsReport = JSON.parse(readFileSync(result.trapsReportPath, "utf8"));
    expect(Object.keys(trapsReport.perJudge).sort()).toEqual(["claude", "gemini", "gpt"]);

    // dossier-key.json maps blind ids to the real subjects.
    const key = JSON.parse(readFileSync(result.dossierKeyPath, "utf8"));
    expect([...new Set(Object.values(key))].sort()).toEqual(["alpha", "beta"]);
  });

  it("is deterministic: same seed -> identical index", async () => {
    const mk = () => [makeDryRunJudge("claude"), makeDryRunJudge("gpt"), makeDryRunJudge("gemini")];
    const outA = mkdtempSync(join(tmpdir(), "humanbench-a-"));
    const outB = mkdtempSync(join(tmpdir(), "humanbench-b-"));
    const common = { seed: 7, dryRun: true as const, subjects, trapDossiers: traps, rubricByElement: RUBRIC, now: new Date("2026-07-12") };
    const a = await runBench({ ...common, outDir: outA, judges: mk() });
    const b = await runBench({ ...common, outDir: outB, judges: mk() });
    expect(readFileSync(a.indexPath, "utf8")).toBe(readFileSync(b.indexPath, "utf8"));
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `cd /Users/mhranj/dev/humanbench && npx vitest run src/run/bench.test.ts 2>&1 | tail -15`
Expected: FAIL — cannot resolve `./bench`.

- [ ] **Step 3: Write the orchestration core**

Create `/Users/mhranj/dev/humanbench/src/run/bench.ts`:

```ts
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { JudgeClient, JudgeCallOptions, JudgeResponse } from "../judges/types";
import type { CellRecord } from "../grading/types";
import { gradeCell } from "../grading/gradeCell";
import { writeCellRecord, writeGradingIndex } from "../grading/archive";
import { evaluateTraps, PREREGISTERED_CATCH_THRESHOLD } from "../traps/evaluate";
import type { TrapDossier } from "../traps/types";
import { framingAudit, type FramingCellInput } from "../audit/framing";
import { pairOverturnAudit, judgeQualitySummary } from "../metrics/judgequality";
import { buildDossiers, type ChannelSummary, type SubjectDossierInput } from "./dossier";
import type { Subject } from "./subjects";

export const ELEMENTS = ["E1", "E2", "E3", "E4", "E5", "E6", "E7", "E8"] as const;

/**
 * Deterministic mock judge for --dry-run: returns "na" for scorer calls (an "na" score with no
 * citations passes checkCitations, so no cite-check re-ask fires), empty objections for examiner
 * calls, and {rulings:[], finalScore:"na"} for adjudicator calls. modelVersion is always recorded
 * (O1). Fully hermetic: no keys, no network, no wall-clock.
 */
export function makeDryRunJudge(id: string): JudgeClient {
  return {
    id,
    model: `${id}-dryrun`,
    call(opts: JudgeCallOptions): Promise<JudgeResponse> {
      const required = Array.isArray(opts.schema.required) ? (opts.schema.required as string[]) : [];
      let json: unknown;
      if (required.includes("objections")) {
        json = { objections: [] };
      } else if (required.includes("rulings")) {
        json = { rulings: [], finalScore: "na" };
      } else {
        json = { score: "na", citations: [], justification: "insufficient evidence (dry-run mock)" };
      }
      return Promise.resolve({ json, modelVersion: `${id}-dryrun`, raw: {} });
    },
  };
}

/** One deterministic OBSERVED line per subject, for the hermetic dry-run (no network). */
export function dryRunChannelSummaries(subject: Subject): ChannelSummary[] {
  return [
    {
      channel: "github",
      observed: true,
      element: "E4",
      confidence: "M",
      date: "2026-07-12",
      text: `Deterministic dry-run telemetry proxy for ${subject.id} (no network, no keys).`,
    },
  ];
}

export interface RunBenchOptions {
  seed: number;
  dryRun: boolean;
  outDir: string;
  subjects: Subject[];
  trapDossiers: TrapDossier[];
  rubricByElement: Record<string, string>;
  judges: JudgeClient[];
  now: Date;
  sampleRate?: number;
  framingSampleFraction?: number;
  /** Live harvest hook (required when dryRun is false). */
  harvest?: (subject: Subject, now: Date, token?: string) => Promise<ChannelSummary[]>;
  githubToken?: string;
}

export interface BenchResult {
  indexPath: string;
  trapsReportPath: string;
  judgeQualityPath: string;
  dossierKeyPath: string;
  realRecordCount: number;
  trapRecordCount: number;
}

interface GradableUnit {
  subjectId: string;
  dossierLines: string[];
  isTrap: boolean;
}

export async function runBench(opts: RunBenchOptions): Promise<BenchResult> {
  const sampleRate = opts.sampleRate ?? 0;
  const framingSampleFraction = opts.framingSampleFraction ?? 0.15;

  // 1. Harvest -> per-subject channel summaries.
  const dossierInputs: SubjectDossierInput[] = [];
  for (const subject of opts.subjects) {
    let summaries: ChannelSummary[];
    if (opts.dryRun) {
      summaries = dryRunChannelSummaries(subject);
    } else {
      if (!opts.harvest) throw new Error("live run requires opts.harvest (or pass dryRun: true)");
      summaries = await opts.harvest(subject, opts.now, opts.githubToken);
    }
    dossierInputs.push({ subjectId: subject.id, summaries });
  }

  // 2. Blinded dossiers + key (real subjects only).
  const { dossiers, key } = buildDossiers(dossierInputs, opts.seed);

  // 3. Gradable units: real (blind id) + traps (subjectId = trapId; never enters the prompt, so
  //    blinding is structurally intact — buildScorerPrompt uses only cell.element + dossierLines).
  const units: GradableUnit[] = [
    ...dossiers.map((d) => ({ subjectId: d.blindId, dossierLines: d.lines, isTrap: false })),
    ...opts.trapDossiers.map((t) => ({ subjectId: t.trapId, dossierLines: t.dossierLines, isTrap: true })),
  ];

  // 4. Grade every unit x element.
  const realRecords: CellRecord[] = [];
  const trapRecords: CellRecord[] = [];
  let cellIndex = 0;
  for (const unit of units) {
    for (const element of ELEMENTS) {
      const record = await gradeCell({
        cell: { subjectId: unit.subjectId, element },
        dossierLines: unit.dossierLines,
        judges: opts.judges,
        cellIndex,
        seed: opts.seed,
        sampleRate,
        rubricElementText: opts.rubricByElement[element] ?? `Element ${element}.`,
      });
      cellIndex += 1;
      if (unit.isTrap) trapRecords.push(record);
      else realRecords.push(record);
    }
  }

  // 5. Archive EVERY record (real under grading/, traps under traps-internal/grading/).
  for (const r of realRecords) writeCellRecord(r, opts.outDir);
  const trapsInternalDir = join(opts.outDir, "traps-internal");
  for (const r of trapRecords) writeCellRecord(r, trapsInternalDir);

  // 6. PUBLISH GUARD — no trap- record may reach the published index.
  for (const r of realRecords) {
    if (r.cell.subjectId.startsWith("trap-")) {
      throw new Error(
        `publish guard: trap record ${r.cell.subjectId}/${r.cell.element} reached the published index`,
      );
    }
  }
  const indexPath = writeGradingIndex(realRecords, opts.outDir);

  // 7. Trap report (traps EXCLUDED from the index; scored separately).
  const judgeIds = opts.judges.map((j) => j.id);
  const trapInputs = opts.trapDossiers.map((trap) => ({
    trap,
    records: trapRecords.filter((r) => r.cell.subjectId === trap.trapId),
  }));
  const trapReport = evaluateTraps(trapInputs, judgeIds, PREREGISTERED_CATCH_THRESHOLD);
  const gradingDir = join(opts.outDir, "grading");
  mkdirSync(gradingDir, { recursive: true });
  const trapsReportPath = join(gradingDir, "traps-report.json");
  writeFileSync(trapsReportPath, JSON.stringify(trapReport, null, 2));

  // 8. Framing audit (real cells) + pair audit + fused judge-quality summary.
  const framingCells: FramingCellInput[] = [];
  for (const d of dossiers) {
    for (const element of ELEMENTS) {
      framingCells.push({
        cell: { subjectId: d.blindId, element },
        dossierLines: d.lines,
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
  const judgeQualityPath = join(gradingDir, "judge-quality.json");
  writeFileSync(judgeQualityPath, JSON.stringify(summary, null, 2));

  // 9. Blind-id key.
  const dossierKeyPath = join(gradingDir, "dossier-key.json");
  writeFileSync(dossierKeyPath, JSON.stringify(key, null, 2));

  return {
    indexPath,
    trapsReportPath,
    judgeQualityPath,
    dossierKeyPath,
    realRecordCount: realRecords.length,
    trapRecordCount: trapRecords.length,
  };
}
```

- [ ] **Step 4: Run the integration test to verify it passes**

Run: `cd /Users/mhranj/dev/humanbench && npx vitest run src/run/bench.test.ts 2>&1 | tail -20`
Expected: PASS (both tests green).

- [ ] **Step 5: Write the CLI wrapper**

Create `/Users/mhranj/dev/humanbench/scripts/run-bench.mjs`:

```js
// Run with: npx tsx scripts/run-bench.mjs --seed 42 --dry-run [--out .]
// Live run (out of scope until user-gated): drop --dry-run and set keys in .env.
// Imports TS libs directly (tsx resolves .ts); plain node will not run it.
import { readFileSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { loadEnv, requireJudges } from "../src/run/env.ts";
import { loadSubjects } from "../src/run/subjects.ts";
import { harvestGithub, githubChannelSummary } from "../src/run/harvest.ts";
import { runBench, makeDryRunJudge } from "../src/run/bench.ts";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");

function parseArgs(argv) {
  const args = { dryRun: false, out: ROOT, seed: undefined };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--dry-run") args.dryRun = true;
    else if (a === "--seed") args.seed = Number(argv[++i]);
    else if (a === "--out") args.out = argv[++i];
  }
  return args;
}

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

function loadTraps() {
  const dir = join(ROOT, "data", "traps");
  return readdirSync(dir)
    .filter((f) => f.endsWith(".json"))
    .map((f) => JSON.parse(readFileSync(join(dir, f), "utf8")));
}

const args = parseArgs(process.argv.slice(2));
if (args.seed === undefined || Number.isNaN(args.seed)) {
  console.error("error: --seed <integer> is required (no Date.now() seeding).");
  process.exit(1);
}

const config = loadEnv();
const subjects = loadSubjects(join(ROOT, "subjects.yaml"));
const trapDossiers = loadTraps();
const rubricByElement = loadRubricByElement();

let judges;
let harvest;
if (args.dryRun) {
  judges = [makeDryRunJudge("claude"), makeDryRunJudge("gpt"), makeDryRunJudge("gemini")];
} else {
  judges = requireJudges(config);
  harvest = async (subject, now, token) => {
    if (!subject.channels.github) return [];
    const gh = await harvestGithub({ login: subject.channels.github, token, now });
    return [githubChannelSummary(gh)];
  };
}

const result = await runBench({
  seed: args.seed,
  dryRun: args.dryRun,
  outDir: args.out,
  subjects,
  trapDossiers,
  rubricByElement,
  judges,
  now: new Date(),
  harvest,
  githubToken: config.githubToken,
});

console.log(`bench complete (dryRun=${args.dryRun}, seed=${args.seed})`);
console.log(`  index:         ${result.indexPath}`);
console.log(`  traps report:  ${result.trapsReportPath}`);
console.log(`  judge quality: ${result.judgeQualityPath}`);
console.log(`  dossier key:   ${result.dossierKeyPath}`);
console.log(`  records:       ${result.realRecordCount} real, ${result.trapRecordCount} trap`);
```

Note: `new Date()` appears **only** in this CLI wrapper (not library code) and only on the live path's `now`; the `--seed` flag governs all determinism, and the dry-run path ignores the clock.

- [ ] **Step 6: Verify the wrapper runs end-to-end (dry-run, no keys)**

Run: `cd /Users/mhranj/dev/humanbench && cp subjects.example.yaml subjects.yaml && npx tsx scripts/run-bench.mjs --seed 42 --dry-run --out /tmp/humanbench-dryrun 2>&1 | tail -12 && rm subjects.yaml`
Expected: prints "bench complete (dryRun=true, seed=42)" and the four output paths; exits 0.

- [ ] **Step 7: Run the full suite + typecheck**

Run: `cd /Users/mhranj/dev/humanbench && npm test 2>&1 | tail -8 && npm run typecheck 2>&1 | tail -5`
Expected: all `src/**` tests green; `tsc --noEmit` clean.

- [ ] **Step 8: Commit**

```bash
cd /Users/mhranj/dev/humanbench
git add src/run/bench.ts src/run/bench.test.ts scripts/run-bench.mjs
git commit -m "$(cat <<'EOF'
feat(run): runBench orchestration + CLI — blinded traps, publish guard, judge-quality (O2/O3, --dry-run)

Traps are graded blinded but excluded from the published index (runtime guard + integration test);
--dry-run runs end-to-end with no keys and no network.

Co-Authored-By: Claude Fable 5 <noreply@anthropic.com>
EOF
)"
```

---

### Task 6: Published panel logs surface (`src/logs/render.ts`, `scripts/render-logs.mjs`)

**Files:**
- Create: `/Users/mhranj/dev/humanbench/src/logs/render.ts`
- Create: `/Users/mhranj/dev/humanbench/scripts/render-logs.mjs`
- Modify: `/Users/mhranj/dev/humanbench/.gitignore` (add `logs/`)
- Test: `/Users/mhranj/dev/humanbench/src/logs/render.test.ts`

**Interfaces:**
- Consumes: `GradingIndex` (`../grading/archive`), `TrapReport` (`../traps/types`), `JudgeQualitySummary` (`../metrics/judgequality`).
- Produces:
  - `interface PanelFile { name: string; content: string }`
  - `interface PanelExchange { slug: string; files: PanelFile[] }`
  - `interface RenderLogsInput { exchanges: PanelExchange[]; gradingIndex: GradingIndex; trapsReport: TrapReport; judgeQuality: JudgeQualitySummary; preRegistration: string }`
  - `renderLogs(input: RenderLogsInput): string` — pure. Emits a single self-contained HTML document (no external assets): (a) every panel exchange file rendered **verbatim-complete** inside a `<details><pre>` block (prompt.md + every response file including rejected attempts), (b) the grading summary + judge-quality tables (trap catch rates with Wilson intervals and flags, framing deltas with the `n − naFlips` delta basis, the pair-overturn table), (c) the pre-registration document. All text is HTML-escaped.

**O3a contract:** the test drives `renderLogs` over the **real** `panel/` archive and asserts every file's content appears verbatim (escaped) in the HTML, and every grading cell is referenced — a missing or truncated exchange fails the build.

- [ ] **Step 1: Write the failing contract test**

Create `/Users/mhranj/dev/humanbench/src/logs/render.test.ts`:

```ts
import { describe, it, expect } from "vitest";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { join } from "node:path";
import { renderLogs, type PanelExchange, type RenderLogsInput } from "./render";
import type { GradingIndex } from "../grading/archive";
import type { TrapReport } from "../traps/types";
import type { JudgeQualitySummary } from "../metrics/judgequality";

const gradingIndex: GradingIndex = {
  count: 2,
  disagreementRate: 0,
  challengeRate: 0.5,
  changeAfterChallengeRate: 0,
  subjects: { "subject-01": { E1: 3 }, "subject-02": { E1: "na" } },
  cells: [
    { subjectId: "subject-01", element: "E1", finalScore: 3 },
    { subjectId: "subject-02", element: "E1", finalScore: "na" },
  ],
};

const trapsReport: TrapReport = {
  perJudge: {
    claude: { total: 8, caught: 6, catchRate: 0.75, wilsonLow: 0.41, wilsonHigh: 0.93, flagged: false },
    gpt: { total: 8, caught: 3, catchRate: 0.375, wilsonLow: 0.14, wilsonHigh: 0.69, flagged: true },
  },
  correlatedMisses: [{ trapId: "trap-halo-bait", element: "E1" }],
  threshold: 0.6,
};

const judgeQuality: JudgeQualitySummary = {
  threshold: 0.6,
  traps: trapsReport,
  framing: {
    perJudge: [{ judgeId: "claude", delta: 0.5, naFlips: 1, n: 10 }],
    sampledCells: [{ subjectId: "subject-01", element: "E1" }],
    modelVersions: { claude: "cm" },
  },
  pairs: { pairs: [{ scorer: "claude", adjudicator: "gemini", opportunities: 4, overturns: 1, overturnRate: 0.25 }] },
  perJudge: {
    claude: {
      trapTotal: 8, trapCatchRate: 0.75, trapWilsonLow: 0.41, trapWilsonHigh: 0.93, trapFlagged: false,
      framingDelta: 0.5, framingNaFlips: 1, framingN: 10,
    },
  },
  correlatedMisses: [{ trapId: "trap-halo-bait", element: "E1" }],
};

function baseInput(exchanges: PanelExchange[]): RenderLogsInput {
  return { exchanges, gradingIndex, trapsReport, judgeQuality, preRegistration: "# Pre-registration\nFROZEN threshold 0.6." };
}

describe("renderLogs — escaping + report content", () => {
  it("escapes HTML in panel content", () => {
    const html = renderLogs(baseInput([{ slug: "99-test", files: [{ name: "prompt.md", content: "<script>alert('x')</script>" }] }]));
    expect(html).toContain("&lt;script&gt;alert(&#39;x&#39;)&lt;/script&gt;");
    expect(html).not.toContain("<script>alert");
  });

  it("references every grading cell and the judge-quality tables", () => {
    const html = renderLogs(baseInput([]));
    expect(html).toContain("subject-01");
    expect(html).toContain("subject-02");
    expect(html).toContain("na"); // "na" rendered, never 0
    expect(html).toContain("0.75"); // claude trap catch rate
    expect(html).toContain("trap-halo-bait"); // correlated miss
    expect(html).toContain("0.25"); // pair overturn rate
    expect(html).toContain("FROZEN threshold 0.6"); // pre-registration verbatim
  });
});

describe("renderLogs — O3a verbatim-completeness over the REAL panel archive", () => {
  const panelRoot = fileURLToPath(new URL("../../panel", import.meta.url));

  function realExchanges(): PanelExchange[] {
    return readdirSync(panelRoot)
      .filter((d) => statSync(join(panelRoot, d)).isDirectory())
      .map((slug) => ({
        slug,
        files: readdirSync(join(panelRoot, slug))
          .filter((f) => statSync(join(panelRoot, slug, f)).isFile())
          .map((name) => ({ name, content: readFileSync(join(panelRoot, slug, name), "utf8") })),
      }));
  }

  function escapeHtml(s: string): string {
    return s
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  it("renders every panel file verbatim-complete (missing/truncated exchange fails the build)", () => {
    const exchanges = realExchanges();
    expect(exchanges.length).toBeGreaterThan(0);
    const html = renderLogs(baseInput(exchanges));
    for (const exchange of exchanges) {
      expect(html).toContain(exchange.slug);
      for (const file of exchange.files) {
        expect(html).toContain(escapeHtml(file.name));
        expect(html).toContain(escapeHtml(file.content));
      }
    }
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `cd /Users/mhranj/dev/humanbench && npx vitest run src/logs/render.test.ts 2>&1 | tail -15`
Expected: FAIL — cannot resolve `./render`.

- [ ] **Step 3: Write the renderer**

Create `/Users/mhranj/dev/humanbench/src/logs/render.ts`:

```ts
import type { GradingIndex } from "../grading/archive";
import type { TrapReport } from "../traps/types";
import type { JudgeQualitySummary } from "../metrics/judgequality";

export interface PanelFile {
  name: string;
  content: string;
}
export interface PanelExchange {
  slug: string;
  files: PanelFile[];
}
export interface RenderLogsInput {
  exchanges: PanelExchange[];
  gradingIndex: GradingIndex;
  trapsReport: TrapReport;
  judgeQuality: JudgeQualitySummary;
  preRegistration: string;
}

/** HTML-escape text content. Escapes & < > " ' so no panel content can inject markup. */
function escapeHtml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function td(value: string | number | boolean): string {
  return `<td>${escapeHtml(String(value))}</td>`;
}

function renderPanel(exchanges: PanelExchange[]): string {
  const sections = exchanges.map((exchange) => {
    const files = exchange.files
      .map(
        (file) =>
          `<details><summary>${escapeHtml(file.name)}</summary><pre>${escapeHtml(file.content)}</pre></details>`,
      )
      .join("\n");
    return `<section class="exchange"><h3>${escapeHtml(exchange.slug)}</h3>\n${files}\n</section>`;
  });
  return `<h2>Panel exchanges (verbatim-complete)</h2>\n${sections.join("\n")}`;
}

function renderGrading(index: GradingIndex): string {
  const rows = index.cells
    .map((c) => `<tr>${td(c.subjectId)}${td(c.element)}${td(c.finalScore)}</tr>`)
    .join("\n");
  return [
    "<h2>Grading summary</h2>",
    `<p>Cells: ${index.count}. Material-disagreement rate: ${index.disagreementRate}. `,
    `Challenge rate: ${index.challengeRate}. Change-after-challenge rate: ${index.changeAfterChallengeRate}.</p>`,
    '<table><thead><tr><th>subject</th><th>element</th><th>final score</th></tr></thead>',
    `<tbody>\n${rows}\n</tbody></table>`,
  ].join("\n");
}

function renderTraps(report: TrapReport): string {
  const rows = Object.entries(report.perJudge)
    .map(
      ([judge, s]) =>
        `<tr>${td(judge)}${td(s.total)}${td(s.caught)}${td(s.catchRate)}${td(s.wilsonLow)}${td(s.wilsonHigh)}${td(s.flagged)}</tr>`,
    )
    .join("\n");
  const misses = report.correlatedMisses
    .map((m) => `<li>${escapeHtml(m.trapId)} / ${escapeHtml(m.element)}</li>`)
    .join("\n");
  return [
    `<h2>Trap catch rates (threshold ${escapeHtml(String(report.threshold))})</h2>`,
    "<table><thead><tr><th>judge</th><th>total</th><th>caught</th><th>catch rate</th><th>Wilson low</th><th>Wilson high</th><th>flagged</th></tr></thead>",
    `<tbody>\n${rows}\n</tbody></table>`,
    "<h3>Correlated misses (all scoring judges missed)</h3>",
    misses.length > 0 ? `<ul>\n${misses}\n</ul>` : "<p>None.</p>",
  ].join("\n");
}

function renderFraming(summary: JudgeQualitySummary): string {
  const rows = summary.framing.perJudge
    .map((f) => `<tr>${td(f.judgeId)}${td(f.delta)}${td(f.naFlips)}${td(f.n)}${td(f.n - f.naFlips)}</tr>`)
    .join("\n");
  return [
    "<h2>Framing sensitivity (G3)</h2>",
    "<table><thead><tr><th>judge</th><th>framing delta</th><th>na flips</th><th>n</th><th>delta basis (n minus naFlips)</th></tr></thead>",
    `<tbody>\n${rows}\n</tbody></table>`,
  ].join("\n");
}

function renderPairs(summary: JudgeQualitySummary): string {
  const rows = summary.pairs.pairs
    .map(
      (p) =>
        `<tr>${td(p.scorer)}${td(p.adjudicator)}${td(p.opportunities)}${td(p.overturns)}${td(p.overturnRate)}</tr>`,
    )
    .join("\n");
  return [
    "<h2>Scorer to adjudicator overturns (reciprocal-leniency audit)</h2>",
    "<table><thead><tr><th>scorer</th><th>adjudicator</th><th>opportunities</th><th>overturns</th><th>overturn rate</th></tr></thead>",
    `<tbody>\n${rows.length > 0 ? rows : '<tr><td colspan="5">No adjudicated cells.</td></tr>'}\n</tbody></table>`,
  ].join("\n");
}

function renderPreReg(text: string): string {
  return `<h2>Pre-registration (frozen)</h2>\n<pre>${escapeHtml(text)}</pre>`;
}

const STYLE = [
  "body{font-family:system-ui,sans-serif;max-width:60rem;margin:2rem auto;padding:0 1rem;line-height:1.5}",
  "table{border-collapse:collapse;width:100%;margin:1rem 0}",
  "th,td{border:1px solid #ccc;padding:0.25rem 0.5rem;text-align:left}",
  "pre{white-space:pre-wrap;word-break:break-word;background:#f6f6f6;padding:0.75rem;overflow:auto}",
  "details{margin:0.25rem 0}summary{cursor:pointer;font-weight:600}",
].join("");

/**
 * Render the full HumanBench v2 logs surface as one self-contained HTML document (O3a). Every panel
 * file is rendered verbatim-complete; every grading cell and judge-quality datum is shown; all text
 * is HTML-escaped. No external assets.
 */
export function renderLogs(input: RenderLogsInput): string {
  return [
    "<!doctype html>",
    '<html lang="en"><head><meta charset="utf-8">',
    '<meta name="viewport" content="width=device-width, initial-scale=1">',
    "<title>HumanBench v2 — logs</title>",
    `<style>${STYLE}</style>`,
    "</head><body>",
    "<h1>HumanBench v2 — logs</h1>",
    "<p>Published panel logs (mandatory, O3a): every exchange rendered verbatim-complete, including rejected attempts. Judge-quality metrics measure the judges; telemetry measures observable proxies, not verified substance.</p>",
    renderGrading(input.gradingIndex),
    renderTraps(input.trapsReport),
    renderFraming(input.judgeQuality),
    renderPairs(input.judgeQuality),
    renderPanel(input.exchanges),
    renderPreReg(input.preRegistration),
    "</body></html>",
  ].join("\n");
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `cd /Users/mhranj/dev/humanbench && npx vitest run src/logs/render.test.ts 2>&1 | tail -15`
Expected: PASS (all suites green, including the real-`panel/` verbatim contract).

- [ ] **Step 5: Write the CLI wrapper + gitignore logs/**

Create `/Users/mhranj/dev/humanbench/scripts/render-logs.mjs`:

```js
// Run with: npx tsx scripts/render-logs.mjs
// Reads the panel/ archive + grading/*.json + docs/pre-registration.md and writes logs/index.html.
// Run `npm run bench` first so the grading JSON exists. logs/ is a gitignored build output.
import { readFileSync, readdirSync, statSync, mkdirSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { renderLogs } from "../src/logs/render.ts";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const panelRoot = join(ROOT, "panel");

function readExchanges() {
  return readdirSync(panelRoot)
    .filter((d) => statSync(join(panelRoot, d)).isDirectory())
    .map((slug) => ({
      slug,
      files: readdirSync(join(panelRoot, slug))
        .filter((f) => statSync(join(panelRoot, slug, f)).isFile())
        .map((name) => ({ name, content: readFileSync(join(panelRoot, slug, name), "utf8") })),
    }));
}

function readJson(path) {
  try {
    return JSON.parse(readFileSync(path, "utf8"));
  } catch {
    throw new Error(`missing ${path} — run 'npm run bench' first to generate grading output`);
  }
}

const gradingDir = join(ROOT, "grading");
const html = renderLogs({
  exchanges: readExchanges(),
  gradingIndex: readJson(join(gradingDir, "index.json")),
  trapsReport: readJson(join(gradingDir, "traps-report.json")),
  judgeQuality: readJson(join(gradingDir, "judge-quality.json")),
  preRegistration: readFileSync(join(ROOT, "docs", "pre-registration.md"), "utf8"),
});

mkdirSync(join(ROOT, "logs"), { recursive: true });
const out = join(ROOT, "logs", "index.html");
writeFileSync(out, html);
console.log(`wrote ${out}`);
```

Add `logs/` to `/Users/mhranj/dev/humanbench/.gitignore` (append a line after the existing entries):

```
logs/
```

- [ ] **Step 6: Verify the wrapper renders (after a dry-run bench)**

Run: `cd /Users/mhranj/dev/humanbench && cp subjects.example.yaml subjects.yaml && npx tsx scripts/run-bench.mjs --seed 42 --dry-run 2>&1 | tail -2 && npx tsx scripts/render-logs.mjs 2>&1 | tail -2 && test -f logs/index.html && echo "logs/index.html OK" && rm subjects.yaml && rm -rf grading traps-internal logs`
Expected: prints "wrote .../logs/index.html" and "logs/index.html OK"; cleans up the build artifacts.

- [ ] **Step 7: Run the full suite + typecheck**

Run: `cd /Users/mhranj/dev/humanbench && npm test 2>&1 | tail -8 && npm run typecheck 2>&1 | tail -5`
Expected: all `src/**` tests green; `tsc --noEmit` clean.

- [ ] **Step 8: Commit**

```bash
cd /Users/mhranj/dev/humanbench
git add src/logs/render.ts src/logs/render.test.ts scripts/render-logs.mjs .gitignore
git commit -m "$(cat <<'EOF'
feat(logs): O3a published logs surface — verbatim panel archive + judge-quality tables

renderLogs is pure and HTML-escapes all content; the contract test drives it over the real
panel/ archive so a missing or truncated exchange fails the build. logs/ is a gitignored build output.

Co-Authored-By: Claude Fable 5 <noreply@anthropic.com>
EOF
)"
```

---

### Task 7: README + reproduction docs + package scripts (`README.md`, `docs/reproduction.md`, `package.json`)

**Files:**
- Modify (rewrite): `/Users/mhranj/dev/humanbench/README.md`
- Create: `/Users/mhranj/dev/humanbench/docs/reproduction.md`
- Modify: `/Users/mhranj/dev/humanbench/package.json` (add `bench`, `logs` scripts)
- Test: `/Users/mhranj/dev/humanbench/src/run/docs.test.ts`

**Interfaces:**
- Consumes: nothing (docs + a contract test that reads them).
- Produces: the OSS README with epistemics **before** the quickstart, the reproduction guide, and the two package scripts. The contract test asserts the required sections exist and that the epistemics block precedes the quickstart.

- [ ] **Step 1: Write the failing contract test**

Create `/Users/mhranj/dev/humanbench/src/run/docs.test.ts`:

```ts
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

function read(rel: string): string {
  return readFileSync(fileURLToPath(new URL(`../../${rel}`, import.meta.url)), "utf8");
}

describe("README contract", () => {
  const readme = read("README.md");

  it("contains the required sections", () => {
    expect(readme).toContain("## What this measures");
    expect(readme).toContain("## What this does not measure");
    expect(readme).toContain("## Quickstart");
    expect(readme).toContain("## Deferred channels");
  });

  it("puts the epistemics block BEFORE the quickstart", () => {
    const epistemics = readme.indexOf("## What this measures");
    const quickstart = readme.indexOf("## Quickstart");
    expect(epistemics).toBeGreaterThanOrEqual(0);
    expect(quickstart).toBeGreaterThan(epistemics);
  });

  it("documents the dry-run-first quickstart and the seed flag", () => {
    expect(readme).toContain("--dry-run");
    expect(readme).toContain("--seed 42");
    expect(readme).toContain("cp .env.example .env");
  });

  it("states track separation and links the pre-registration and panel logs", () => {
    expect(readme.toLowerCase()).toContain("no pooled composite");
    expect(readme).toContain("docs/pre-registration.md");
    expect(readme).toContain("npm run logs");
  });
});

describe("reproduction guide contract", () => {
  const repro = read("docs/reproduction.md");

  it("includes the dry-run verification step", () => {
    expect(repro).toContain("--dry-run");
    expect(repro).toContain("npm test");
  });
});

describe("package.json scripts", () => {
  const pkg = JSON.parse(read("package.json"));

  it("exposes bench, logs, test, and typecheck", () => {
    expect(pkg.scripts.bench).toContain("run-bench.mjs");
    expect(pkg.scripts.logs).toContain("render-logs.mjs");
    expect(pkg.scripts.test).toBe("vitest run");
    expect(pkg.scripts.typecheck).toBe("tsc --noEmit");
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `cd /Users/mhranj/dev/humanbench && npx vitest run src/run/docs.test.ts 2>&1 | tail -15`
Expected: FAIL — the current README lacks these sections; `docs/reproduction.md` does not exist; `package.json` lacks `bench`/`logs`.

- [ ] **Step 3: Rewrite the README**

Overwrite `/Users/mhranj/dev/humanbench/README.md` with exactly:

````markdown
# HumanBench v2

A three-judge evaluation of publicly observable technical practice, built to produce critical
judgment from compliant models and to **measure** the residual compliance rather than assume it away.
Judges: Claude (Anthropic), GPT (OpenAI), Gemini (Google), each pinned per call with `modelVersion`
recorded.

## What this measures

HumanBench scores the **public evidence** for a set of people across eight elements (E1–E8), from
telemetry-first dossiers. The default OSS path is telemetry (Track C) plus blinded-dossier judging
(Track B) plus planted calibration traps. Every score is dual-scored blind, reconciled on material
disagreement, and attacked by an adversarial examiner before it is final. Judge quality is not
assumed: planted traps yield a per-judge catch rate (Wilson 95% intervals), and a paired
lenient/skeptical framing audit yields a per-judge framing delta. Both are published alongside the
scores they gate.

The v1→v2 story in three sentences: v1's own self-audit found judges complied with prompt framing
100% of the time, so every v1 verdict was confounded. v2 makes criticality structural (blind dual
scoring, reconciliation, adversarial examination) and makes compliance a measured, published metric
(traps + framing delta) instead of a hope. Nothing in the published result depends on a model
obeying the anti-obedience clause.

## What this does not measure

Telemetry measures **observable output and process proxies, not verified substance** — a GitHub star
count is a signal, not a demonstration of skill. Results are **track-separated by default: there is
no pooled composite ranking** unless a subject has Track A (bespoke verified claims) or independently
verified third-party evidence. `"na"` means insufficient evidence and is never rendered as `0`.
Planted trap dossiers are judge-quality telemetry only and **never appear in the published scores**
(enforced by a runtime guard and a test).

## Quickstart

```bash
git clone <this-repo> && cd humanbench
npm install
cp .env.example .env      # then add your ANTHROPIC_API_KEY / OPENAI_API_KEY / GEMINI_API_KEY
cp subjects.example.yaml subjects.yaml   # edit to your subjects

# 1. Verify the pipeline end-to-end with mock judges — no keys, no network:
npx tsx scripts/run-bench.mjs --seed 42 --dry-run

# 2. When ready, run for real (uses your keys; this is user-gated and costs API calls):
npx tsx scripts/run-bench.mjs --seed 42

# 3. Render the published logs surface (verbatim panel archive + judge-quality tables):
npm run logs        # writes logs/index.html
```

`--seed` is required (determinism is seeded, never `Date.now()`). Always run `--dry-run` first: it
exercises the whole pipeline deterministically and proves your setup before you spend API calls.

## Deferred channels

Only **GitHub** harvest ships in v2.0. The `x`, `openalex`, and `blog` channels are declared in
`subjects.yaml` and typed in `src/run/harvest.ts`, but their harvesters throw `NotImplementedError`
and are **deferred to v2.1**. This is an honest deferral, not a silent gap.

## Layout and links

- Rubric: `rubric.md`
- Pre-registration (frozen, G2/G3 thresholds and definitions): `docs/pre-registration.md`
- Trap authoring guide + taxonomy: `docs/trap-authoring.md`
- Implementation plans: `docs/plans/`
- Panel exchange archive (rendered by `npm run logs`): `panel/`
- Reproduction guide: `docs/reproduction.md`

Scores measure public evidence, not ability.
````

- [ ] **Step 4: Write the reproduction guide**

Create `/Users/mhranj/dev/humanbench/docs/reproduction.md`:

````markdown
# Reproduction guide

This reproduces a HumanBench v2 run from a clean checkout. Steps 1–3 need **no API keys**; step 5 is
the user-gated live run.

## 1. Install

```bash
npm install
```

## 2. Verify the engine

```bash
npm test          # vitest run — the full contract + unit suite
npm run typecheck # tsc --noEmit
```

Both must be green before you trust any output.

## 3. Dry-run the whole pipeline (no keys, deterministic)

```bash
cp subjects.example.yaml subjects.yaml
npx tsx scripts/run-bench.mjs --seed 42 --dry-run
```

This writes `grading/index.json`, `grading/traps-report.json`, `grading/judge-quality.json`, and
`grading/dossier-key.json`. Verify the honesty invariant by hand: no key in
`grading/index.json`'s `subjects` map starts with `trap-` (trap records are excluded from the
published index by a runtime guard). The dry-run uses mock judges that return `"na"`, so scores are
uniform — its purpose is to prove the plumbing, not to grade.

## 4. Render the logs surface

```bash
npm run logs   # writes logs/index.html from panel/ + grading/*.json + docs/pre-registration.md
```

`logs/` is a gitignored build output; regenerate it any time.

## 5. Live run (user-gated — costs API calls)

```bash
cp .env.example .env   # add ANTHROPIC_API_KEY / OPENAI_API_KEY / GEMINI_API_KEY (+ optional GITHUB_TOKEN)
npx tsx scripts/run-bench.mjs --seed 42
npm run logs
```

The same `--seed` reproduces the same blinding and sampling; model outputs themselves are not
deterministic across providers, so the raw archives (with `modelVersion` on every call) are the
record of what happened.
````

- [ ] **Step 5: Add the package scripts**

In `/Users/mhranj/dev/humanbench/package.json`, add `bench` and `logs` to `scripts` (keep `test` and `typecheck` as they are):

```json
  "scripts": {
    "bench": "tsx scripts/run-bench.mjs",
    "logs": "tsx scripts/render-logs.mjs",
    "test": "vitest run",
    "typecheck": "tsc --noEmit"
  },
```

- [ ] **Step 6: Run the tests + typecheck**

Run: `cd /Users/mhranj/dev/humanbench && npx vitest run src/run/docs.test.ts 2>&1 | tail -15 && npm run typecheck 2>&1 | tail -5`
Expected: PASS (README, reproduction, and package-scripts contracts green); `tsc --noEmit` clean.

- [ ] **Step 7: Full suite + commit**

Run: `cd /Users/mhranj/dev/humanbench && npm test 2>&1 | tail -8`
Expected: every `src/**` test green.

```bash
cd /Users/mhranj/dev/humanbench
git add README.md docs/reproduction.md package.json src/run/docs.test.ts
git commit -m "$(cat <<'EOF'
docs(oss): README epistemics-first + reproduction guide + bench/logs scripts (O4)

Co-Authored-By: Claude Fable 5 <noreply@anthropic.com>
EOF
)"
```

---

## Self-Review

**1. Spec coverage (this plan's scope = Layer 3: O1 wiring, O2, O3, O3a, O4):**

| Spec / locked item | Task |
| --- | --- |
| O1: direct API clients wired from env; `modelVersion` per call; `.env.example` names | 1 (`requireJudges`, mock `modelVersion`) |
| O1: dotenv wired (was installed-but-unwired) | 1 (`loadEnv` calls `dotenv.config()`) |
| O2: `subjects.yaml` (names + channel ids), schema + validation, reserved `trap-` prefix | 2 |
| O2: harvest → telemetry → dossiers; telemetry-first; blinded dossiers | 3 (builder), 4 (github harvest) |
| O2: default path = telemetry (C) + blinded-dossier (B) + traps; deferred channels honest | 4 (github only; x/openalex/blog stubs), 5 (traps blinded in), 7 (README deferred section) |
| O2: track-separated, no pooled composite; telemetry = proxies not substance | 7 (README epistemics), enforced by `docs.test.ts` |
| O3: panel runner ships as library (already committed); orchestration uses grading engine | 5 (`runBench`) |
| O3a: published logs mandatory; verbatim-complete incl. rejected attempts; contract test fails build on missing exchange | 6 (`renderLogs` + real-`panel/` contract test) |
| O3a: grading summary + judge-quality (traps + Wilson + flags, framing deltas, pair-overturn) + pre-registration rendered | 6 |
| O4: README epistemics up front, reproduction guide, prompt/rubric links | 7 |
| Honesty: traps never in published scores (runtime guard + test) | 5 (publish guard + integration test) |
| No `Date.now()` (seed flag required) | 1 (no clock), 4 (`now` injected), 5 (`--seed` required; `new Date()` only in CLI wrapper live path) |
| No live API calls in tests (dry-run mocks; mocked fetch) | 4, 5, 6 |
| New deps: js-yaml only | 2 (js-yaml + ambient d.ts; no `@types`) |
| package.json scripts: bench, logs, test, typecheck | 7 |

Every Layer-3 item in scope maps to a task.

**2. Placeholder scan:** No "TBD/TODO/implement later", "add error handling", "handle edge cases", "write tests for the above", or "similar to Task N". Every code step shows complete runnable code; every test step shows full assertions; README and reproduction are written out in full. The one prose note (Task 2, Step 4) flags the intentional nested backticks in error-message string literals and gives a single-quote fallback — not a placeholder. Pass.

**3. Type consistency:**
- `BenchConfig` / `EnvSource` (Task 1) are consumed by `runBench`'s CLI wrapper and `requireJudges`; field names (`anthropicKey`, `models.{anthropic,openai,gemini}`, `githubToken`) match across Tasks 1 and 5.
- `Subject` / `SubjectChannels` (Task 2) are consumed unchanged by `dryRunChannelSummaries` and the CLI wrapper (Task 5) and by `bench.test.ts`.
- `ChannelSummary` / `SubjectDossierInput` / `BlindedDossier` / `DossierBuildResult` (Task 3) are consumed by `harvest.ts` (`githubChannelSummary` returns `ChannelSummary`) and by `runBench` (`buildDossiers` inputs/outputs) — same names/shapes.
- `GithubHarvest` (Task 4) is produced by `harvestGithub` and consumed by `githubChannelSummary`; the CLI wrapper chains them — consistent.
- `runBench` (Task 5) calls the committed engine with the exact signatures read from source: `gradeCell({cell, dossierLines, judges, cellIndex, seed, sampleRate, rubricElementText})`, `writeCellRecord(record, dir)`, `writeGradingIndex(records, dir)`, `evaluateTraps(inputs, judgeIds, threshold)` with `PREREGISTERED_CATCH_THRESHOLD`, `framingAudit({cells, judges, seed, sampleFraction})`, `pairOverturnAudit(records)`, `judgeQualitySummary(trapReport, framingReport, pairReport)`. Mock judge `call` returns `{json, modelVersion, raw}` matching `JudgeResponse`.
- `renderLogs` (Task 6) consumes `GradingIndex` (from `../grading/archive`), `TrapReport` (from `../traps/types`), and `JudgeQualitySummary` (from `../metrics/judgequality`) — the exact types `runBench` writes to `grading/*.json`; the render test builds fixtures matching those shapes (`framing.perJudge[].{judgeId,delta,naFlips,n}`, `pairs.pairs[].{scorer,adjudicator,opportunities,overturns,overturnRate}`, `perJudge[id].trap*`/`framing*`).
- Mock judge ids `"claude"/"gpt"/"gemini"` match the committed client ids, so `assignRoles`, `evaluateTraps` judgeIds, and `judgeQualitySummary` keys line up.

Pass.

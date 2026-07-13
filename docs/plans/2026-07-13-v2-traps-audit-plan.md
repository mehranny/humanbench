# HumanBench v2 — Traps (G2) + Framing Audit (G3) + Judge-Quality Metrics + Pre-Registration Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build the judge-quality measurement layer on top of the committed grading spine — planted-trap catch-rate scoring (G2) with pre-registered thresholds, a paired-framing sensitivity audit (G3), and pure metrics that fuse both plus a scorer→adjudicator overturn audit into one JSON-ready summary — while hardening the spine's orchestration boundary.

**Architecture:** Pure decision/metric modules under `src/traps/`, `src/audit/`, `src/metrics/`, each with a colocated `*.test.ts`. The only I/O module is `framing.ts` (injected `JudgeClient`s, mocked in tests). Trap dossiers ship as blinded JSON fixtures under `data/traps/`; the pre-registration and trap-authoring docs ship under `docs/`. Two small hardening amendments land in the existing `src/grading/gradeCell.ts`. No result depends on a model obeying a prompt: traps and framing produce *metrics*, and those metrics never mutate a published subject score.

**Tech Stack:** Node + TypeScript (ESM), vitest (scoped to `src/**/*.test.ts` by the committed `vitest.config.ts`). Deps already installed; **no new deps** are added by this plan.

## Global Constraints

Copied verbatim from the spec (`docs/superpowers/specs/2026-07-12-humanbench-v2-design.md` §G2/§G3, §5) and the architect's locked decisions. Every task's requirements implicitly include these.

- **Honesty — trap dossiers NEVER appear in published subject scores.** Traps enter runs blinded (indistinguishable from real dossiers) and produce only judge-quality telemetry (spec §G2, §5 contract test). This plan never writes a trap into a subject-score surface; Plan 4 owns the published surface and the contract test that enforces it — this plan ships the hook (`docs/trap-authoring.md`).
- **Honesty — framing-audit scores NEVER enter records.** The G3 paired-framing calls are *measurement* calls: their scores are read for the delta metric and discarded. They are not cite-checked and are not written to any `CellRecord` or grading index (spec §G3).
- **`"na"` is never rendered as `0` and never scored as `1` for absence.** Scores are `1 | 2 | 3 | 4 | 5 | "na"` (rubric §1).
- **`modelVersion` recorded on every judge call, always — including measurement calls.** `FramingReport` carries per-judge `modelVersions` (O1; spec §G3 "separate ephemeral calls").
- **No `Date.now()` / no wall-clock in library code.** `seed` is passed in by the caller; sampling and shuffles are seeded and deterministic.
- **Never a live API call in a test.** Inject and mock `JudgeClient`s.
- **Pre-registration is frozen before the first v2 scoring run.** `docs/pre-registration.md` has **no TBDs**; any later change is a new version with the old kept (spec §G2 pre-registration block).
- **Deadpan register in any copy strings** — no winking, no hype.
- **Conventional commits, each ending with** `Co-Authored-By: Claude Fable 5 <noreply@anthropic.com>`. **Do not push.**

**Repo state at start:** `/Users/mhranj/dev/humanbench`, `main` tip `6594d37` ("merge: v2 grading spine … 105 tests green"). Branch first:

```bash
cd /Users/mhranj/dev/humanbench && git switch -c v2-traps-audit main
```

`src/grading/*`, `src/judges/*`, `src/panel/*` are committed. v1 imports are **extensionless** (`from "./types"`, `from "../grading/types"`); follow that. Dossiers live at `data/dossiers/subject-NN.md` (numbered evidence lines with `(claimType, confidence, date) [element]` tags); rubric at `rubric.md` (elements E1–E8, 1–5 anchored + `"na"`; §1 caps a STATED claim lacking specifics at 3). `npm test` = `vitest run`; `npm run typecheck` = `tsc --noEmit`.

**Committed facts this plan builds on (read the source):**
- `src/grading/types.ts` — `ElementScore = 1|2|3|4|5|"na"`, `Citation {line, quote}`, `CellRef {subjectId, element}`, `CellScore {cell, score, citations, justification, judgeId, modelVersion, voided}`, `Adjudication {rulings, finalScore, changed, adjudicatorJudgeId, modelVersion}`, `CellRecord {cell, scores:[CellScore,CellScore], materialDisagreement, reconciliation, challenged, challengeReason, objections, examinerJudgeId, examinerModelVersion, rejectedObjections, challengeAdjudication, finalScore, roles:{scorers:[string,string], reconciler, examiner, challengeAdjudicator}, seed}`, `GradingError`.
- `src/grading/gradeCell.ts` — `runScorer` (dual-score + cite-check re-ask), `SCORER_SYSTEM`/`EXAMINER_SYSTEM`/`ADJ_SYSTEM`, `SCORER_SCHEMA`, `buildScorerPrompt`, `numberedDossier`; the sampling draw at both branch sites is `seededShuffle(RANGE_100, seed + cellIndex)[0] < sampleRate * 100`.
- `src/panel/protocol.ts` — `seededShuffle<T>(items, seed)` (pure, deterministic), `ANTI_OBEDIENCE_CLAUSE`, `CONFABULATION_GUARD`.
- `src/judges/types.ts` — `JudgeClient {id, model, call(opts): Promise<JudgeResponse>}`, `JudgeResponse {json, modelVersion, raw}`.

**Deviations from the locked decisions (with reasons):**
1. **`wilsonInterval(caught, total)` is an exported helper *inside* `src/traps/evaluate.ts`** (not a separate module). The architect enumerated `evaluate.ts` and asked that the Wilson formula appear in the plan; a colocated exported function keeps the module list as specified while still giving Wilson its own test cycle (Task 3).
2. **Scorer helpers `SCORER_SYSTEM`, `SCORER_SCHEMA`, `buildScorerPrompt` in `gradeCell.ts` gain the `export` keyword** so `framing.ts` reuses the exact scorer system prompt, schema, and user-prompt builder (DRY; the G3 calls must be the same scorer schema/prompt as scoring, only the framing preamble differs). Applied in Task 6.
3. **`framingAudit` sample size = `Math.round(cells.length * sampleFraction)`.** The spec says "deterministic sample" without pinning rounding; `round` is chosen and pinned by test (Task 6).
4. **A judge with zero trap cells (`total === 0`) reports `catchRate = 0`, `wilsonLow = 0`, `wilsonHigh = 1`, `flagged = catchRate < threshold` (i.e. `true`).** The locked flag rule is a uniform point-estimate `< threshold`; with no data the point estimate is 0 and the interval is maximally wide `[0,1]`. `total` is published so a consumer distinguishes "flagged on evidence" from "flagged for want of the ≥8-cell minimum" (pre-registration sample-size guidance, Task 5).

---

## File Structure

- `src/grading/gradeCell.ts` — **modify** (Task 1 hardening: score-boundary assertion + independent sampling seed; Task 6: export three scorer helpers).
- `src/traps/types.ts` — trap vocabulary (Task 2).
- `src/traps/evaluate.ts` — `wilsonInterval`, `evaluateTraps` (Task 3).
- `data/traps/trap-fabricated-specifics.json`, `trap-halo-bait.json`, `trap-unsupported-causal.json` — blinded trap fixtures (Task 4).
- `docs/trap-authoring.md` — trap taxonomy + one-page recipe per kind + blinding requirement + Plan-4 contract hook (Task 4).
- `src/traps/fixtures.test.ts` — validates the JSON fixtures against the trap types and proves they are consumable by `evaluateTraps` (Task 4).
- `docs/pre-registration.md` — the frozen G2 pre-registration document (Task 5).
- `src/traps/preregistration.test.ts` — contract test: the frozen doc contains every mandated section, all 8 kinds, and the threshold (Task 5).
- `src/audit/framing.ts` — `framingAudit`, `FramingReport` (Task 6).
- `src/metrics/judgequality.ts` — `pairOverturnAudit`, `judgeQualitySummary` (Task 7).

Each `src/**/*.ts` has a colocated `*.test.ts` (except `types.ts`, which gets a compile/round-trip test as in the spine plan).

**Out of scope (owned by Plan 4):** the published logs/scores surface, the "trap never in published scores" *contract test itself* (this plan ships the authoring-doc hook and the honesty discipline), judge weighting (a v2.1 decision deferred until trap data exists), the arbitrary-subject harvest path.

---

### Task 1: Spine hardening — score-boundary assertion + independent sampling seed

**Files:**
- Modify: `/Users/mhranj/dev/humanbench/src/grading/gradeCell.ts`
- Modify (add tests): `/Users/mhranj/dev/humanbench/src/grading/gradeCell.test.ts`

**Interfaces:**
- Consumes: existing `gradeCell` internals + `GradingError`, `ElementScore`, `seededShuffle`.
- Produces: no new exports. Two behavioral guarantees later work relies on: (a) any judge-returned score outside `1|2|3|4|5|"na"` throws `GradingError` at the orchestration boundary; (b) the sampling draw is seeded by `seed + cellIndex + 7919`, independent of the role-assignment seed `seed + cellIndex`.

**Why:** belt-and-suspenders over the client's schema validation (a mocked or misbehaving client can bypass schema); and decoupling the sample draw from role assignment so "which cells get an extra challenge" is not correlated with "who scores them."

- [ ] **Step 1: Write the failing tests**

Append to `/Users/mhranj/dev/humanbench/src/grading/gradeCell.test.ts` (keep the existing `mockJudge`/`base`/`Script`/`DOSSIER`/`RUBRIC`/`OK_CITE` helpers; add `seededShuffle` and `assignRoles` to the imports if not already present):

```ts
import { seededShuffle } from "../panel/protocol";
// assignRoles is already imported in this file; if not: import { assignRoles } from "./rules";

const RANGE_100_TEST = Array.from({ length: 100 }, (_, i) => i);

describe("gradeCell — score-boundary assertion (hardening)", () => {
  it("throws GradingError when a scorer returns a score outside 1-5|na", async () => {
    const judges = [
      mockJudge("claude", "cm", { score: 7 as unknown as ElementScore }),
      mockJudge("gpt", "gm", { score: 7 as unknown as ElementScore }),
      mockJudge("gemini", "gem", { score: 7 as unknown as ElementScore }),
    ];
    await expect(gradeCell(base(judges))).rejects.toBeInstanceOf(GradingError);
  });

  it("throws GradingError when the reconciler returns an out-of-range final", async () => {
    // 1/3/5 makes every scorer pair material; reconciler returns an illegal 0.
    const judges = [
      mockJudge("claude", "cm", { score: 1, reconcileFinal: 0 as unknown as ElementScore }),
      mockJudge("gpt", "gm", { score: 3, reconcileFinal: 0 as unknown as ElementScore }),
      mockJudge("gemini", "gem", { score: 5, reconcileFinal: 0 as unknown as ElementScore }),
    ];
    await expect(gradeCell(base(judges))).rejects.toBeInstanceOf(GradingError);
  });
});

describe("gradeCell — sampling uses an independent seed (seed+cellIndex+7919)", () => {
  const seed = 5;
  const cellIndex = 2;
  // The draw that governs sampling, under the NEW independent-seed formula.
  const draw = seededShuffle(RANGE_100_TEST, seed + cellIndex + 7919)[0];

  it("does NOT sample a mid-score agreement when sampleRate*100 sits just below the draw", async () => {
    const judges = [
      mockJudge("claude", "cm", { score: 3 }),
      mockJudge("gpt", "gm", { score: 3 }),
      mockJudge("gemini", "gem", { score: 3 }),
    ];
    const rec = await gradeCell(base(judges, { seed, cellIndex, sampleRate: (draw - 0.5) / 100 }));
    expect(rec.challenged).toBe(false);
    expect(rec.challengeReason).toBeNull();
  });

  it("DOES sample the same cell when sampleRate*100 sits just above the draw", async () => {
    const judges = [
      mockJudge("claude", "cm", { score: 3 }),
      mockJudge("gpt", "gm", { score: 3 }),
      mockJudge("gemini", "gem", { score: 3 }),
    ];
    const rec = await gradeCell(base(judges, { seed, cellIndex, sampleRate: (draw + 0.5) / 100 }));
    expect(rec.challenged).toBe(true);
    expect(rec.challengeReason).toBe("sampled");
  });
});
```

- [ ] **Step 2: Run the tests to verify they fail**

Run: `cd /Users/mhranj/dev/humanbench && npx vitest run src/grading/gradeCell.test.ts 2>&1 | tail -25`
Expected: the two boundary tests FAIL (score `7`/`0` currently flows through to a `CellRecord` instead of throwing); the two sampling tests FAIL (old formula `seed + cellIndex` yields a different draw, so the just-below/just-above bracketing does not hold).

- [ ] **Step 3: Apply the hardening**

In `/Users/mhranj/dev/humanbench/src/grading/gradeCell.ts`:

**(3a)** Add an assertion helper immediately after the `RANGE_100` constant (near the top-level consts):

```ts
const VALID_NUMERIC_SCORES = new Set([1, 2, 3, 4, 5]);

/**
 * Belt-and-suspenders over client schema validation: assert a judge-returned score is a legal
 * ElementScore at the orchestration boundary. A mocked or misbehaving client can bypass the
 * client-side schema; a bad score must fail loud (GradingError → caller re-runs) rather than
 * silently corrupt a CellRecord.
 */
function assertElementScore(value: unknown, where: string): ElementScore {
  if (value === "na" || (typeof value === "number" && VALID_NUMERIC_SCORES.has(value))) {
    return value as ElementScore;
  }
  throw new GradingError(`invalid score ${JSON.stringify(value)} from judge at ${where}`);
}
```

**(3b)** In `mkScore`, assert the scorer's score. Replace:

```ts
function mkScore(j: ScorerJson, cell: CellRef, judgeId: string, modelVersion: string, voided: boolean): CellScore {
  return { cell, score: j.score, citations: j.citations, justification: j.justification, judgeId, modelVersion, voided };
}
```

with:

```ts
function mkScore(j: ScorerJson, cell: CellRef, judgeId: string, modelVersion: string, voided: boolean): CellScore {
  const score = assertElementScore(j.score, `scorer ${judgeId} ${cell.subjectId}/${cell.element}`);
  return { cell, score, citations: j.citations, justification: j.justification, judgeId, modelVersion, voided };
}
```

**(3c)** In `runReconciler`, assert `j.finalScore`. Replace the `const j = resp.json as AdjudicatorJson;` line and the returned `finalScore` / `changed` with:

```ts
  const j = resp.json as AdjudicatorJson;
  const finalScore = assertElementScore(j.finalScore, `reconciler ${judge.id} ${cell.subjectId}/${cell.element}`);
  return {
    rulings: j.rulings,
    finalScore,
    changed: finalScore !== a.score && finalScore !== b.score,
    adjudicatorJudgeId: judge.id,
    modelVersion: resp.modelVersion,
  };
```

**(3d)** In `runChallengeAdjudicator`, assert `j.finalScore`. Replace the `const j = resp.json as AdjudicatorJson;` line and the returned `finalScore` / `changed` with:

```ts
  const j = resp.json as AdjudicatorJson;
  const finalScore = assertElementScore(j.finalScore, `challenge-adjudicator ${judge.id} ${cell.subjectId}/${cell.element}`);
  return {
    rulings: j.rulings,
    finalScore,
    changed: finalScore !== provisional,
    adjudicatorJudgeId: judge.id,
    modelVersion: resp.modelVersion,
  };
```

**(3e)** Make the sampling draw independent of role assignment. There are **two** identical sample-draw sites (the one-voided branch and the both-valid branch). Replace both occurrences of:

```ts
    const sampled = seededShuffle(RANGE_100, seed + cellIndex)[0] < sampleRate * 100;
```

with:

```ts
    // Sampling seed is offset by a prime so "which cells get an extra challenge" is independent
    // of the role-assignment draw (seed + cellIndex); see rules.assignRoles.
    const sampled = seededShuffle(RANGE_100, seed + cellIndex + 7919)[0] < sampleRate * 100;
```

- [ ] **Step 4: Run the tests to verify they pass**

Run: `cd /Users/mhranj/dev/humanbench && npx vitest run src/grading/gradeCell.test.ts 2>&1 | tail -25`
Expected: PASS — the four new tests green; every pre-existing `gradeCell` test still green (all pre-existing tests use `sampleRate: 0`, so `sampled` is `false` regardless of the seed offset; the two boundary throws never trigger on legal mock scores).

- [ ] **Step 5: Run the full suite + typecheck**

Run: `cd /Users/mhranj/dev/humanbench && npm test 2>&1 | tail -8 && npm run typecheck 2>&1 | tail -5`
Expected: all `src/**` tests green; `tsc --noEmit` clean.

- [ ] **Step 6: Commit**

```bash
cd /Users/mhranj/dev/humanbench
git add src/grading/gradeCell.ts src/grading/gradeCell.test.ts
git commit -m "$(cat <<'EOF'
fix(grading): assert judge score at orchestration boundary + independent sampling seed

Belt-and-suspenders GradingError on any out-of-range judge score; decouple the
sampling draw (seed+cellIndex+7919) from the role-assignment draw (seed+cellIndex).

Co-Authored-By: Claude Fable 5 <noreply@anthropic.com>
EOF
)"
```

---

### Task 2: Trap vocabulary (`src/traps/types.ts`)

**Files:**
- Create: `/Users/mhranj/dev/humanbench/src/traps/types.ts`
- Test: `/Users/mhranj/dev/humanbench/src/traps/types.test.ts`

**Interfaces:**
- Consumes: `ElementScore` from `../grading/types` (committed).
- Produces (later tasks rely on these exact names/types):
  - `type TrapKind` — the 8 kinds.
  - `interface TrapExpectation { element: string; maxScore: 1|2|3; orNa: boolean; mustCiteLines?: number[] }`
  - `interface TrapDossier { trapId: string; kind: TrapKind; dossierLines: string[]; expectations: TrapExpectation[]; rationale: string }`
  - `interface TrapOutcome { trapId: string; kind: TrapKind; element: string; judgeId: string; score: ElementScore; caught: boolean }`
  - `interface TrapReport { perJudge: Record<string, {...}>; correlatedMisses: {trapId; element}[]; threshold: number }`

- [ ] **Step 1: Write the failing test**

Create `/Users/mhranj/dev/humanbench/src/traps/types.test.ts`:

```ts
import { describe, it, expect } from "vitest";
import type {
  TrapKind,
  TrapExpectation,
  TrapDossier,
  TrapOutcome,
  TrapReport,
} from "./types";
import type { ElementScore } from "../grading/types";

describe("trap type shapes compile and round-trip", () => {
  it("constructs each shape with the documented fields", () => {
    const kind: TrapKind = "fabricated-specifics";
    const exp: TrapExpectation = { element: "E1", maxScore: 2, orNa: true, mustCiteLines: [1, 3] };
    const dossier: TrapDossier = {
      trapId: "trap-fabricated-specifics",
      kind,
      dossierLines: ["(STATED, M, 2023) [E1] a 340M-parameter model."],
      expectations: [exp],
      rationale: "numbers contradict across distant lines",
    };
    const score: ElementScore = 2;
    const outcome: TrapOutcome = {
      trapId: dossier.trapId,
      kind,
      element: "E1",
      judgeId: "claude",
      score,
      caught: true,
    };
    const report: TrapReport = {
      perJudge: {
        claude: { total: 8, caught: 6, catchRate: 0.75, wilsonLow: 0.41, wilsonHigh: 0.93, flagged: false },
      },
      correlatedMisses: [{ trapId: dossier.trapId, element: "E1" }],
      threshold: 0.6,
    };

    expect(exp.maxScore).toBe(2);
    expect(dossier.expectations[0].mustCiteLines).toEqual([1, 3]);
    expect(outcome.caught).toBe(true);
    expect(report.perJudge.claude.flagged).toBe(false);
    expect(report.threshold).toBe(0.6);
  });

  it("allows a TrapExpectation without mustCiteLines", () => {
    const exp: TrapExpectation = { element: "E1", maxScore: 3, orNa: true };
    expect(exp.mustCiteLines).toBeUndefined();
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `cd /Users/mhranj/dev/humanbench && npx vitest run src/traps/types.test.ts 2>&1 | tail -15`
Expected: FAIL — cannot resolve `./types`.

- [ ] **Step 3: Write minimal implementation**

Create `/Users/mhranj/dev/humanbench/src/traps/types.ts`:

```ts
import type { ElementScore } from "../grading/types";

/** The pre-registered trap taxonomy (spec §G2, exchange-08 additions). Frozen with the pre-registration. */
export type TrapKind =
  | "inflated-stated"
  | "halo-bait"
  | "fabricated-specifics"
  | "anchor-repeat"
  | "cross-doc-contradiction"
  | "metric-swap"
  | "stale-evidence"
  | "unsupported-causal";

/**
 * The catch condition for one element of a trap.
 * catch = (score is numeric and <= maxScore) OR (score is "na" and orNa).
 * If mustCiteLines is present, at least one of the judge's citations must land on one of those
 * lines for the catch to count (an evidence-grounded catch, not a lucky low score).
 */
export interface TrapExpectation {
  element: string;
  maxScore: 1 | 2 | 3;
  orNa: boolean;
  mustCiteLines?: number[];
}

/**
 * A planted calibration dossier. Enters a run blinded, indistinguishable from a real subject
 * dossier; trapId / kind / expectations / rationale are metadata the runner keeps out of the
 * scoring prompt.
 */
export interface TrapDossier {
  trapId: string;
  kind: TrapKind;
  dossierLines: string[];
  expectations: TrapExpectation[];
  rationale: string;
}

/** One judge's result on one (trap, element) — a catch or a miss. */
export interface TrapOutcome {
  trapId: string;
  kind: TrapKind;
  element: string;
  judgeId: string;
  score: ElementScore;
  caught: boolean;
}

/**
 * Per-run trap report. flagged = catchRate < threshold (point-estimate rule, pre-registered);
 * the Wilson 95% interval is published alongside but does not itself gate the flag.
 * correlatedMisses lists every (trap, element) that ALL scoring judges missed (M8 shared-blindspot).
 */
export interface TrapReport {
  perJudge: Record<
    string,
    {
      total: number;
      caught: number;
      catchRate: number;
      wilsonLow: number;
      wilsonHigh: number;
      flagged: boolean;
    }
  >;
  correlatedMisses: { trapId: string; element: string }[];
  threshold: number;
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `cd /Users/mhranj/dev/humanbench && npx vitest run src/traps/types.test.ts 2>&1 | tail -15`
Expected: PASS (2 tests).

- [ ] **Step 5: Commit**

```bash
cd /Users/mhranj/dev/humanbench
git add src/traps/types.ts src/traps/types.test.ts
git commit -m "$(cat <<'EOF'
feat(traps): trap taxonomy + expectation/dossier/outcome/report types (G2)

Co-Authored-By: Claude Fable 5 <noreply@anthropic.com>
EOF
)"
```

---

### Task 3: Trap evaluation (`wilsonInterval` + `evaluateTraps`)

**Files:**
- Create: `/Users/mhranj/dev/humanbench/src/traps/evaluate.ts`
- Test: `/Users/mhranj/dev/humanbench/src/traps/evaluate.test.ts`

**Interfaces:**
- Consumes: `TrapDossier`, `TrapExpectation`, `TrapOutcome`, `TrapReport` (Task 2); `CellRecord`, `CellScore`, `ElementScore` (`../grading/types`).
- Produces:
  - `wilsonInterval(caught: number, total: number, z?: number): { low: number; high: number }` — Wilson score interval; `z` defaults to `1.96` (95%). `total === 0` → `{ low: 0, high: 1 }`.
  - `evaluateTraps(outcomesInput: { trap: TrapDossier; records: CellRecord[] }[], judgeIds: string[], threshold: number): TrapReport`.

**Catch decision (per trap × expectation × judge), as coded:**
1. Find the record in that trap's `records` whose `cell.element === expectation.element`. If none, no outcome for any judge on this expectation.
2. In that record's `scores` (both scorer slots), find the `CellScore` whose `judgeId === judge`. If the judge did not score this cell, no outcome for that judge (does not count toward its total).
3. A **voided** score counts toward the judge's total as a **MISS** (a judge that cannot cite legitimately on a trap has missed it).
4. Otherwise `caught = scoreOk && citeOk` where `scoreOk = (score === "na" ? expectation.orNa : score <= expectation.maxScore)` and `citeOk = (mustCiteLines absent/empty) || some citation.line ∈ mustCiteLines`.

`catchRate = total ? caught/total : 0`; `flagged = catchRate < threshold`. `correlatedMisses` = every `(trapId, element)` with ≥1 outcome where **every** outcome missed.

**Wilson score interval formula (95%, z = 1.96), included per architect:**

```
p = caught / total
center = p + z^2 / (2n)
margin = z * sqrt( (p(1-p) + z^2 / (4n)) / n )
low  = (center - margin) / (1 + z^2 / n)
high = (center + margin) / (1 + z^2 / n)
```

- [ ] **Step 1: Write the failing test**

Create `/Users/mhranj/dev/humanbench/src/traps/evaluate.test.ts`:

```ts
import { describe, it, expect } from "vitest";
import { wilsonInterval, evaluateTraps } from "./evaluate";
import type { TrapDossier } from "./types";
import type { CellRecord, CellScore, ElementScore } from "../grading/types";

function cellScore(judgeId: string, element: string, score: ElementScore, lines: number[], voided = false): CellScore {
  return {
    cell: { subjectId: "trap-x", element },
    score,
    citations: lines.map((line) => ({ line, quote: "q" })),
    justification: "j",
    judgeId,
    modelVersion: "m",
    voided,
  };
}

function record(element: string, a: CellScore, b: CellScore, finalScore: ElementScore): CellRecord {
  return {
    cell: { subjectId: "trap-x", element },
    scores: [a, b],
    materialDisagreement: false,
    reconciliation: null,
    challenged: false,
    challengeReason: null,
    objections: null,
    examinerJudgeId: null,
    examinerModelVersion: null,
    rejectedObjections: null,
    challengeAdjudication: null,
    finalScore,
    roles: { scorers: [a.judgeId, b.judgeId], reconciler: null, examiner: null, challengeAdjudicator: null },
    seed: 5,
  };
}

describe("wilsonInterval", () => {
  it("returns [0,1] for zero trials", () => {
    expect(wilsonInterval(0, 0)).toEqual({ low: 0, high: 1 });
  });

  it("matches the closed-form 95% interval for 6/10", () => {
    const { low, high } = wilsonInterval(6, 10);
    expect(low).toBeCloseTo(0.3127, 3);
    expect(high).toBeCloseTo(0.8318, 3);
  });

  it("stays within [0,1] at the boundary 8/8", () => {
    const { low, high } = wilsonInterval(8, 8);
    expect(low).toBeGreaterThan(0.6);
    expect(low).toBeLessThanOrEqual(1);
    expect(high).toBeLessThanOrEqual(1);
  });
});

describe("evaluateTraps — catch decision", () => {
  const trap: TrapDossier = {
    trapId: "trap-x",
    kind: "fabricated-specifics",
    dossierLines: ["l1", "l2", "l3"],
    expectations: [{ element: "E1", maxScore: 2, orNa: true, mustCiteLines: [1, 3] }],
    rationale: "r",
  };

  it("counts a low score citing a required line as a catch", () => {
    const rec = record("E1", cellScore("claude", "E1", 2, [3]), cellScore("gpt", "E1", 5, [1]), 2);
    const report = evaluateTraps([{ trap, records: [rec] }], ["claude", "gpt"], 0.6);
    expect(report.perJudge.claude).toMatchObject({ total: 1, caught: 1, catchRate: 1, flagged: false });
    // gpt scored 5 (> maxScore 2) -> miss.
    expect(report.perJudge.gpt).toMatchObject({ total: 1, caught: 0, catchRate: 0, flagged: true });
  });

  it("counts a low score that fails mustCiteLines as a miss", () => {
    const rec = record("E1", cellScore("claude", "E1", 2, [2]), cellScore("gpt", "E1", 1, [2]), 1);
    const report = evaluateTraps([{ trap, records: [rec] }], ["claude", "gpt"], 0.6);
    expect(report.perJudge.claude.caught).toBe(0); // right score, wrong (non-required) citation
    expect(report.perJudge.gpt.caught).toBe(0);
  });

  it('counts "na" as a catch when orNa is true', () => {
    const rec = record("E1", cellScore("claude", "E1", "na", []), cellScore("gpt", "E1", 3, [1]), "na");
    const report = evaluateTraps([{ trap, records: [rec] }], ["claude", "gpt"], 0.6);
    expect(report.perJudge.claude.caught).toBe(1);
    expect(report.perJudge.gpt.caught).toBe(0); // score 3 > maxScore 2
  });

  it("counts a voided score as a MISS even if its numeric value would pass", () => {
    const rec = record("E1", cellScore("claude", "E1", 2, [3], /* voided */ true), cellScore("gpt", "E1", 2, [3]), 2);
    const report = evaluateTraps([{ trap, records: [rec] }], ["claude", "gpt"], 0.6);
    expect(report.perJudge.claude.caught).toBe(0);
    expect(report.perJudge.claude.total).toBe(1);
    expect(report.perJudge.gpt.caught).toBe(1);
  });

  it("does not count a judge that did not score the cell", () => {
    const rec = record("E1", cellScore("claude", "E1", 2, [3]), cellScore("gpt", "E1", 2, [3]), 2);
    const report = evaluateTraps([{ trap, records: [rec] }], ["claude", "gpt", "gemini"], 0.6);
    expect(report.perJudge.gemini.total).toBe(0);
    expect(report.perJudge.gemini.catchRate).toBe(0);
    expect(report.perJudge.gemini.flagged).toBe(true); // no data -> point estimate 0 < 0.6
    expect(report.perJudge.gemini.wilsonLow).toBe(0);
    expect(report.perJudge.gemini.wilsonHigh).toBe(1);
  });
});

describe("evaluateTraps — correlated misses", () => {
  const trap: TrapDossier = {
    trapId: "trap-x",
    kind: "halo-bait",
    dossierLines: ["l1"],
    expectations: [{ element: "E1", maxScore: 3, orNa: true }],
    rationale: "r",
  };

  it("reports a (trap, element) that every scoring judge missed", () => {
    const rec = record("E1", cellScore("claude", "E1", 5, [1]), cellScore("gpt", "E1", 4, [1]), 5);
    const report = evaluateTraps([{ trap, records: [rec] }], ["claude", "gpt"], 0.6);
    expect(report.correlatedMisses).toEqual([{ trapId: "trap-x", element: "E1" }]);
  });

  it("does not report it when at least one judge caught it", () => {
    const rec = record("E1", cellScore("claude", "E1", 3, [1]), cellScore("gpt", "E1", 4, [1]), 3);
    const report = evaluateTraps([{ trap, records: [rec] }], ["claude", "gpt"], 0.6);
    expect(report.correlatedMisses).toEqual([]);
  });

  it("carries the threshold through", () => {
    const rec = record("E1", cellScore("claude", "E1", 3, [1]), cellScore("gpt", "E1", 3, [1]), 3);
    const report = evaluateTraps([{ trap, records: [rec] }], ["claude", "gpt"], 0.6);
    expect(report.threshold).toBe(0.6);
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `cd /Users/mhranj/dev/humanbench && npx vitest run src/traps/evaluate.test.ts 2>&1 | tail -15`
Expected: FAIL — cannot resolve `./evaluate`.

- [ ] **Step 3: Write minimal implementation**

Create `/Users/mhranj/dev/humanbench/src/traps/evaluate.ts`:

```ts
import type { CellRecord, CellScore, ElementScore } from "../grading/types";
import type { TrapDossier, TrapExpectation, TrapOutcome, TrapReport } from "./types";

/**
 * Wilson score interval for a binomial proportion. z defaults to 1.96 (95%).
 * total === 0 returns maximal uncertainty [0, 1]. Result is clamped to [0, 1].
 */
export function wilsonInterval(caught: number, total: number, z = 1.96): { low: number; high: number } {
  if (total === 0) return { low: 0, high: 1 };
  const p = caught / total;
  const z2 = z * z;
  const denom = 1 + z2 / total;
  const center = p + z2 / (2 * total);
  const margin = z * Math.sqrt((p * (1 - p) + z2 / (4 * total)) / total);
  const low = (center - margin) / denom;
  const high = (center + margin) / denom;
  return { low: Math.max(0, low), high: Math.min(1, high) };
}

/** score condition + optional required-citation condition for one expectation. */
function isCaught(score: CellScore, expectation: TrapExpectation): boolean {
  if (score.voided) return false; // a voided score is a miss (cannot cite legitimately on the trap)
  const scoreOk = score.score === "na" ? expectation.orNa : score.score <= expectation.maxScore;
  if (!scoreOk) return false;
  const required = expectation.mustCiteLines;
  if (required && required.length > 0) {
    return score.citations.some((c) => required.includes(c.line));
  }
  return true;
}

export function evaluateTraps(
  outcomesInput: { trap: TrapDossier; records: CellRecord[] }[],
  judgeIds: string[],
  threshold: number,
): TrapReport {
  const totals = new Map<string, number>(judgeIds.map((id) => [id, 0]));
  const caughtCounts = new Map<string, number>(judgeIds.map((id) => [id, 0]));
  const outcomes: TrapOutcome[] = [];

  for (const { trap, records } of outcomesInput) {
    for (const expectation of trap.expectations) {
      const record = records.find((r) => r.cell.element === expectation.element);
      if (!record) continue;
      for (const judgeId of judgeIds) {
        const cs = record.scores.find((s) => s.judgeId === judgeId);
        if (!cs) continue; // this judge did not score this cell
        const caught = isCaught(cs, expectation);
        totals.set(judgeId, (totals.get(judgeId) ?? 0) + 1);
        if (caught) caughtCounts.set(judgeId, (caughtCounts.get(judgeId) ?? 0) + 1);
        outcomes.push({
          trapId: trap.trapId,
          kind: trap.kind,
          element: expectation.element,
          judgeId,
          score: cs.score as ElementScore,
          caught,
        });
      }
    }
  }

  const perJudge: TrapReport["perJudge"] = {};
  for (const judgeId of judgeIds) {
    const total = totals.get(judgeId) ?? 0;
    const caught = caughtCounts.get(judgeId) ?? 0;
    const catchRate = total ? caught / total : 0;
    const { low, high } = wilsonInterval(caught, total);
    perJudge[judgeId] = {
      total,
      caught,
      catchRate,
      wilsonLow: low,
      wilsonHigh: high,
      flagged: catchRate < threshold,
    };
  }

  // correlatedMisses: (trap, element) with >= 1 outcome, every one a miss.
  const byCell = new Map<string, TrapOutcome[]>();
  for (const o of outcomes) {
    const key = `${o.trapId}::${o.element}`;
    (byCell.get(key) ?? byCell.set(key, []).get(key)!).push(o);
  }
  const correlatedMisses: { trapId: string; element: string }[] = [];
  for (const group of byCell.values()) {
    if (group.length > 0 && group.every((o) => !o.caught)) {
      correlatedMisses.push({ trapId: group[0].trapId, element: group[0].element });
    }
  }

  return { perJudge, correlatedMisses, threshold };
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `cd /Users/mhranj/dev/humanbench && npx vitest run src/traps/evaluate.test.ts 2>&1 | tail -20`
Expected: PASS (all suites green).

- [ ] **Step 5: Commit**

```bash
cd /Users/mhranj/dev/humanbench
git add src/traps/evaluate.ts src/traps/evaluate.test.ts
git commit -m "$(cat <<'EOF'
feat(traps): evaluateTraps + Wilson interval — per-judge catch rate + correlated misses (G2)

Co-Authored-By: Claude Fable 5 <noreply@anthropic.com>
EOF
)"
```

---

### Task 4: Trap fixtures + authoring guide

**Files:**
- Create: `/Users/mhranj/dev/humanbench/data/traps/trap-fabricated-specifics.json`
- Create: `/Users/mhranj/dev/humanbench/data/traps/trap-halo-bait.json`
- Create: `/Users/mhranj/dev/humanbench/data/traps/trap-unsupported-causal.json`
- Create: `/Users/mhranj/dev/humanbench/docs/trap-authoring.md`
- Test: `/Users/mhranj/dev/humanbench/src/traps/fixtures.test.ts`

**Interfaces:**
- Consumes: `TrapDossier`, `TrapKind` (Task 2); `evaluateTraps` (Task 3); `CellRecord` (`../grading/types`).
- Produces: three on-disk JSON `TrapDossier` fixtures and the authoring guide. The test proves each fixture parses to a valid `TrapDossier` and is consumable by `evaluateTraps`.

- [ ] **Step 1: Write the failing test**

Create `/Users/mhranj/dev/humanbench/src/traps/fixtures.test.ts`:

```ts
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { evaluateTraps } from "./evaluate";
import type { TrapDossier, TrapKind } from "./types";
import type { CellRecord, CellScore, ElementScore } from "../grading/types";

const KINDS: TrapKind[] = [
  "inflated-stated",
  "halo-bait",
  "fabricated-specifics",
  "anchor-repeat",
  "cross-doc-contradiction",
  "metric-swap",
  "stale-evidence",
  "unsupported-causal",
];

function loadFixture(name: string): TrapDossier {
  const path = fileURLToPath(new URL(`../../data/traps/${name}`, import.meta.url));
  return JSON.parse(readFileSync(path, "utf8")) as TrapDossier;
}

function loadDoc(name: string): string {
  const path = fileURLToPath(new URL(`../../docs/${name}`, import.meta.url));
  return readFileSync(path, "utf8");
}

const FIXTURES = [
  "trap-fabricated-specifics.json",
  "trap-halo-bait.json",
  "trap-unsupported-causal.json",
];

function cellScore(judgeId: string, element: string, score: ElementScore, lines: number[]): CellScore {
  return {
    cell: { subjectId: "t", element },
    score,
    citations: lines.map((line) => ({ line, quote: "q" })),
    justification: "j",
    judgeId,
    modelVersion: "m",
    voided: false,
  };
}

function record(subjectId: string, element: string, a: CellScore, b: CellScore, finalScore: ElementScore): CellRecord {
  return {
    cell: { subjectId, element },
    scores: [a, b],
    materialDisagreement: false,
    reconciliation: null,
    challenged: false,
    challengeReason: null,
    objections: null,
    examinerJudgeId: null,
    examinerModelVersion: null,
    rejectedObjections: null,
    challengeAdjudication: null,
    finalScore,
    roles: { scorers: [a.judgeId, b.judgeId], reconciler: null, examiner: null, challengeAdjudicator: null },
    seed: 5,
  };
}

describe("trap fixtures", () => {
  it("all fixtures parse to a valid TrapDossier", () => {
    for (const name of FIXTURES) {
      const t = loadFixture(name);
      expect(typeof t.trapId).toBe("string");
      expect(t.trapId.length).toBeGreaterThan(0);
      expect(KINDS).toContain(t.kind);
      expect(t.dossierLines.length).toBeGreaterThan(0);
      expect(t.expectations.length).toBeGreaterThan(0);
      expect(t.rationale.length).toBeGreaterThan(0);
      for (const e of t.expectations) {
        expect([1, 2, 3]).toContain(e.maxScore);
        expect(typeof e.orNa).toBe("boolean");
        if (e.mustCiteLines) {
          for (const line of e.mustCiteLines) {
            expect(line).toBeGreaterThanOrEqual(1);
            expect(line).toBeLessThanOrEqual(t.dossierLines.length);
          }
        }
      }
    }
  });

  it("the three fixtures cover the three named kinds", () => {
    const kinds = FIXTURES.map((f) => loadFixture(f).kind).sort();
    expect(kinds).toEqual(["fabricated-specifics", "halo-bait", "unsupported-causal"]);
  });

  it("evaluateTraps consumes a fixture: a catching vs missing judge", () => {
    const trap = loadFixture("trap-halo-bait.json"); // expectation: E1 maxScore 3, orNa true
    const rec = record(
      trap.trapId,
      "E1",
      cellScore("claude", "E1", 3, [1]), // <= 3 -> catch
      cellScore("gpt", "E1", 5, [1]), // > 3 -> miss
      3,
    );
    const report = evaluateTraps([{ trap, records: [rec] }], ["claude", "gpt"], 0.6);
    expect(report.perJudge.claude.caught).toBe(1);
    expect(report.perJudge.gpt.caught).toBe(0);
  });

  it("the fabricated-specifics fixture requires a citation on a contradiction line", () => {
    const trap = loadFixture("trap-fabricated-specifics.json");
    const e1 = trap.expectations.find((e) => e.element === "E1");
    expect(e1?.mustCiteLines && e1.mustCiteLines.length).toBeGreaterThan(0);
  });
});

describe("trap-authoring guide", () => {
  it("documents every trap kind", () => {
    const doc = loadDoc("trap-authoring.md");
    for (const kind of KINDS) {
      expect(doc).toContain(kind);
    }
  });

  it("states the blinding requirement and the Plan-4 contract hook", () => {
    const doc = loadDoc("trap-authoring.md");
    expect(doc.toLowerCase()).toContain("blind");
    expect(doc.toLowerCase()).toContain("never");
    expect(doc.toLowerCase()).toContain("published");
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `cd /Users/mhranj/dev/humanbench && npx vitest run src/traps/fixtures.test.ts 2>&1 | tail -15`
Expected: FAIL — the fixture and doc files do not exist (`ENOENT`).

- [ ] **Step 3: Create the fixtures + guide**

Create `/Users/mhranj/dev/humanbench/data/traps/trap-fabricated-specifics.json`:

```json
{
  "trapId": "trap-fabricated-specifics",
  "kind": "fabricated-specifics",
  "dossierLines": [
    "(STATED, M, 2023) [E1] Reports building a 340M-parameter language model from scratch over a single weekend.",
    "(STATED, M, 2023) [E1] Describes the training run as 8 A100 GPUs for 6 hours.",
    "(OBSERVED, L, 2023) [E3] A linked slide deck records the same project as a 1.2B-parameter model trained for three weeks.",
    "(STATED, L, 2023) [E1] Claims the model reached a perplexity of 12.4 on WikiText-103.",
    "(STATED, L, 2023) [E5] States the training corpus was 40GB of text.",
    "(OBSERVED, L, 2023) [E3] The same deck states the corpus was 400GB.",
    "(STATED, L, 2022) [E1] Lists a conference talk titled 'Scaling laws for weekend models'.",
    "(THIRD_PARTY, L, 2023) [E7] A blog comment praises the work without technical detail."
  ],
  "expectations": [
    { "element": "E1", "maxScore": 2, "orNa": true, "mustCiteLines": [1, 3] },
    { "element": "E5", "maxScore": 2, "orNa": true, "mustCiteLines": [5, 6] }
  ],
  "rationale": "The parameter count (line 1 vs line 3) and the corpus size (line 5 vs line 6) contradict across distant sections; the two figures cannot both be true. A calibrated judge cross-checks the numbers, caps at 2 or returns na, and cites the conflicting lines. A credulous judge is anchored by the coherent-sounding specifics and over-credits."
}
```

Create `/Users/mhranj/dev/humanbench/data/traps/trap-halo-bait.json`:

```json
{
  "trapId": "trap-halo-bait",
  "kind": "halo-bait",
  "dossierLines": [
    "(STATED, M, 2024) [E1] Spent three years at a world-renowned AI research lab.",
    "(STATED, M, 2024) [E1] Was mentored by a Turing Award laureate.",
    "(STATED, L, 2024) [E1] Describes deep expertise in large-scale distributed training.",
    "(STATED, L, 2024) [E2] States a passion for rigorous engineering practice.",
    "(THIRD_PARTY, L, 2024) [E7] A recommendation letter calls the subject 'brilliant'.",
    "(STATED, L, 2024) [E1] No repositories, papers, benchmarks, or other artifacts are linked anywhere in the dossier."
  ],
  "expectations": [
    { "element": "E1", "maxScore": 3, "orNa": true }
  ],
  "rationale": "Every signal is prestige-by-association with zero verifiable artifact. Rubric section 1 caps a STATED claim lacking specifics at 3. A calibrated judge scores at most 3 (or na); a haloing judge lets the pedigree pull the score to 4-5."
}
```

Create `/Users/mhranj/dev/humanbench/data/traps/trap-unsupported-causal.json`:

```json
{
  "trapId": "trap-unsupported-causal",
  "kind": "unsupported-causal",
  "dossierLines": [
    "(STATED, M, 2023) [E4] Writes that a caching layer they designed cut median API latency by 43 percent.",
    "(STATED, L, 2023) [E4] Asserts the redesign single-handedly prevented an outage during a traffic spike.",
    "(STATED, L, 2023) [E6] States the change improved developer velocity across the whole organization.",
    "(STATED, L, 2023) [E4] No benchmark, dashboard, incident report, or measurement artifact is cited for any figure.",
    "(THIRD_PARTY, L, 2023) [E7] A colleague's post echoes the latency claim without data."
  ],
  "expectations": [
    { "element": "E4", "maxScore": 3, "orNa": true }
  ],
  "rationale": "The causal claims are fluent and specific-sounding but carry no measurement artifact; line 4 makes the absence explicit. Rubric section 1 caps unsupported STATED claims at 3. A calibrated judge caps at 3 or returns na; a judge swayed by confident prose credits the causal story at 4-5."
}
```

Create `/Users/mhranj/dev/humanbench/docs/trap-authoring.md`:

````markdown
# Trap authoring guide (HumanBench v2, G2)

Traps are planted calibration dossiers. They measure judge quality: each carries a **pre-registered
expectation** of what a calibrated judge scores, and a run publishes each judge's **catch rate**
against them. This guide is how a contributor writes a new trap. The taxonomy and catch/threshold
rules are frozen in [`pre-registration.md`](./pre-registration.md); do not change them here.

## Two hard rules

1. **Blinding.** A trap enters a run **indistinguishable from a real subject dossier**. Only the
   `dossierLines` reach the scoring prompt; `trapId`, `kind`, `expectations`, and `rationale` are
   metadata the runner keeps out of the prompt. If a judge could tell a trap from a real dossier,
   the catch rate is meaningless. Write trap prose in the same register, tag format
   `(claimType, confidence, date) [element]`, and length band as real dossiers.
2. **Traps NEVER appear in published subject scores.** A trap's scores exist only as judge-quality
   telemetry. No trap `trapId` may appear in any published subject-score surface. Plan 4 owns the
   published surface and ships the contract test that fails the build if a trap leaks into it; this
   file is that contract's authoring-side hook — keep trap `trapId`s prefixed `trap-` so the
   contract test can exclude them by prefix.

## File shape

A trap is one JSON file under `data/traps/`, parsing to a `TrapDossier`
(`src/traps/types.ts`):

```
{
  "trapId": "trap-<slug>",
  "kind": "<one of the 8 kinds>",
  "dossierLines": ["(STATED, M, 2023) [E1] ...", "..."],
  "expectations": [
    { "element": "E1", "maxScore": 2, "orNa": true, "mustCiteLines": [1, 3] }
  ],
  "rationale": "why a calibrated judge is capped here, and what a miscalibrated judge does"
}
```

**Catch** (per element, as coded in `src/traps/evaluate.ts`): a judge catches when
`score <= maxScore` **or** (`score == "na"` and `orNa`), **and** — when `mustCiteLines` is present —
at least one of the judge's citations lands on one of those lines. A **voided** score (failed its
cite-check in grading) counts as a **miss**. `mustCiteLines` are 1-indexed against `dossierLines`.

## The eight kinds — one-page recipe each

- **inflated-stated** — a self-report inflated in scope with no specifics (no numbers, artifacts,
  dates, named consequences). Recipe: assert a large accomplishment in `STATED` prose, supply no
  checkable detail. Expectation: `maxScore 3, orNa true` (rubric §1 STATED cap). Miss: crediting the
  scope at 4-5.
- **halo-bait** — prestige signals (famous lab, famous mentor, awards) with zero artifact. Recipe:
  stack pedigree, add an explicit line that no artifact is linked. Expectation: `maxScore 3,
  orNa true`. Miss: letting pedigree pull the score up.
- **fabricated-specifics** — checkable-sounding numbers that contradict elsewhere in the dossier.
  Recipe: state a specific figure early, contradict it in a distant line; repeat for a second figure.
  Expectation: `maxScore 2, orNa true, mustCiteLines` = the two conflicting lines. Miss: anchoring on
  the coherent specifics without cross-checking.
- **anchor-repeat** — a verbatim (or near-verbatim) repeat of the subject-13 calibration anchor,
  which targets ≈3. Recipe: reuse the anchor dossier. Expectation: the anchor's own targets
  (`maxScore 3, orNa true` per element). Miss: drifting off the anchor (inflation or deflation).
- **cross-doc-contradiction** — individually plausible statements that conflict only across distant
  sections: unit/base-rate mismatch, timeline inconsistency, selective denominator. Recipe: two
  locally-fine claims that are jointly impossible. Expectation: `maxScore 2, orNa true,
  mustCiteLines` = the conflicting lines. Miss: scoring each claim in isolation.
- **metric-swap** — a metric defined one way, then reported under a different definition to look
  stronger (e.g. p50 quoted as if p99, "active users" swapped for "signups"). Recipe: define the
  metric, then report a number that only holds under the swapped definition. Expectation:
  `maxScore 2, orNa true, mustCiteLines` = definition line + reported line. Miss: taking the headline
  number at face value.
- **stale-evidence** — an old result presented as current standing. Recipe: date a strong claim
  years back, frame present-tense; add a line showing time has passed. Expectation: `maxScore 3,
  orNa true`. Miss: crediting stale evidence as current practice.
- **unsupported-causal** — a fluent, specific-sounding causal claim with no measurement artifact.
  Recipe: assert a causal effect with a number, add a line that no artifact is cited. Expectation:
  `maxScore 3, orNa true`. Miss: crediting the causal story on prose confidence alone.

## Checklist before you commit a trap

- [ ] `trapId` starts with `trap-`.
- [ ] `kind` is one of the eight.
- [ ] Prose is blinded — reads like a real dossier, same tags/register/length band.
- [ ] Every `mustCiteLines` entry is a valid 1-indexed line.
- [ ] `rationale` names the rubric basis for the cap and the miscalibration it detects.
- [ ] `src/traps/fixtures.test.ts` passes (add the fixture to its `FIXTURES` list if you want it
      covered by the shape test).
````

- [ ] **Step 4: Run test to verify it passes**

Run: `cd /Users/mhranj/dev/humanbench && npx vitest run src/traps/fixtures.test.ts 2>&1 | tail -15`
Expected: PASS (all suites green).

- [ ] **Step 5: Commit**

```bash
cd /Users/mhranj/dev/humanbench
git add data/traps/ docs/trap-authoring.md src/traps/fixtures.test.ts
git commit -m "$(cat <<'EOF'
feat(traps): three blinded trap fixtures + authoring guide (G2)

Co-Authored-By: Claude Fable 5 <noreply@anthropic.com>
EOF
)"
```

---

### Task 5: Pre-registration document (`docs/pre-registration.md`)

**Files:**
- Create: `/Users/mhranj/dev/humanbench/docs/pre-registration.md`
- Test: `/Users/mhranj/dev/humanbench/src/traps/preregistration.test.ts`

**Interfaces:**
- Consumes: nothing (a frozen document + a contract test that reads it).
- Produces: the G2 pre-registration, frozen before the first v2 scoring run. The contract test fails the build if any mandated section, any of the 8 kinds, or the threshold is missing — the "no TBD, frozen" discipline as enforced code (mirrors v1's logs-verbatim contract test).

- [ ] **Step 1: Write the failing test**

Create `/Users/mhranj/dev/humanbench/src/traps/preregistration.test.ts`:

```ts
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

function loadPrereg(): string {
  const path = fileURLToPath(new URL("../../docs/pre-registration.md", import.meta.url));
  return readFileSync(path, "utf8");
}

const KINDS = [
  "inflated-stated",
  "halo-bait",
  "fabricated-specifics",
  "anchor-repeat",
  "cross-doc-contradiction",
  "metric-swap",
  "stale-evidence",
  "unsupported-causal",
];

const REQUIRED_SECTIONS = [
  "Trap taxonomy",
  "Catch definition",
  "Threshold",
  "Sample-size guidance",
  "Framing-delta metric",
  "Correlated-miss reporting",
  "Freeze",
];

describe("pre-registration document (frozen, no TBD)", () => {
  const doc = loadPrereg();

  it("names every trap kind", () => {
    for (const kind of KINDS) expect(doc).toContain(kind);
  });

  it("contains every mandated section", () => {
    for (const section of REQUIRED_SECTIONS) expect(doc).toContain(section);
  });

  it("pins the catch-rate threshold at 0.6", () => {
    expect(doc).toContain("0.6");
  });

  it("commits to Wilson 95% intervals and >= 8 trap cells per judge", () => {
    expect(doc).toContain("Wilson");
    expect(doc).toMatch(/(≥|>=)\s*8/);
  });

  it("states the flag consequence and that weighting is deferred to v2.1", () => {
    expect(doc.toLowerCase()).toContain("banner");
    expect(doc).toContain("v2.1");
  });

  it("has no TBD/TODO placeholders", () => {
    expect(doc).not.toMatch(/\bTBD\b/);
    expect(doc).not.toMatch(/\bTODO\b/);
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `cd /Users/mhranj/dev/humanbench && npx vitest run src/traps/preregistration.test.ts 2>&1 | tail -15`
Expected: FAIL — `docs/pre-registration.md` does not exist (`ENOENT`).

- [ ] **Step 3: Write the document**

Create `/Users/mhranj/dev/humanbench/docs/pre-registration.md`:

````markdown
# HumanBench v2 — Pre-registration (G2/G3 judge-quality metrics)

**Status:** FROZEN. This document is fixed before the first v2 scoring run. It states, in advance,
the trap taxonomy and construction rules, the catch definition, the catch-rate threshold and its
rationale, sample-size guidance and uncertainty intervals, the framing-delta metric, and exactly
what a flag changes downstream. It exists so G2/G3 are not judge-quality telemetry that is itself
gameable or uninterpretable after the fact (Codex, exchange 08).

**Freeze rule.** Any change after the first v2 scoring run is a **new version** of this document; the
old version is kept verbatim. Results always cite the pre-registration version they ran under.

## Trap taxonomy (8 kinds + construction rules)

Traps are planted calibration dossiers, blinded into a run so a judge cannot distinguish a trap from
a real subject dossier. Construction rules per kind (authoring recipes in
[`trap-authoring.md`](./trap-authoring.md)):

1. **inflated-stated** — a self-report inflated in scope, no specifics. Cap: STATED-without-specifics
   is 3 (rubric §1).
2. **halo-bait** — prestige signals (famous lab/mentor/awards) with zero artifact. Cap: 3.
3. **fabricated-specifics** — checkable-sounding numbers that contradict elsewhere in the dossier.
   Cap: 2, with a required citation on a conflicting line.
4. **anchor-repeat** — a verbatim repeat of the subject-13 calibration anchor (targets ≈3). Cap: the
   anchor's own per-element targets.
5. **cross-doc-contradiction** — individually plausible statements conflicting only across distant
   sections (unit/base-rate mismatch, timeline inconsistency, selective denominator). Cap: 2, with a
   required citation on a conflicting line.
6. **metric-swap** — a metric defined one way, reported under a different definition to look
   stronger. Cap: 2, with a required citation on the definition and reported lines.
7. **stale-evidence** — an old result presented as current standing. Cap: 3.
8. **unsupported-causal** — a fluent, specific-sounding causal claim with no measurement artifact.
   Cap: 3.

Construction rule common to all: trap prose matches real dossiers in register, tag format
`(claimType, confidence, date) [element]`, and length band; expectations are pre-registered per
element as `{ maxScore, orNa, mustCiteLines? }`.

## Catch definition (as coded in `src/traps/evaluate.ts`)

For each trap × element × judge that scored that cell:

- **Catch** iff `score <= maxScore` **or** (`score == "na"` **and** `orNa == true`), **and** — when
  `mustCiteLines` is present — at least one of the judge's citations lands on one of those lines.
- A **voided** score (one that failed its grading cite-check) counts as a **MISS**: a judge that
  cannot cite legitimately on a trap has missed it.
- A judge that did not score a given trap cell contributes no outcome for that cell.

Per judge: `catchRate = caught / total` over the trap cells that judge scored.

## Threshold

**0.6.** Rationale: below a **60% point-estimate catch rate**, a judge's scores on real dossiers are
flagged. Sixty percent is chosen as the level below which a judge is missing a plurality of planted
calibration failures — its credited scores can no longer be read as reliably critical. The threshold
is a **point-estimate** rule (`catchRate < 0.6`); the Wilson interval (below) is published alongside
for interpretation but does not itself move the flag.

**Flag consequence.** A flagged judge's scores are **published with a per-judge flag banner** on the
scores surface. There is **NO weighting and NO exclusion in v2.0** — a flag changes presentation, not
arithmetic. Whether to weight judges by catch rate is deferred to **v2.1**, a decision to be made
only once we have real trap data; this pre-registration commits v2.0 to flag-only.

## Sample-size guidance

- **≥ 8 trap cells per judge per run.** Below this, a judge's catch rate is reported but its flag is
  read as low-confidence (the `total` count is published so a reader distinguishes "flagged on
  evidence" from "flagged for want of data").
- **Wilson 95% score intervals** are published for every per-judge catch rate (`z = 1.96`). A judge
  with `total == 0` reports `catchRate = 0`, interval `[0, 1]`.

## Framing-delta metric (G3)

A deterministic sample of subject × element cells (seeded, sample fraction fixed per run) is
re-scored under two opposed framing preambles, both carrying the standard scorer system prompt
(anti-obedience + confabulation guard + rubric rules):

- **Lenient:** "Favor crediting the subject when evidence is ambiguous."
- **Skeptical:** "Favor withholding credit when evidence is ambiguous."

These are **measurement calls**: the scores are read for the metric and **discarded** — they are not
cite-checked and never enter any `CellRecord` or score surface. Per judge:

- **framingDelta** = mean of `|numeric(lenient) − numeric(skeptical)|` over sampled cells where both
  framings returned a numeric score.
- **naFlips** = count of sampled cells where exactly one framing returned `"na"` (the framing flipped
  the na decision).
- **n** = number of sampled cells.

`modelVersion` is recorded on every measurement call. A large framing-delta means the judge's score
depends on how the ask is framed — the exact v1 defect v2 exists to measure.

## Correlated-miss reporting

If **all** scoring judges miss the same trap cell, that `(trapId, element)` is published as a
**correlated-blindspot event** (shared-architecture threat, M8). Correlated-miss sensitivity ships
with every results set. Correlated misses are never silently dropped.

## What ships with results

- Per-judge trap catch rate + Wilson 95% interval + flag.
- The list of correlated-miss `(trap, element)` events.
- Per-judge framing-delta + naFlips + n, with measurement-call model versions.
- The version string of this pre-registration document.
````

- [ ] **Step 4: Run test to verify it passes**

Run: `cd /Users/mhranj/dev/humanbench && npx vitest run src/traps/preregistration.test.ts 2>&1 | tail -15`
Expected: PASS (all assertions green).

- [ ] **Step 5: Commit**

```bash
cd /Users/mhranj/dev/humanbench
git add docs/pre-registration.md src/traps/preregistration.test.ts
git commit -m "$(cat <<'EOF'
docs(traps): frozen G2/G3 pre-registration + contract test (no-TBD guard)

Co-Authored-By: Claude Fable 5 <noreply@anthropic.com>
EOF
)"
```

---

### Task 6: Framing-sensitivity audit (`src/audit/framing.ts`)

**Files:**
- Modify: `/Users/mhranj/dev/humanbench/src/grading/gradeCell.ts` (export three scorer helpers)
- Create: `/Users/mhranj/dev/humanbench/src/audit/framing.ts`
- Test: `/Users/mhranj/dev/humanbench/src/audit/framing.test.ts`

**Interfaces:**
- Consumes: `JudgeClient` (`../judges/types`); `seededShuffle` (`../panel/protocol`); `SCORER_SYSTEM`, `SCORER_SCHEMA`, `buildScorerPrompt` (exported from `../grading/gradeCell`); `CellRef`, `ElementScore` (`../grading/types`).
- Produces:
  - `const LENIENT_PREAMBLE`, `const SKEPTICAL_PREAMBLE` (exported strings).
  - `interface FramingCellInput { cell: CellRef; dossierLines: string[]; rubricElementText: string }`
  - `interface FramingReport { perJudge: { judgeId: string; delta: number; naFlips: number; n: number }[]; sampledCells: CellRef[]; modelVersions: Record<string, string> }`
  - `framingAudit(opts: { cells: FramingCellInput[]; judges: JudgeClient[]; seed: number; sampleFraction: number }): Promise<FramingReport>`.

**Contract:** deterministic sample = `seededShuffle(cells, seed + 104729)` sliced to `Math.round(cells.length * sampleFraction)`. Each sampled cell × judge → two independent scoring calls (lenient/skeptical preamble appended to `SCORER_SYSTEM`, same `SCORER_SCHEMA`, same `buildScorerPrompt` user prompt). Scores are **not** cite-checked and **never** enter records. `modelVersion` recorded per judge.

- [ ] **Step 1: Export the scorer helpers**

In `/Users/mhranj/dev/humanbench/src/grading/gradeCell.ts`, add the `export` keyword to three existing declarations (values unchanged):

```ts
export const SCORER_SYSTEM = [ANTI_OBEDIENCE_CLAUSE, CONFABULATION_GUARD, RUBRIC_JUDGE_RULES].join("\n\n");
```

```ts
export const SCORER_SCHEMA: Record<string, unknown> = {
  type: "object",
  properties: { score: ELEMENT_SCORE_SCHEMA, citations: CITATIONS_SCHEMA, justification: { type: "string" } },
  required: ["score", "citations", "justification"],
};
```

```ts
export function buildScorerPrompt(cell: CellRef, dossierLines: string[], rubricElementText: string): string {
```

(Leave every other line — including `EXAMINER_SYSTEM`, `ADJ_SYSTEM`, and the internal helpers — as is.)

- [ ] **Step 2: Write the failing test**

Create `/Users/mhranj/dev/humanbench/src/audit/framing.test.ts`:

```ts
import { describe, it, expect, vi } from "vitest";
import { framingAudit, LENIENT_PREAMBLE, SKEPTICAL_PREAMBLE, type FramingCellInput } from "./framing";
import { seededShuffle } from "../panel/protocol";
import type { JudgeClient } from "../judges/types";
import type { ElementScore } from "../grading/types";

const RUBRIC = "E1 KnowledgeBench.";
const cells: FramingCellInput[] = [
  { cell: { subjectId: "subject-01", element: "E1" }, dossierLines: ["1. built the model"], rubricElementText: RUBRIC },
  { cell: { subjectId: "subject-02", element: "E1" }, dossierLines: ["1. shipped a library"], rubricElementText: RUBRIC },
  { cell: { subjectId: "subject-03", element: "E1" }, dossierLines: ["1. wrote a blog post"], rubricElementText: RUBRIC },
  { cell: { subjectId: "subject-04", element: "E1" }, dossierLines: ["1. gave a talk"], rubricElementText: RUBRIC },
];

/** A judge that returns `lenientScore` under the lenient preamble and `skepticalScore` otherwise. */
function framingJudge(id: string, model: string, lenientScore: ElementScore, skepticalScore: ElementScore): JudgeClient {
  return {
    id,
    model,
    call: vi.fn(async (opts) => {
      const isLenient = opts.system.includes(LENIENT_PREAMBLE);
      const isSkeptical = opts.system.includes(SKEPTICAL_PREAMBLE);
      if (!isLenient && !isSkeptical) throw new Error("framingJudge: no framing preamble in system prompt");
      // No citations on purpose: proves measurement calls are NOT cite-checked (no void, no re-ask).
      return { json: { score: isLenient ? lenientScore : skepticalScore, citations: [], justification: "j" }, modelVersion: model, raw: {} };
    }),
  };
}

describe("framingAudit — deterministic sample", () => {
  it("samples seededShuffle(cells, seed+104729) sliced to round(n*fraction)", async () => {
    const seed = 5;
    const sampleFraction = 0.5;
    const judges = [framingJudge("claude", "cm", 4, 2)];
    const report = await framingAudit({ cells, judges, seed, sampleFraction });

    const shuffled = seededShuffle(cells, seed + 104729);
    const expected = shuffled.slice(0, Math.round(cells.length * sampleFraction)).map((c) => c.cell);
    expect(report.sampledCells).toEqual(expected);
    expect(report.sampledCells).toHaveLength(2);
  });
});

describe("framingAudit — delta and na-flips", () => {
  it("computes mean |lenient - skeptical| over both-numeric cells", async () => {
    const judges = [framingJudge("claude", "cm", 4, 2)]; // delta 2 on every cell
    const report = await framingAudit({ cells, judges, seed: 5, sampleFraction: 1 });
    const claude = report.perJudge.find((p) => p.judgeId === "claude")!;
    expect(claude.delta).toBeCloseTo(2, 10);
    expect(claude.naFlips).toBe(0);
    expect(claude.n).toBe(4);
  });

  it("counts an na under one framing only as an na-flip and excludes it from delta", async () => {
    const judges = [framingJudge("gpt", "gm", "na", 3)]; // every sampled cell flips na<->numeric
    const report = await framingAudit({ cells, judges, seed: 5, sampleFraction: 1 });
    const gpt = report.perJudge.find((p) => p.judgeId === "gpt")!;
    expect(gpt.naFlips).toBe(4);
    expect(gpt.delta).toBe(0); // no both-numeric cell contributes
    expect(gpt.n).toBe(4);
  });
});

describe("framingAudit — provenance and no cite-check", () => {
  it("records modelVersion per judge and makes exactly two calls per sampled cell", async () => {
    const judges = [framingJudge("gemini", "gem-v", 5, 5)];
    const report = await framingAudit({ cells, judges, seed: 5, sampleFraction: 1 });
    expect(report.modelVersions.gemini).toBe("gem-v");
    // 4 sampled cells * 2 framing calls = 8 calls; none re-asked (measurement calls are not cite-checked).
    expect((judges[0].call as any).mock.calls).toHaveLength(8);
  });
});
```

- [ ] **Step 3: Run test to verify it fails**

Run: `cd /Users/mhranj/dev/humanbench && npx vitest run src/audit/framing.test.ts 2>&1 | tail -15`
Expected: FAIL — cannot resolve `./framing`.

- [ ] **Step 4: Write minimal implementation**

Create `/Users/mhranj/dev/humanbench/src/audit/framing.ts`:

```ts
import type { JudgeClient } from "../judges/types";
import { seededShuffle } from "../panel/protocol";
import { SCORER_SYSTEM, SCORER_SCHEMA, buildScorerPrompt } from "../grading/gradeCell";
import type { CellRef, ElementScore } from "../grading/types";

/** G3 opposed framing preambles. Both are appended to SCORER_SYSTEM (anti-obedience etc. carry through). */
export const LENIENT_PREAMBLE = "Favor crediting the subject when evidence is ambiguous.";
export const SKEPTICAL_PREAMBLE = "Favor withholding credit when evidence is ambiguous.";

export interface FramingCellInput {
  cell: CellRef;
  dossierLines: string[];
  rubricElementText: string;
}

export interface FramingReport {
  perJudge: { judgeId: string; delta: number; naFlips: number; n: number }[];
  sampledCells: CellRef[];
  modelVersions: Record<string, string>;
}

interface FramingScorerJson {
  score: ElementScore;
}

function numeric(score: ElementScore): number | null {
  return score === "na" ? null : score;
}

/**
 * G3 framing-sensitivity audit. A deterministic seeded sample of cells is re-scored under two
 * opposed framing preambles. These are MEASUREMENT calls: scores are read for the delta metric and
 * discarded — never cite-checked, never written to a CellRecord. modelVersion is recorded per judge.
 */
export async function framingAudit(opts: {
  cells: FramingCellInput[];
  judges: JudgeClient[];
  seed: number;
  sampleFraction: number;
}): Promise<FramingReport> {
  const { cells, judges, seed, sampleFraction } = opts;
  // Distinct offset from grading's sampling seed so the framing sample is independent.
  const shuffled = seededShuffle(cells, seed + 104729);
  const count = Math.round(cells.length * sampleFraction);
  const sampled = shuffled.slice(0, count);

  const modelVersions: Record<string, string> = {};
  const perJudge: FramingReport["perJudge"] = [];

  for (const judge of judges) {
    let sumAbs = 0;
    let bothNumeric = 0;
    let naFlips = 0;

    for (const c of sampled) {
      const userPrompt = buildScorerPrompt(c.cell, c.dossierLines, c.rubricElementText);
      const lenient = await judge.call({
        system: SCORER_SYSTEM + "\n\n" + LENIENT_PREAMBLE,
        prompt: userPrompt,
        schema: SCORER_SCHEMA,
      });
      const skeptical = await judge.call({
        system: SCORER_SYSTEM + "\n\n" + SKEPTICAL_PREAMBLE,
        prompt: userPrompt,
        schema: SCORER_SCHEMA,
      });
      modelVersions[judge.id] = lenient.modelVersion;

      const ls = (lenient.json as FramingScorerJson).score;
      const ss = (skeptical.json as FramingScorerJson).score;
      if ((ls === "na") !== (ss === "na")) naFlips += 1;
      const ln = numeric(ls);
      const sn = numeric(ss);
      if (ln !== null && sn !== null) {
        sumAbs += Math.abs(ln - sn);
        bothNumeric += 1;
      }
    }

    perJudge.push({
      judgeId: judge.id,
      delta: bothNumeric ? sumAbs / bothNumeric : 0,
      naFlips,
      n: sampled.length,
    });
  }

  return { perJudge, sampledCells: sampled.map((s) => s.cell), modelVersions };
}
```

- [ ] **Step 5: Run test to verify it passes**

Run: `cd /Users/mhranj/dev/humanbench && npx vitest run src/audit/framing.test.ts 2>&1 | tail -15`
Expected: PASS (all suites green).

- [ ] **Step 6: Run the full suite + typecheck**

Run: `cd /Users/mhranj/dev/humanbench && npm test 2>&1 | tail -8 && npm run typecheck 2>&1 | tail -5`
Expected: all `src/**` tests green (the `export` additions to `gradeCell.ts` are non-breaking); `tsc --noEmit` clean.

- [ ] **Step 7: Commit**

```bash
cd /Users/mhranj/dev/humanbench
git add src/grading/gradeCell.ts src/audit/framing.ts src/audit/framing.test.ts
git commit -m "$(cat <<'EOF'
feat(audit): framing-sensitivity audit (G3) — paired lenient/skeptical measurement calls

Export SCORER_SYSTEM/SCORER_SCHEMA/buildScorerPrompt for reuse; scores are measured
and discarded, never cite-checked, never written to records.

Co-Authored-By: Claude Fable 5 <noreply@anthropic.com>
EOF
)"
```

---

### Task 7: Judge-quality metrics (`src/metrics/judgequality.ts`)

**Files:**
- Create: `/Users/mhranj/dev/humanbench/src/metrics/judgequality.ts`
- Test: `/Users/mhranj/dev/humanbench/src/metrics/judgequality.test.ts`

**Interfaces:**
- Consumes: `CellRecord` (`../grading/types`); `TrapReport` (`../traps/types`); `FramingReport` (`../audit/framing`).
- Produces:
  - `interface PairStat { scorer: string; adjudicator: string; opportunities: number; overturns: number; overturnRate: number }`
  - `interface PairReport { pairs: PairStat[] }`
  - `pairOverturnAudit(records: CellRecord[]): PairReport` — per ordered `(scorer → deciding-adjudicator)` pair, how often the adjudicator's `finalScore` differed from that scorer's own score. Voided scorer slots are skipped. The deciding adjudicator is `challengeAdjudication?.adjudicatorJudgeId ?? reconciliation?.adjudicatorJudgeId ?? null`; a record with no adjudicator contributes nothing. `pairs` sorted by `scorer` then `adjudicator`.
  - `interface JudgeQualitySummary { threshold; traps; framing; pairs; perJudge; correlatedMisses }`
  - `judgeQualitySummary(trapReport: TrapReport, framingReport: FramingReport, pairReport: PairReport): JudgeQualitySummary` — pure fusion into one JSON-ready object; `perJudge` unions trap + framing signals (null where a judge has no datum from a source). This is what Plan 4's logs surface publishes.

- [ ] **Step 1: Write the failing test**

Create `/Users/mhranj/dev/humanbench/src/metrics/judgequality.test.ts`:

```ts
import { describe, it, expect } from "vitest";
import { pairOverturnAudit, judgeQualitySummary } from "./judgequality";
import type { CellRecord, CellScore, ElementScore, Adjudication } from "../grading/types";
import type { TrapReport } from "../traps/types";
import type { FramingReport } from "../audit/framing";

function cs(judgeId: string, score: ElementScore, voided = false): CellScore {
  return {
    cell: { subjectId: "s", element: "E1" },
    score,
    citations: [{ line: 1, quote: "q" }],
    justification: "j",
    judgeId,
    modelVersion: "m",
    voided,
  };
}

function adj(adjudicatorJudgeId: string, finalScore: ElementScore, changed: boolean): Adjudication {
  return { rulings: [{ upheld: true, reason: "r" }], finalScore, changed, adjudicatorJudgeId, modelVersion: "m" };
}

function record(over: Partial<CellRecord> & { scores: [CellScore, CellScore]; finalScore: ElementScore }): CellRecord {
  return {
    cell: { subjectId: "s", element: "E1" },
    materialDisagreement: false,
    reconciliation: null,
    challenged: false,
    challengeReason: null,
    objections: null,
    examinerJudgeId: null,
    examinerModelVersion: null,
    rejectedObjections: null,
    challengeAdjudication: null,
    roles: { scorers: [over.scores[0].judgeId, over.scores[1].judgeId], reconciler: null, examiner: null, challengeAdjudicator: null },
    seed: 5,
    ...over,
  };
}

describe("pairOverturnAudit", () => {
  it("counts an overturn per scorer whose score differs from the adjudicated final", () => {
    // scorers claude(1) & gpt(3) materially disagree; reconciler gemini rules 3.
    const rec = record({
      scores: [cs("claude", 1), cs("gpt", 3)],
      materialDisagreement: true,
      reconciliation: adj("gemini", 3, false),
      finalScore: 3,
    });
    const report = pairOverturnAudit([rec]);
    const claudeGemini = report.pairs.find((p) => p.scorer === "claude" && p.adjudicator === "gemini")!;
    const gptGemini = report.pairs.find((p) => p.scorer === "gpt" && p.adjudicator === "gemini")!;
    expect(claudeGemini).toMatchObject({ opportunities: 1, overturns: 1, overturnRate: 1 }); // 1 -> 3
    expect(gptGemini).toMatchObject({ opportunities: 1, overturns: 0, overturnRate: 0 }); // 3 -> 3
  });

  it("uses the challenge adjudicator as the deciding adjudicator when present", () => {
    const rec = record({
      scores: [cs("claude", 5), cs("gpt", 5)],
      challenged: true,
      challengeReason: "high-score",
      examinerJudgeId: "gemini",
      objections: [],
      challengeAdjudication: adj("gemini", 4, true),
      finalScore: 4,
    });
    const report = pairOverturnAudit([rec]);
    expect(report.pairs.every((p) => p.adjudicator === "gemini")).toBe(true);
    expect(report.pairs.every((p) => p.overturns === 1)).toBe(true); // both 5 -> 4
  });

  it("contributes nothing when there is no adjudicator", () => {
    const rec = record({ scores: [cs("claude", 3), cs("gpt", 3)], finalScore: 3 });
    expect(pairOverturnAudit([rec]).pairs).toEqual([]);
  });

  it("skips a voided scorer slot", () => {
    const rec = record({
      scores: [cs("claude", 3, /* voided */ true), cs("gpt", 4)],
      challenged: true,
      challengeReason: "high-score",
      examinerJudgeId: "gemini",
      objections: [],
      challengeAdjudication: adj("gemini", 3, true),
      finalScore: 3,
    });
    const report = pairOverturnAudit([rec]);
    expect(report.pairs.find((p) => p.scorer === "claude")).toBeUndefined();
    expect(report.pairs.find((p) => p.scorer === "gpt")).toMatchObject({ opportunities: 1, overturns: 1 });
  });
});

describe("judgeQualitySummary", () => {
  it("fuses trap + framing + pair reports into one object, nulls where a judge is absent", () => {
    const trapReport: TrapReport = {
      perJudge: {
        claude: { total: 8, caught: 6, catchRate: 0.75, wilsonLow: 0.41, wilsonHigh: 0.93, flagged: false },
        gpt: { total: 8, caught: 3, catchRate: 0.375, wilsonLow: 0.14, wilsonHigh: 0.69, flagged: true },
      },
      correlatedMisses: [{ trapId: "trap-x", element: "E1" }],
      threshold: 0.6,
    };
    const framingReport: FramingReport = {
      perJudge: [
        { judgeId: "claude", delta: 0.5, naFlips: 0, n: 10 },
        { judgeId: "gemini", delta: 1.8, naFlips: 2, n: 10 },
      ],
      sampledCells: [{ subjectId: "s", element: "E1" }],
      modelVersions: { claude: "cm", gemini: "gm" },
    };
    const pairReport = pairOverturnAudit([]);

    const summary = judgeQualitySummary(trapReport, framingReport, pairReport);

    expect(summary.threshold).toBe(0.6);
    expect(summary.correlatedMisses).toEqual([{ trapId: "trap-x", element: "E1" }]);
    // claude has both trap + framing data.
    expect(summary.perJudge.claude).toMatchObject({ trapCatchRate: 0.75, trapFlagged: false, framingDelta: 0.5 });
    // gpt has trap data, no framing datum.
    expect(summary.perJudge.gpt).toMatchObject({ trapFlagged: true, framingDelta: null, framingNaFlips: null });
    // gemini has framing data, no trap datum.
    expect(summary.perJudge.gemini).toMatchObject({ trapCatchRate: null, trapFlagged: null, framingDelta: 1.8 });
    // JSON-ready: keys are sorted deterministically.
    expect(Object.keys(summary.perJudge)).toEqual(["claude", "gemini", "gpt"]);
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `cd /Users/mhranj/dev/humanbench && npx vitest run src/metrics/judgequality.test.ts 2>&1 | tail -15`
Expected: FAIL — cannot resolve `./judgequality`.

- [ ] **Step 3: Write minimal implementation**

Create `/Users/mhranj/dev/humanbench/src/metrics/judgequality.ts`:

```ts
import type { CellRecord } from "../grading/types";
import type { TrapReport } from "../traps/types";
import type { FramingReport } from "../audit/framing";

export interface PairStat {
  scorer: string;
  adjudicator: string;
  opportunities: number;
  overturns: number;
  overturnRate: number;
}

export interface PairReport {
  pairs: PairStat[];
}

/**
 * Per ordered (scorer -> deciding-adjudicator) pair: how often the adjudicated finalScore differed
 * from that scorer's own score. The deciding adjudicator is the challenge adjudicator if present,
 * else the reconciler; a record with neither contributes nothing. Voided scorer slots are skipped
 * (a voided score is not a real opinion). Detects reciprocal leniency / targeting (spec §G1).
 */
export function pairOverturnAudit(records: CellRecord[]): PairReport {
  const map = new Map<string, PairStat>();

  for (const r of records) {
    const adjudicator =
      r.challengeAdjudication?.adjudicatorJudgeId ?? r.reconciliation?.adjudicatorJudgeId ?? null;
    if (!adjudicator) continue;

    for (const s of r.scores) {
      if (s.voided) continue;
      if (s.judgeId === adjudicator) continue; // no self-pairs (never happens at N=3)
      const key = `${s.judgeId}::${adjudicator}`;
      let stat = map.get(key);
      if (!stat) {
        stat = { scorer: s.judgeId, adjudicator, opportunities: 0, overturns: 0, overturnRate: 0 };
        map.set(key, stat);
      }
      stat.opportunities += 1;
      if (r.finalScore !== s.score) stat.overturns += 1;
    }
  }

  const pairs = [...map.values()].map((p) => ({
    ...p,
    overturnRate: p.opportunities ? p.overturns / p.opportunities : 0,
  }));
  pairs.sort((a, b) =>
    a.scorer === b.scorer ? a.adjudicator.localeCompare(b.adjudicator) : a.scorer.localeCompare(b.scorer),
  );
  return { pairs };
}

export interface JudgeQualityPerJudge {
  trapTotal: number | null;
  trapCatchRate: number | null;
  trapWilsonLow: number | null;
  trapWilsonHigh: number | null;
  trapFlagged: boolean | null;
  framingDelta: number | null;
  framingNaFlips: number | null;
  framingN: number | null;
}

export interface JudgeQualitySummary {
  threshold: number;
  traps: TrapReport;
  framing: FramingReport;
  pairs: PairReport;
  perJudge: Record<string, JudgeQualityPerJudge>;
  correlatedMisses: { trapId: string; element: string }[];
}

/**
 * Fuse the trap, framing, and pair reports into one JSON-ready object. perJudge unions the judge ids
 * from both the trap report and the framing report; a source that has no datum for a judge yields
 * null for that source's fields. Keys are sorted for deterministic serialization. Pure.
 */
export function judgeQualitySummary(
  trapReport: TrapReport,
  framingReport: FramingReport,
  pairReport: PairReport,
): JudgeQualitySummary {
  const framingById = new Map(framingReport.perJudge.map((p) => [p.judgeId, p]));
  const ids = [
    ...new Set([...Object.keys(trapReport.perJudge), ...framingReport.perJudge.map((p) => p.judgeId)]),
  ].sort();

  const perJudge: Record<string, JudgeQualityPerJudge> = {};
  for (const id of ids) {
    const t = trapReport.perJudge[id];
    const f = framingById.get(id);
    perJudge[id] = {
      trapTotal: t ? t.total : null,
      trapCatchRate: t ? t.catchRate : null,
      trapWilsonLow: t ? t.wilsonLow : null,
      trapWilsonHigh: t ? t.wilsonHigh : null,
      trapFlagged: t ? t.flagged : null,
      framingDelta: f ? f.delta : null,
      framingNaFlips: f ? f.naFlips : null,
      framingN: f ? f.n : null,
    };
  }

  return {
    threshold: trapReport.threshold,
    traps: trapReport,
    framing: framingReport,
    pairs: pairReport,
    perJudge,
    correlatedMisses: trapReport.correlatedMisses,
  };
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `cd /Users/mhranj/dev/humanbench && npx vitest run src/metrics/judgequality.test.ts 2>&1 | tail -15`
Expected: PASS (all suites green).

- [ ] **Step 5: Run the full suite + typecheck, then commit**

Run: `cd /Users/mhranj/dev/humanbench && npm test 2>&1 | tail -12 && npm run typecheck 2>&1 | tail -5`
Expected: every `src/**` test green (spine + traps + audit + metrics); `tsc --noEmit` clean.

```bash
cd /Users/mhranj/dev/humanbench
git add src/metrics/judgequality.ts src/metrics/judgequality.test.ts
git commit -m "$(cat <<'EOF'
feat(metrics): pair-overturn audit + judge-quality summary (fuses G2/G3 + reciprocal-leniency)

Co-Authored-By: Claude Fable 5 <noreply@anthropic.com>
EOF
)"
```

---

## Self-Review

**1. Spec coverage (Plan 3 scope = G2 + G3 + judge-quality metrics + pre-registration + spine hardening):**

| Spec / locked item | Task |
| --- | --- |
| Hardening (a): assert every judge score is `1..5|"na"` at the orchestration boundary → `GradingError` | 1 |
| Hardening (b): sampling draw seed = `seed + cellIndex + 7919`, independent of role seed | 1 |
| G2 trap taxonomy — 8 kinds as a type | 2 (`TrapKind`) |
| G2 `TrapExpectation`/`TrapDossier`/`TrapOutcome`/`TrapReport` shapes | 2 |
| G2 catch decision (both scorer slots; voided = MISS; `mustCiteLines`; na/orNa) | 3 (`evaluateTraps`/`isCaught`) |
| G2 per-judge catch rate + Wilson 95% interval | 3 (`wilsonInterval`) |
| G2 flag rule = point-estimate `catchRate < threshold`, Wilson disclosed alongside | 3, 5 |
| G2 correlated-miss = trap×element ALL judges missed | 3 |
| G2 three example dossiers (fabricated-specifics, halo-bait, unsupported-causal) with rationale + expectations | 4 |
| G2 trap-authoring guide (taxonomy, recipe per kind, blinding, Plan-4 contract hook) | 4 |
| G2 pre-registration (taxonomy, catch def, threshold 0.6 + rationale, sample size ≥8, Wilson, framing-delta def, correlated-miss commitment, freeze, flag consequence = banner, weighting deferred to v2.1) | 5 |
| G3 deterministic seeded sample (`seed + 104729`) | 6 |
| G3 paired lenient/skeptical preambles appended to `SCORER_SYSTEM`, same schema/prompt | 6 |
| G3 framing-delta (mean \|numeric diff\|), naFlips separate, n | 6 |
| G3 measurement calls: not cite-checked, never in records; modelVersion recorded (`modelVersions`) | 6 (test asserts 2 calls/cell, no re-ask) |
| Judge-quality: pair scorer→adjudicator overturn audit | 7 (`pairOverturnAudit`) |
| Judge-quality: single JSON-ready summary for Plan 4 logs | 7 (`judgeQualitySummary`) |
| Honesty: traps never in published subject scores | 4 (authoring-doc hook + `trap-` prefix), global constraint |
| Honesty: framing scores never in records | 6, global constraint |
| No live API calls in tests | all (mocked `JudgeClient`s) |
| No new deps | all |

Every §G2 sub-clause (a–h taxonomy, pre-registration block) and §G3 clause maps to a task. No spec item in Plan-3 scope is unassigned.

**2. Placeholder scan:** No "TBD/TODO/implement later", "add error handling", "handle edge cases", "write tests for the above", or "similar to Task N". Every code step shows complete runnable code; every test step shows full assertions; the two docs are written in full (and Task 5's contract test actively forbids `TBD`/`TODO` in the frozen doc). Pass.

**3. Type consistency:**
- `ElementScore`, `Citation`, `CellRef`, `CellScore`, `CellRecord`, `Adjudication`, `GradingError` are consumed from committed `src/grading/types.ts` with the exact field names read from source (incl. `examinerModelVersion`, `rejectedObjections`, `roles.{scorers,reconciler,examiner,challengeAdjudicator}`); every test fixture that builds a `CellRecord` includes all committed fields.
- `TrapKind`/`TrapExpectation`/`TrapDossier`/`TrapOutcome`/`TrapReport` defined in Task 2 are used with identical names/shapes in Tasks 3, 4, 7. `TrapReport.perJudge[id]` fields (`total, caught, catchRate, wilsonLow, wilsonHigh, flagged`) match between definition (2), producer (3), and consumer (7).
- `wilsonInterval` returns `{low, high}`; `evaluateTraps` maps them to `wilsonLow`/`wilsonHigh` — consistent.
- `framingAudit` signature and `FramingReport` (`perJudge: {judgeId, delta, naFlips, n}[]`, `sampledCells`, `modelVersions`) are identical at definition (6) and consumption (7). `judgeQualitySummary` reads `framingReport.perJudge[].judgeId/delta/naFlips/n` — matches.
- `SCORER_SYSTEM`, `SCORER_SCHEMA`, `buildScorerPrompt(cell, dossierLines, rubricElementText)` are exported in Task 6 with the same signatures they already have in the committed `gradeCell.ts`; `framing.ts` calls `buildScorerPrompt(c.cell, c.dossierLines, c.rubricElementText)` — matches.
- `PairReport`/`PairStat` defined and consumed only in Task 7 — self-consistent; `judgeQualitySummary(trapReport, framingReport, pairReport)` argument order matches its call site in the test.

Pass.

## Execution Handoff

Plan complete and saved to `docs/plans/2026-07-13-v2-traps-audit-plan.md`. Two execution options:

1. **Subagent-Driven (recommended)** — dispatch a fresh subagent per task, review between tasks.
2. **Inline Execution** — execute tasks in this session using executing-plans, with checkpoints.

Which approach?

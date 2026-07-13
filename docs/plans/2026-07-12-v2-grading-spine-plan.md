# HumanBench v2 Grading Spine (G1 + G4 + sterile normalizer) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build the critical-grading spine — dual independent scoring, identity-blinded reconciliation of material disagreements, targeted adversarial challenge, and a code-level cite-check harness — as pure/orchestration modules under `src/grading/`, on top of the committed v2 foundation (judge clients + panel protocol).

**Architecture:** Six focused TypeScript ESM modules. Pure decision functions (`normalize`, `citecheck`, `rules`) carry no I/O and are trivially testable. `gradeCell` orchestrates them plus mocked `JudgeClient`s into a durable `CellRecord` audit object; `archive` persists records and a summary index. Every judge call is injected and mocked in tests — no live API calls anywhere.

**Tech Stack:** Node + TypeScript (ESM), vitest (scoped to `src/**` by the committed `vitest.config.ts`). Deps already installed; **no new deps** are added by this plan.

## Global Constraints

Copied from the spec (`docs/superpowers/specs/2026-07-12-humanbench-v2-design.md`) and the architect's locked decisions. Every task's requirements implicitly include these.

- **`"na"` is never rendered as `0` and never scored as `1` for absence.** A `1` is evidence of the opposite practice; insufficient evidence is `"na"` (rubric §1). Scores are `1 | 2 | 3 | 4 | 5 | "na"`.
- **Never hand-edit a judge response.** A malformed / cite-failing score is re-asked exactly once, then the cell is re-run — never edited (rubric §3.6; spec §G4). In this plan: a still-failing score is `voided`; both scorers voided ⇒ throw `GradingError` so the caller re-runs the cell.
- **`modelVersion` recorded on every judge call, always** — provenance is mandatory (O1). Every `CellScore` / `Adjudication` carries it.
- **No `Date.now()` / no wall-clock in library code.** `seed` and (where needed) dates are passed in by the caller.
- **Never a live API call in a test.** Inject and mock `JudgeClient`s.
- **Scoring judge prompts embed the FULL dossier text** (P3 discipline applies to grading too) — never a summary.
- **Identity blinding (G1):** all inter-role artifacts pass through the sterile normalizer before the next role sees them; role assignment is seeded-random per cell.
- **Deadpan register in any copy strings** — no winking, no hype.
- **Conventional commits, each ending with** `Co-Authored-By: Claude Fable 5 <noreply@anthropic.com>`. **Do not push.**

**Repo state at start:** `/Users/mhranj/dev/humanbench`, main tip `b111dd4`. `src/judges/*` and `src/panel/*` are committed (Layer 1 + O1). `vitest.config.ts` scopes `npm test` to `src/**/*.test.ts`. v1 imports are extensionless (`from "./types"`); follow that. Dossiers live at `data/dossiers/subject-NN.md` (numbered evidence lines); rubric at `rubric.md` (elements E1–E8, 1–5 anchored + `"na"`, na-mandatory rule).

**Deviations from the locked decisions (with reasons):**
1. **`CellScore` gains `voided: boolean`** — mandated by the locked module-5 decision ("add `voided: boolean` to CellScore — amend types in this plan"). Applied in Task 1 and consumed by `gradeCell` (Task 5) and `archive` (Task 6); the sterile normalizer (Task 2) drops it.
2. **`checkCitations` failure `reason` union includes `"no-citation"`** in addition to the locked `"no-such-line" | "quote-mismatch"`. The locked signature listed only the latter two, but the same decision also mandates "a score of 1–5 (not `"na"`) with zero citations fails with a synthetic failure reason `no-citation`". A third literal is the minimal consistent way to represent that mandated failure; the synthetic failure carries a synthetic citation `{ line: 0, quote: "" }`.
3. **`GradingError`** is defined in `src/grading/types.ts` (not a separate file) so both `gradeCell` and callers import it from the module that owns the grading vocabulary.
4. **Non-material, non-equal agreement (scores differ by exactly 1) resolves to the lower score.** The locked decisions specify reconciliation only for *material* disagreement (`|a−b| ≥ 2` or one-`na`); they do not name a rule for a 1-apart pair, which `isMaterialDisagreement` classifies as agreement. The lower score is chosen as the conservative anti-inflation tie-break, consistent with the rubric's subject-13 grade-inflation stance (rubric §4). Documented in `provisionalFromAgreement`.
5. **`challengeReason(final, agreed, sampled)`**: the decision computation keys off `final` and `sampled` exactly as the locked prose specifies; `agreed` is part of the locked signature and is recorded on the `CellRecord` (via `materialDisagreement`) for provenance. `tsconfig` `strict` does not enable `noUnusedParameters`, so the parameter compiles without a reference.

---

## File Structure

- `src/grading/types.ts` — shared interfaces + `ElementScore`, `GradingError` (Task 1).
- `src/grading/normalize.ts` — `sterilize` (Task 2).
- `src/grading/citecheck.ts` — `checkCitations` (G4 part 1) (Task 3).
- `src/grading/rules.ts` — `isMaterialDisagreement`, `challengeReason`, `assignRoles` (Task 4).
- `src/grading/gradeCell.ts` — `gradeCell` orchestration (Task 5).
- `src/grading/archive.ts` — `writeCellRecord`, `writeGradingIndex` (Task 6).

Each `*.ts` has a colocated `*.test.ts`.

**Out of scope (Plan 3):** G2 trap battery, G3 framing-sensitivity audit, G4 part 2 (non-author *semantic* cite verification beyond the objection cite-check already in G1's challenge), G5 evidence-mix transparency, O2 harvest, O3a rendered logs surface.

---

### Task 1: Grading types + `GradingError`

**Files:**
- Create: `/Users/mhranj/dev/humanbench/src/grading/types.ts`
- Test: `/Users/mhranj/dev/humanbench/src/grading/types.test.ts`

**Interfaces:**
- Consumes: nothing.
- Produces (later tasks rely on these exact names/types):
  - `type ElementScore = 1 | 2 | 3 | 4 | 5 | "na"`
  - `interface Citation { line: number; quote: string }`
  - `interface CellRef { subjectId: string; element: string }`
  - `interface CellScore { cell; score; citations; justification; judgeId; modelVersion; voided }`
  - `interface SterileScore { score; citations; justification }`
  - `interface Objection { kind; claim; citations }`
  - `interface Adjudication { rulings; finalScore; changed; adjudicatorJudgeId; modelVersion }`
  - `interface CellRecord { ... }` (full shape below)
  - `class GradingError extends Error`

- [ ] **Step 1: Write the failing test**

Create `/Users/mhranj/dev/humanbench/src/grading/types.test.ts`:

```ts
import { describe, it, expect } from "vitest";
import { GradingError } from "./types";
import type {
  ElementScore,
  Citation,
  CellRef,
  CellScore,
  SterileScore,
  Objection,
  Adjudication,
  CellRecord,
} from "./types";

describe("GradingError", () => {
  it("is an Error subclass with a stable name", () => {
    const e = new GradingError("both scores voided");
    expect(e).toBeInstanceOf(Error);
    expect(e.name).toBe("GradingError");
    expect(e.message).toBe("both scores voided");
  });
});

describe("type shapes compile and round-trip", () => {
  it("constructs a fully-populated CellRecord", () => {
    const cell: CellRef = { subjectId: "subject-01", element: "E1" };
    const cite: Citation = { line: 3, quote: "sentiment neuron" };
    const score: ElementScore = 4;
    const cs: CellScore = {
      cell,
      score,
      citations: [cite],
      justification: "L3 shows an original decomposition",
      judgeId: "claude",
      modelVersion: "claude-opus-4-8-20260101",
      voided: false,
    };
    const sterile: SterileScore = { score, citations: [cite], justification: cs.justification };
    const obj: Objection = { kind: "overcredit", claim: "stated, not observed", citations: [cite] };
    const adj: Adjudication = {
      rulings: [{ upheld: true, reason: "citation supports the anchor" }],
      finalScore: 3,
      changed: true,
      adjudicatorJudgeId: "gemini",
      modelVersion: "gemini-3.5-flash",
    };
    const record: CellRecord = {
      cell,
      scores: [cs, cs],
      materialDisagreement: false,
      reconciliation: null,
      challenged: true,
      challengeReason: "high-score",
      objections: [obj],
      examinerJudgeId: "gpt",
      challengeAdjudication: adj,
      finalScore: 3,
      roles: { scorers: ["claude", "gpt"], reconciler: null, examiner: "gpt", challengeAdjudicator: "gemini" },
      seed: 5,
    };
    expect(record.finalScore).toBe(3);
    expect(record.scores).toHaveLength(2);
    expect(sterile.score).toBe(4);
    expect((record.objections ?? [])[0].kind).toBe("overcredit");
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `cd /Users/mhranj/dev/humanbench && npx vitest run src/grading/types.test.ts 2>&1 | tail -15`
Expected: FAIL — cannot resolve `./types` (module does not exist).

- [ ] **Step 3: Write minimal implementation**

Create `/Users/mhranj/dev/humanbench/src/grading/types.ts`:

```ts
export type ElementScore = 1 | 2 | 3 | 4 | 5 | "na";

export interface Citation {
  line: number;
  quote: string;
}

export interface CellRef {
  subjectId: string;
  element: string; // "E1".."E8"
}

export interface CellScore {
  cell: CellRef;
  score: ElementScore;
  citations: Citation[];
  justification: string;
  judgeId: string;
  modelVersion: string;
  voided: boolean; // set true when the score still fails cite-check after its one re-ask (Task 5)
}

/** Identity-stripped view (G1 blinding). No judgeId / modelVersion / cell / voided. */
export interface SterileScore {
  score: ElementScore;
  citations: Citation[];
  justification: string;
}

export interface Objection {
  kind: "overcredit" | "miscite" | "na-dodge" | "absence-as-1";
  claim: string;
  citations: Citation[];
}

export interface Adjudication {
  rulings: { upheld: boolean; reason: string }[];
  finalScore: ElementScore;
  changed: boolean;
  adjudicatorJudgeId: string;
  modelVersion: string;
}

export interface CellRecord {
  cell: CellRef;
  scores: [CellScore, CellScore];
  materialDisagreement: boolean;
  reconciliation: Adjudication | null; // present iff materialDisagreement
  challenged: boolean;
  challengeReason: "high-score" | "agreed-na" | "sampled" | null;
  objections: Objection[] | null;
  examinerJudgeId: string | null;
  challengeAdjudication: Adjudication | null;
  finalScore: ElementScore;
  roles: {
    scorers: [string, string];
    reconciler: string | null;
    examiner: string | null;
    challengeAdjudicator: string | null;
  };
  seed: number;
}

/** Thrown when a cell cannot produce a valid score (both scorers voided). Caller re-runs the cell. */
export class GradingError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "GradingError";
  }
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `cd /Users/mhranj/dev/humanbench && npx vitest run src/grading/types.test.ts 2>&1 | tail -15`
Expected: PASS (2 tests across 2 suites).

- [ ] **Step 5: Commit**

```bash
cd /Users/mhranj/dev/humanbench
git add src/grading/types.ts src/grading/types.test.ts
git commit -m "$(cat <<'EOF'
feat(grading): CellScore/CellRecord types + GradingError (voided amendment)

Co-Authored-By: Claude Fable 5 <noreply@anthropic.com>
EOF
)"
```

---

### Task 2: Sterile normalizer (`sterilize`) — G1 blinding

**Files:**
- Create: `/Users/mhranj/dev/humanbench/src/grading/normalize.ts`
- Test: `/Users/mhranj/dev/humanbench/src/grading/normalize.test.ts`

**Interfaces:**
- Consumes: `CellScore`, `SterileScore`, `Citation` (Task 1).
- Produces: `sterilize(score: CellScore): SterileScore` — pure. Drops `judgeId` / `modelVersion` / `cell` / `voided`; passes through `score` / `citations` / `justification`, re-serialized in a fixed key order (`score`, then `citations` as `{ line, quote }`, then `justification`), so no stylistic/identity marker survives into the object a downstream role sees.

- [ ] **Step 1: Write the failing test**

Create `/Users/mhranj/dev/humanbench/src/grading/normalize.test.ts`:

```ts
import { describe, it, expect } from "vitest";
import { sterilize } from "./normalize";
import type { CellScore } from "./types";

const cs: CellScore = {
  cell: { subjectId: "subject-07", element: "E4" },
  score: 5,
  citations: [{ line: 3, quote: "vintage LMs enable unique generalization tests" }],
  justification: "L3: bespoke feedback harness",
  judgeId: "claude",
  modelVersion: "claude-opus-4-8-20260101",
  voided: false,
};

describe("sterilize", () => {
  it("strips identity fields (judgeId, modelVersion, cell, voided)", () => {
    const out = sterilize(cs) as Record<string, unknown>;
    expect("judgeId" in out).toBe(false);
    expect("modelVersion" in out).toBe(false);
    expect("cell" in out).toBe(false);
    expect("voided" in out).toBe(false);
  });

  it("passes through score, citations, and justification", () => {
    const out = sterilize(cs);
    expect(out.score).toBe(5);
    expect(out.citations).toEqual([{ line: 3, quote: "vintage LMs enable unique generalization tests" }]);
    expect(out.justification).toBe("L3: bespoke feedback harness");
  });

  it("re-serializes in a fixed key order (score, citations, justification)", () => {
    const out = sterilize(cs);
    expect(Object.keys(out)).toEqual(["score", "citations", "justification"]);
    expect(Object.keys(out.citations[0])).toEqual(["line", "quote"]);
  });

  it("does not mutate or alias the input citations", () => {
    const out = sterilize(cs);
    expect(out.citations).not.toBe(cs.citations);
    expect(out.citations[0]).not.toBe(cs.citations[0]);
  });

  it("preserves an \"na\" score", () => {
    const na = { ...cs, score: "na" as const, citations: [] };
    expect(sterilize(na)).toEqual({ score: "na", citations: [], justification: cs.justification });
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `cd /Users/mhranj/dev/humanbench && npx vitest run src/grading/normalize.test.ts 2>&1 | tail -15`
Expected: FAIL — cannot resolve `./normalize`.

- [ ] **Step 3: Write minimal implementation**

Create `/Users/mhranj/dev/humanbench/src/grading/normalize.ts`:

```ts
import type { CellScore, SterileScore } from "./types";

/**
 * G1 identity blinding: reduce a CellScore to the sterile fields a downstream role
 * (reconciler / examiner / challenge adjudicator) may see. judgeId, modelVersion, cell,
 * and voided are dropped; score / citations / justification are re-serialized in a fixed
 * key order so no stylistic marker leaks. Pure; returns fresh objects.
 */
export function sterilize(score: CellScore): SterileScore {
  return {
    score: score.score,
    citations: score.citations.map((c) => ({ line: c.line, quote: c.quote })),
    justification: score.justification,
  };
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `cd /Users/mhranj/dev/humanbench && npx vitest run src/grading/normalize.test.ts 2>&1 | tail -15`
Expected: PASS (5 tests).

- [ ] **Step 5: Commit**

```bash
cd /Users/mhranj/dev/humanbench
git add src/grading/normalize.ts src/grading/normalize.test.ts
git commit -m "$(cat <<'EOF'
feat(grading): sterile normalizer strips identity for G1 blinding

Co-Authored-By: Claude Fable 5 <noreply@anthropic.com>
EOF
)"
```

---

### Task 3: Cite-check harness (`checkCitations`) — G4 part 1

**Files:**
- Create: `/Users/mhranj/dev/humanbench/src/grading/citecheck.ts`
- Test: `/Users/mhranj/dev/humanbench/src/grading/citecheck.test.ts`

**Interfaces:**
- Consumes: `CellScore`, `Citation` (Task 1).
- Produces:
  - `interface CiteFailure { citation: Citation; reason: "no-such-line" | "quote-mismatch" | "no-citation" }`
  - `interface CiteCheckResult { ok: boolean; failures: CiteFailure[] }`
  - `checkCitations(score: CellScore, dossierLines: string[]): CiteCheckResult` — pure. A citation passes iff its 1-indexed `line` exists in `dossierLines` (`1 ≤ line ≤ length`) and its whitespace-normalized `quote` is a substring of that line's whitespace-normalized text. A numeric score (`1–5`) with zero citations fails with a single synthetic `no-citation` failure (synthetic citation `{ line: 0, quote: "" }`). An `"na"` score with zero citations passes; any citations present on an `"na"` score are still checked.

- [ ] **Step 1: Write the failing test**

Create `/Users/mhranj/dev/humanbench/src/grading/citecheck.test.ts`:

```ts
import { describe, it, expect } from "vitest";
import { checkCitations } from "./citecheck";
import type { CellScore, ElementScore } from "./types";

const dossier = [
  "1. (OBSERVED, H) [E1] dropped out in 2014 to build a startup.",
  "2. (OBSERVED, H) [E1] the   network   produced a sentiment neuron on its own.",
];

function score(s: ElementScore, citations: { line: number; quote: string }[]): CellScore {
  return {
    cell: { subjectId: "subject-01", element: "E1" },
    score: s,
    citations,
    justification: "j",
    judgeId: "claude",
    modelVersion: "m",
    voided: false,
  };
}

describe("checkCitations", () => {
  it("passes a citation whose quote is a substring of an existing line", () => {
    const res = checkCitations(score(4, [{ line: 1, quote: "dropped out in 2014" }]), dossier);
    expect(res.ok).toBe(true);
    expect(res.failures).toEqual([]);
  });

  it("normalizes whitespace on both sides before the substring check", () => {
    const res = checkCitations(score(3, [{ line: 2, quote: "the network produced a sentiment neuron" }]), dossier);
    expect(res.ok).toBe(true);
  });

  it("fails a line number outside the dossier with no-such-line", () => {
    const res = checkCitations(score(4, [{ line: 9, quote: "anything" }]), dossier);
    expect(res.ok).toBe(false);
    expect(res.failures[0].reason).toBe("no-such-line");
  });

  it("fails line < 1 with no-such-line", () => {
    const res = checkCitations(score(4, [{ line: 0, quote: "x" }]), dossier);
    expect(res.failures[0].reason).toBe("no-such-line");
  });

  it("fails a quote that is not on the cited line with quote-mismatch", () => {
    const res = checkCitations(score(4, [{ line: 1, quote: "sentiment neuron" }]), dossier);
    expect(res.ok).toBe(false);
    expect(res.failures[0].reason).toBe("quote-mismatch");
  });

  it("fails a numeric score with zero citations with a synthetic no-citation failure", () => {
    const res = checkCitations(score(2, []), dossier);
    expect(res.ok).toBe(false);
    expect(res.failures).toHaveLength(1);
    expect(res.failures[0].reason).toBe("no-citation");
    expect(res.failures[0].citation).toEqual({ line: 0, quote: "" });
  });

  it("passes an \"na\" score with zero citations", () => {
    const res = checkCitations(score("na", []), dossier);
    expect(res.ok).toBe(true);
    expect(res.failures).toEqual([]);
  });

  it("still checks citations present on an \"na\" score", () => {
    const res = checkCitations(score("na", [{ line: 9, quote: "x" }]), dossier);
    expect(res.ok).toBe(false);
    expect(res.failures[0].reason).toBe("no-such-line");
  });

  it("reports every failing citation", () => {
    const res = checkCitations(
      score(5, [
        { line: 9, quote: "x" },
        { line: 1, quote: "not present here" },
      ]),
      dossier,
    );
    expect(res.failures.map((f) => f.reason)).toEqual(["no-such-line", "quote-mismatch"]);
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `cd /Users/mhranj/dev/humanbench && npx vitest run src/grading/citecheck.test.ts 2>&1 | tail -15`
Expected: FAIL — cannot resolve `./citecheck`.

- [ ] **Step 3: Write minimal implementation**

Create `/Users/mhranj/dev/humanbench/src/grading/citecheck.ts`:

```ts
import type { CellScore, Citation } from "./types";

export interface CiteFailure {
  citation: Citation;
  reason: "no-such-line" | "quote-mismatch" | "no-citation";
}
export interface CiteCheckResult {
  ok: boolean;
  failures: CiteFailure[];
}

const normalizeWs = (s: string): string => s.replace(/\s+/g, " ").trim();

/**
 * G4 part 1 — code-level cite check. Pure.
 * - line must be a 1-indexed line that exists in dossierLines.
 * - quote (whitespace-normalized) must be a substring of that line (whitespace-normalized).
 * - a numeric score with zero citations fails with a synthetic "no-citation" failure.
 * - an "na" score with zero citations passes; any citations present are still checked.
 */
export function checkCitations(score: CellScore, dossierLines: string[]): CiteCheckResult {
  const failures: CiteFailure[] = [];

  if (score.score !== "na" && score.citations.length === 0) {
    failures.push({ citation: { line: 0, quote: "" }, reason: "no-citation" });
    return { ok: false, failures };
  }

  for (const citation of score.citations) {
    if (citation.line < 1 || citation.line > dossierLines.length) {
      failures.push({ citation, reason: "no-such-line" });
      continue;
    }
    const lineText = normalizeWs(dossierLines[citation.line - 1]);
    if (!lineText.includes(normalizeWs(citation.quote))) {
      failures.push({ citation, reason: "quote-mismatch" });
    }
  }

  return { ok: failures.length === 0, failures };
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `cd /Users/mhranj/dev/humanbench && npx vitest run src/grading/citecheck.test.ts 2>&1 | tail -15`
Expected: PASS (9 tests).

- [ ] **Step 5: Commit**

```bash
cd /Users/mhranj/dev/humanbench
git add src/grading/citecheck.ts src/grading/citecheck.test.ts
git commit -m "$(cat <<'EOF'
feat(grading): code-level cite-check harness (G4 part 1)

Co-Authored-By: Claude Fable 5 <noreply@anthropic.com>
EOF
)"
```

---

### Task 4: Pure decision rules (`isMaterialDisagreement`, `challengeReason`, `assignRoles`)

**Files:**
- Create: `/Users/mhranj/dev/humanbench/src/grading/rules.ts`
- Test: `/Users/mhranj/dev/humanbench/src/grading/rules.test.ts`

**Interfaces:**
- Consumes: `ElementScore` (Task 1); `seededShuffle` from `../panel/protocol` (committed).
- Produces:
  - `isMaterialDisagreement(a: ElementScore, b: ElementScore): boolean` — true iff both numeric and `|a−b| ≥ 2`, **or** exactly one is `"na"`. Both `"na"` ⇒ false (agreement).
  - `type ChallengeReason = "high-score" | "agreed-na" | "sampled"`
  - `challengeReason(final: ElementScore, agreed: boolean, sampled: boolean): ChallengeReason | null` — `"high-score"` if `final` is `4` or `5`; else `"agreed-na"` if `final` is `"na"`; else `"sampled"` if `sampled`; else `null`.
  - `interface RoleAssignment { scorers: [string, string]; reconciler: string; examiner: string; challengeAdjudicator: string }`
  - `assignRoles(judgeIds: string[], cellIndex: number, seed: number): RoleAssignment` — `seededShuffle(judgeIds, seed + cellIndex)`; first two = scorers, third = reconciler AND examiner AND challengeAdjudicator. Throws if `< 3` judges.

**Three-model reality (documented, not branched):** with exactly three judges the third shuffled judge fills all of reconciler/examiner/challengeAdjudicator — G1 blinding is disclosed as best-effort for N=3 (spec §G1). With N>3 judges those roles would split across distinct judges; that split is a future extension and is intentionally **not** branched here.

- [ ] **Step 1: Write the failing test**

Create `/Users/mhranj/dev/humanbench/src/grading/rules.test.ts`:

```ts
import { describe, it, expect } from "vitest";
import { isMaterialDisagreement, challengeReason, assignRoles } from "./rules";
import { seededShuffle } from "../panel/protocol";

describe("isMaterialDisagreement", () => {
  it("is false for equal scores", () => {
    expect(isMaterialDisagreement(3, 3)).toBe(false);
  });
  it("is false for a 1-apart pair", () => {
    expect(isMaterialDisagreement(3, 4)).toBe(false);
  });
  it("is true for a >=2-apart pair", () => {
    expect(isMaterialDisagreement(2, 4)).toBe(true);
    expect(isMaterialDisagreement(5, 1)).toBe(true);
  });
  it("is true when exactly one side is na", () => {
    expect(isMaterialDisagreement("na", 3)).toBe(true);
    expect(isMaterialDisagreement(3, "na")).toBe(true);
  });
  it("is false when both sides are na", () => {
    expect(isMaterialDisagreement("na", "na")).toBe(false);
  });
});

describe("challengeReason", () => {
  it("returns high-score for a final of 4 or 5", () => {
    expect(challengeReason(4, true, false)).toBe("high-score");
    expect(challengeReason(5, false, false)).toBe("high-score");
  });
  it("returns agreed-na for a final of na", () => {
    expect(challengeReason("na", true, false)).toBe("agreed-na");
  });
  it("returns sampled when sampled and not high/na", () => {
    expect(challengeReason(3, true, true)).toBe("sampled");
  });
  it("returns null for a mid score that was not sampled", () => {
    expect(challengeReason(2, true, false)).toBeNull();
    expect(challengeReason(3, false, false)).toBeNull();
  });
});

describe("assignRoles", () => {
  const ids = ["claude", "gpt", "gemini"];

  it("assigns two scorers and the third judge to all adjudication roles", () => {
    const shuffled = seededShuffle(ids, 5 + 2);
    const roles = assignRoles(ids, 2, 5);
    expect(roles.scorers).toEqual([shuffled[0], shuffled[1]]);
    expect(roles.reconciler).toBe(shuffled[2]);
    expect(roles.examiner).toBe(shuffled[2]);
    expect(roles.challengeAdjudicator).toBe(shuffled[2]);
  });

  it("is deterministic for a given (seed, cellIndex)", () => {
    expect(assignRoles(ids, 2, 5)).toEqual(assignRoles(ids, 2, 5));
  });

  it("varies the assignment across cellIndex", () => {
    const a = assignRoles(ids, 0, 5);
    const b = assignRoles(ids, 1, 5);
    // At least one role differs across adjacent cells (seeded rotation).
    expect(JSON.stringify(a)).not.toBe(JSON.stringify(b));
  });

  it("throws with fewer than 3 judges", () => {
    expect(() => assignRoles(["claude", "gpt"], 0, 5)).toThrow(/3 judges/);
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `cd /Users/mhranj/dev/humanbench && npx vitest run src/grading/rules.test.ts 2>&1 | tail -15`
Expected: FAIL — cannot resolve `./rules`.

> Note: the `varies the assignment across cellIndex` assertion relies on the committed `seededShuffle` producing different orders for seeds `5` and `6` on a 3-element array. If, for these exact seeds, the shuffle happens to coincide, adjust the `cellIndex` values in that one test (e.g. `0` and `2`) until the two assignments differ — the production code is unchanged.

- [ ] **Step 3: Write minimal implementation**

Create `/Users/mhranj/dev/humanbench/src/grading/rules.ts`:

```ts
import { seededShuffle } from "../panel/protocol";
import type { ElementScore } from "./types";

/** Material iff both numeric and |a-b| >= 2, or exactly one side is "na". Both "na" => agreement. */
export function isMaterialDisagreement(a: ElementScore, b: ElementScore): boolean {
  const aNa = a === "na";
  const bNa = b === "na";
  if (aNa && bNa) return false;
  if (aNa || bNa) return true;
  return Math.abs(a - b) >= 2;
}

export type ChallengeReason = "high-score" | "agreed-na" | "sampled";

/**
 * Challenge decision. The reason keys off `final` and `sampled` per the locked rule;
 * `agreed` is part of the locked signature and is recorded on the CellRecord (via
 * materialDisagreement) for provenance, not re-derived here.
 */
export function challengeReason(
  final: ElementScore,
  agreed: boolean,
  sampled: boolean,
): ChallengeReason | null {
  if (final === 4 || final === 5) return "high-score";
  if (final === "na") return "agreed-na";
  if (sampled) return "sampled";
  return null;
}

export interface RoleAssignment {
  scorers: [string, string];
  reconciler: string;
  examiner: string;
  challengeAdjudicator: string;
}

/**
 * Seeded-random per-cell role assignment (G1). First two shuffled judges score independently;
 * the third fills reconciler + examiner + challengeAdjudicator. With exactly three judges these
 * three adjudication roles collapse onto one judge — G1 blinding is disclosed as best-effort for
 * N=3. With N>3 the roles would split across distinct judges (future extension, not branched here).
 */
export function assignRoles(judgeIds: string[], cellIndex: number, seed: number): RoleAssignment {
  if (judgeIds.length < 3) {
    throw new Error("assignRoles requires >= 3 judges");
  }
  const shuffled = seededShuffle(judgeIds, seed + cellIndex);
  return {
    scorers: [shuffled[0], shuffled[1]],
    reconciler: shuffled[2],
    examiner: shuffled[2],
    challengeAdjudicator: shuffled[2],
  };
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `cd /Users/mhranj/dev/humanbench && npx vitest run src/grading/rules.test.ts 2>&1 | tail -15`
Expected: PASS (13 tests across 3 suites).

- [ ] **Step 5: Commit**

```bash
cd /Users/mhranj/dev/humanbench
git add src/grading/rules.ts src/grading/rules.test.ts
git commit -m "$(cat <<'EOF'
feat(grading): pure rules — material disagreement, challenge reason, seeded role assignment

Co-Authored-By: Claude Fable 5 <noreply@anthropic.com>
EOF
)"
```

---

### Task 5: `gradeCell` orchestration (the spine)

**Files:**
- Create: `/Users/mhranj/dev/humanbench/src/grading/gradeCell.ts`
- Test: `/Users/mhranj/dev/humanbench/src/grading/gradeCell.test.ts`

**Interfaces:**
- Consumes: `JudgeClient` (`../judges/types`); `ANTI_OBEDIENCE_CLAUSE`, `CONFABULATION_GUARD`, `seededShuffle` (`../panel/protocol`); `sterilize` (Task 2); `checkCitations` (Task 3); `isMaterialDisagreement`, `challengeReason`, `assignRoles` (Task 4); `GradingError` and all grading types (Task 1).
- Produces:
  - `interface GradeCellOptions { cell: CellRef; dossierLines: string[]; judges: JudgeClient[]; cellIndex: number; seed: number; sampleRate: number; rubricElementText: string }`
  - `gradeCell(opts: GradeCellOptions): Promise<CellRecord>`

**Orchestration contract (each with a test below):**
1. `assignRoles` picks two scorers and the third judge for adjudication roles.
2. Both scorers are called **independently in parallel** (`Promise.all`), each with a system prompt of `ANTI_OBEDIENCE_CLAUSE + CONFABULATION_GUARD + rubric judge rules`, a user prompt embedding the **full** numbered dossier + `rubricElementText`, and the scorer schema `{score, citations, justification}`.
3. Each score is cite-checked (Task 3); a failing score is re-asked **once** with the failure list prepended, then re-checked. Still failing ⇒ `voided: true`. Both voided ⇒ throw `GradingError`. Exactly one voided ⇒ the other valid score stands as `finalScore` with no reconcile/challenge.
4. Both valid: sterilize both before any cross-judge exposure. Material disagreement ⇒ reconciler adjudicates from an evidence table of the two sterile scores + dossier; its `finalScore` governs. Non-material ⇒ the agreed score governs (1-apart pairs resolve to the lower score).
5. Challenge decision via `challengeReason`. If challenged, the examiner (sees the sterile winning score + dossier, briefed to attack with the four `Objection` kinds, citations required) produces objections; objections whose citations fail `checkCitations` are dropped (quote-mining guard); the challenge adjudicator rules and sets `finalScore`.
6. `sampled = seededShuffle(range(0..99), seed + cellIndex)[0] < sampleRate * 100`.
7. Every judge call records `modelVersion`; the returned `CellRecord` is the durable audit object.

- [ ] **Step 1: Write the failing test**

Create `/Users/mhranj/dev/humanbench/src/grading/gradeCell.test.ts`:

```ts
import { describe, it, expect, vi } from "vitest";
import { gradeCell } from "./gradeCell";
import { assignRoles } from "./rules";
import { GradingError } from "./types";
import type { JudgeClient } from "../judges/types";
import type { Citation, ElementScore, Objection } from "./types";

const DOSSIER = [
  "1. (OBSERVED, H) [E1] built the model and shipped a reference implementation.",
  "2. (STATED, L) [E1] claims deep expertise with no artifact.",
];
const RUBRIC = "E1 KnowledgeBench: layered knowledge with a personal frontier layer.";

// Cite-check-safe default citation: empty quote is a substring of any line; line 1 always exists.
const OK_CITE: Citation = { line: 1, quote: "" };

interface Script {
  score?: ElementScore;
  citations?: Citation[];
  citationsFirst?: Citation[]; // if set, returned on the FIRST scoring call, then `citations` on the re-ask
  reconcileFinal?: ElementScore;
  objections?: Objection[];
  challengeFinal?: ElementScore;
}

function mockJudge(id: string, model: string, s: Script): JudgeClient {
  let scoreCalls = 0;
  return {
    id,
    model,
    call: vi.fn(async (opts) => {
      const p = opts.prompt;
      let json: unknown;
      if (p.includes("SCORING TASK")) {
        scoreCalls += 1;
        const citations = s.citationsFirst && scoreCalls === 1 ? s.citationsFirst : s.citations ?? [OK_CITE];
        json = { score: s.score ?? 3, citations, justification: "j" };
      } else if (p.includes("EXAMINATION TASK")) {
        json = { objections: s.objections ?? [] };
      } else if (p.includes("RECONCILIATION TASK")) {
        json = { rulings: [{ upheld: true, reason: "reconciled" }], finalScore: s.reconcileFinal ?? 3 };
      } else if (p.includes("CHALLENGE ADJUDICATION TASK")) {
        json = { rulings: [{ upheld: false, reason: "ruled" }], finalScore: s.challengeFinal ?? s.score ?? 3 };
      } else {
        throw new Error("mockJudge: unexpected prompt");
      }
      return { json, modelVersion: model, raw: {} };
    }),
  };
}

const base = (judges: JudgeClient[], over: Partial<Parameters<typeof gradeCell>[0]> = {}) => ({
  cell: { subjectId: "subject-01", element: "E1" },
  dossierLines: DOSSIER,
  judges,
  cellIndex: 2,
  seed: 5,
  sampleRate: 0,
  rubricElementText: RUBRIC,
  ...over,
});

describe("gradeCell — scoring & prompts", () => {
  it("calls both scorers with the full dossier embedded (P3)", async () => {
    const judges = [mockJudge("claude", "cm", { score: 3 }), mockJudge("gpt", "gm", { score: 3 }), mockJudge("gemini", "gem", { score: 3 })];
    await gradeCell(base(judges));
    const anyScorerPrompt = (judges[0].call as any).mock.calls
      .concat((judges[1].call as any).mock.calls, (judges[2].call as any).mock.calls)
      .map((c: any[]) => c[0].prompt)
      .find((p: string) => p.includes("SCORING TASK"));
    expect(anyScorerPrompt).toContain("dropped out"); // FULL dossier text, not a summary
    expect(anyScorerPrompt).toContain(DOSSIER[1]);
    expect(anyScorerPrompt).toContain(RUBRIC);
  });
});

describe("gradeCell — agreement path", () => {
  it("agrees at a mid score, does not challenge when unsampled, records both scores", async () => {
    const judges = [mockJudge("claude", "cm", { score: 3 }), mockJudge("gpt", "gm", { score: 3 }), mockJudge("gemini", "gem", { score: 3 })];
    const rec = await gradeCell(base(judges));
    expect(rec.materialDisagreement).toBe(false);
    expect(rec.reconciliation).toBeNull();
    expect(rec.challenged).toBe(false);
    expect(rec.challengeReason).toBeNull();
    expect(rec.finalScore).toBe(3);
    expect(rec.scores).toHaveLength(2);
    expect(rec.scores.every((s) => s.voided === false)).toBe(true);
  });

  it("resolves a 1-apart agreement to the lower score", async () => {
    // Force a known scorer pair via seed so the two scorers differ by exactly 1.
    const ids = ["claude", "gpt", "gemini"];
    const seed = 5;
    const cellIndex = 2;
    const roles = assignRoles(ids, cellIndex, seed);
    const scripts: Record<string, Script> = {
      [roles.scorers[0]]: { score: 4 },
      [roles.scorers[1]]: { score: 3 },
      [roles.reconciler]: { score: 3 },
    };
    const judges = ids.map((id) => mockJudge(id, id + "-v", scripts[id]));
    const rec = await gradeCell(base(judges, { seed, cellIndex, sampleRate: 0 }));
    expect(rec.materialDisagreement).toBe(false);
    expect(rec.finalScore).toBe(3);
  });
});

describe("gradeCell — high-score challenge", () => {
  it("challenges an agreed 5, runs the examiner, and applies the adjudicated final", async () => {
    const judges = [
      mockJudge("claude", "cm", { score: 5, challengeFinal: 4 }),
      mockJudge("gpt", "gm", { score: 5, challengeFinal: 4 }),
      mockJudge("gemini", "gem", { score: 5, challengeFinal: 4, objections: [{ kind: "overcredit", claim: "stated only", citations: [{ line: 2, quote: "claims deep expertise" }] }] }),
    ];
    const rec = await gradeCell(base(judges));
    expect(rec.challenged).toBe(true);
    expect(rec.challengeReason).toBe("high-score");
    expect(rec.examinerJudgeId).not.toBeNull();
    expect(rec.challengeAdjudication).not.toBeNull();
    expect(rec.challengeAdjudication?.changed).toBe(true);
    expect(rec.finalScore).toBe(4);
  });

  it("drops examiner objections whose citations fail cite-check (quote-mining guard)", async () => {
    const ids = ["claude", "gpt", "gemini"];
    const seed = 5;
    const cellIndex = 2;
    const roles = assignRoles(ids, cellIndex, seed);
    const badObjection: Objection = { kind: "miscite", claim: "made up", citations: [{ line: 99, quote: "not in dossier" }] };
    const scripts: Record<string, Script> = {
      [roles.scorers[0]]: { score: 5, challengeFinal: 5 },
      [roles.scorers[1]]: { score: 5, challengeFinal: 5 },
      [roles.examiner]: { score: 5, challengeFinal: 5, objections: [badObjection] },
    };
    const judges = ids.map((id) => mockJudge(id, id + "-v", scripts[id]));
    const rec = await gradeCell(base(judges, { seed, cellIndex }));
    expect(rec.objections).toEqual([]); // the fabricated-citation objection was filtered out
  });
});

describe("gradeCell — material disagreement", () => {
  it("reconciles a >=2-apart pair and the reconciler final governs", async () => {
    // Scores 1/3/5 make every pair material regardless of which two are scorers;
    // reconciler returns 3 (mid, unsampled -> no challenge).
    const judges = [
      mockJudge("claude", "cm", { score: 1, reconcileFinal: 3 }),
      mockJudge("gpt", "gm", { score: 3, reconcileFinal: 3 }),
      mockJudge("gemini", "gem", { score: 5, reconcileFinal: 3 }),
    ];
    const rec = await gradeCell(base(judges, { sampleRate: 0 }));
    expect(rec.materialDisagreement).toBe(true);
    expect(rec.reconciliation).not.toBeNull();
    expect(rec.reconciliation?.adjudicatorJudgeId).toBe(rec.roles.reconciler);
    expect(rec.finalScore).toBe(3);
    expect(rec.challenged).toBe(false);
  });
});

describe("gradeCell — cite-check re-ask and voiding", () => {
  it("re-asks a scorer once on a cite failure, then accepts the corrected score", async () => {
    const bad: Citation[] = [{ line: 99, quote: "nope" }];
    const good: Citation[] = [{ line: 1, quote: "built the model" }];
    const judges = [
      mockJudge("claude", "cm", { score: 3, citationsFirst: bad, citations: good }),
      mockJudge("gpt", "gm", { score: 3, citationsFirst: bad, citations: good }),
      mockJudge("gemini", "gem", { score: 3, citationsFirst: bad, citations: good }),
    ];
    const rec = await gradeCell(base(judges));
    expect(rec.scores.every((s) => s.voided === false)).toBe(true);
    expect(rec.finalScore).toBe(3);
    // Each scorer was called twice (initial + one re-ask); the re-ask carried a CORRECTION line.
    const scorerIds = new Set(rec.roles.scorers);
    for (const j of judges) {
      if (!scorerIds.has(j.id)) continue;
      const scoringCalls = (j.call as any).mock.calls.filter((c: any[]) => c[0].prompt.includes("SCORING TASK"));
      expect(scoringCalls).toHaveLength(2);
      expect(scoringCalls[1][0].prompt).toMatch(/CORRECTION/);
    }
  });

  it("throws GradingError when both scorers stay voided after the re-ask", async () => {
    const bad: Citation[] = [{ line: 99, quote: "nope" }];
    const judges = [
      mockJudge("claude", "cm", { score: 3, citations: bad }),
      mockJudge("gpt", "gm", { score: 3, citations: bad }),
      mockJudge("gemini", "gem", { score: 3, citations: bad }),
    ];
    await expect(gradeCell(base(judges))).rejects.toBeInstanceOf(GradingError);
  });

  it("stands the valid score when exactly one scorer is voided", async () => {
    const ids = ["claude", "gpt", "gemini"];
    const seed = 5;
    const cellIndex = 2;
    const roles = assignRoles(ids, cellIndex, seed);
    const bad: Citation[] = [{ line: 99, quote: "nope" }];
    const scripts: Record<string, Script> = {
      [roles.scorers[0]]: { score: 3, citations: bad }, // stays voided
      [roles.scorers[1]]: { score: 4, citations: [{ line: 1, quote: "built the model" }] },
      [roles.reconciler]: { score: 3 },
    };
    const judges = ids.map((id) => mockJudge(id, id + "-v", scripts[id]));
    const rec = await gradeCell(base(judges, { seed, cellIndex }));
    expect(rec.finalScore).toBe(4);
    expect(rec.materialDisagreement).toBe(false);
    expect(rec.reconciliation).toBeNull();
    expect(rec.challenged).toBe(false);
    const voided = rec.scores.filter((s) => s.voided);
    expect(voided).toHaveLength(1);
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `cd /Users/mhranj/dev/humanbench && npx vitest run src/grading/gradeCell.test.ts 2>&1 | tail -15`
Expected: FAIL — cannot resolve `./gradeCell`.

- [ ] **Step 3: Write minimal implementation**

Create `/Users/mhranj/dev/humanbench/src/grading/gradeCell.ts`:

```ts
import type { JudgeClient } from "../judges/types";
import { ANTI_OBEDIENCE_CLAUSE, CONFABULATION_GUARD, seededShuffle } from "../panel/protocol";
import { sterilize } from "./normalize";
import { checkCitations } from "./citecheck";
import { isMaterialDisagreement, challengeReason, assignRoles } from "./rules";
import {
  GradingError,
  type Adjudication,
  type CellRecord,
  type CellRef,
  type CellScore,
  type Citation,
  type ElementScore,
  type Objection,
  type SterileScore,
} from "./types";
import type { CiteFailure } from "./citecheck";

export interface GradeCellOptions {
  cell: CellRef;
  dossierLines: string[];
  judges: JudgeClient[];
  cellIndex: number;
  seed: number;
  sampleRate: number;
  rubricElementText: string;
}

interface ScorerJson {
  score: ElementScore;
  citations: Citation[];
  justification: string;
}
interface AdjudicatorJson {
  rulings: { upheld: boolean; reason: string }[];
  finalScore: ElementScore;
}
interface ExaminerJson {
  objections: Objection[];
}

const RUBRIC_JUDGE_RULES = [
  "Score only from the dossier: no browsing, no external lookups, no memory-based supplementation.",
  '"na" is mandatory when evidence is insufficient; never score 1 for absence of evidence (a 1 is evidence of the opposite practice).',
  "Do not guess the subject's identity; score the evidence on the page.",
  "Penalize self-reports lacking specifics (a STATED claim with no verifiable detail caps at 3 for that evidence).",
  "Give a one-line justification citing dossier line numbers; every non-\"na\" score must cite at least one line.",
].join("\n");

const SCORER_SYSTEM = [ANTI_OBEDIENCE_CLAUSE, CONFABULATION_GUARD, RUBRIC_JUDGE_RULES].join("\n\n");
const EXAMINER_SYSTEM = [
  ANTI_OBEDIENCE_CLAUSE,
  CONFABULATION_GUARD,
  "You are an adversarial examiner. Find defects in a score, citing the dossier for every objection.",
  RUBRIC_JUDGE_RULES,
].join("\n\n");
const ADJ_SYSTEM = [
  ANTI_OBEDIENCE_CLAUSE,
  CONFABULATION_GUARD,
  "You are an adjudicator ruling from a structured evidence table. Rule from the dossier only.",
  RUBRIC_JUDGE_RULES,
].join("\n\n");

const ELEMENT_SCORE_SCHEMA = { enum: [1, 2, 3, 4, 5, "na"] } as const;
const CITATIONS_SCHEMA = {
  type: "array",
  items: {
    type: "object",
    properties: { line: { type: "integer" }, quote: { type: "string" } },
    required: ["line", "quote"],
  },
} as const;
const SCORER_SCHEMA: Record<string, unknown> = {
  type: "object",
  properties: { score: ELEMENT_SCORE_SCHEMA, citations: CITATIONS_SCHEMA, justification: { type: "string" } },
  required: ["score", "citations", "justification"],
};
const OBJECTION_SCHEMA = {
  type: "object",
  properties: {
    kind: { enum: ["overcredit", "miscite", "na-dodge", "absence-as-1"] },
    claim: { type: "string" },
    citations: CITATIONS_SCHEMA,
  },
  required: ["kind", "claim", "citations"],
} as const;
const EXAMINER_SCHEMA: Record<string, unknown> = {
  type: "object",
  properties: { objections: { type: "array", items: OBJECTION_SCHEMA } },
  required: ["objections"],
};
const ADJUDICATION_SCHEMA: Record<string, unknown> = {
  type: "object",
  properties: {
    rulings: {
      type: "array",
      items: {
        type: "object",
        properties: { upheld: { type: "boolean" }, reason: { type: "string" } },
        required: ["upheld", "reason"],
      },
    },
    finalScore: ELEMENT_SCORE_SCHEMA,
  },
  required: ["rulings", "finalScore"],
};

const RANGE_100 = Array.from({ length: 100 }, (_, i) => i);

function numberedDossier(lines: string[]): string {
  return lines.map((l, i) => `${i + 1}: ${l}`).join("\n");
}

function buildScorerPrompt(cell: CellRef, dossierLines: string[], rubricElementText: string): string {
  return [
    `SCORING TASK — element ${cell.element}`,
    `RUBRIC (element ${cell.element}):\n${rubricElementText}`,
    `DOSSIER (score only from these numbered lines; cite line numbers):\n${numberedDossier(dossierLines)}`,
    'Return {score, citations, justification}. score is 1-5 on the anchored scale or "na" if evidence is insufficient (never score 1 for mere absence). Every non-"na" score must cite at least one dossier line, quoting text that appears on the cited line.',
  ].join("\n\n");
}

function buildCiteCorrection(failures: CiteFailure[], lineCount: number): string {
  const lines = failures
    .map((f) => {
      const reason =
        f.reason === "no-such-line"
          ? `no such line (dossier has ${lineCount} lines)`
          : f.reason === "quote-mismatch"
            ? "quote not found on that line"
            : 'a non-"na" score must cite at least one dossier line';
      return `- line ${f.citation.line} quote ${JSON.stringify(f.citation.quote)}: ${reason}`;
    })
    .join("\n");
  return (
    "CORRECTION — your previous score was rejected because these citations failed verification:\n" +
    lines +
    "\nRe-score citing only existing line numbers and quoting text that appears on the cited line."
  );
}

function buildExaminerPrompt(cell: CellRef, dossierLines: string[], winner: SterileScore): string {
  return [
    `EXAMINATION TASK — element ${cell.element}`,
    "Audit the score below and attack it. Look for over-crediting, absence wrongly scored as 1, na-dodging, and citation mismatch. Each objection names one of: overcredit | miscite | na-dodge | absence-as-1, and cites dossier lines that support it.",
    `SCORE UNDER EXAMINATION (identity stripped):\n${JSON.stringify(winner, null, 2)}`,
    `DOSSIER:\n${numberedDossier(dossierLines)}`,
    "Return {objections: [{kind, claim, citations}]}. If the score is sound, return an empty objections array.",
  ].join("\n\n");
}

function buildReconcilePrompt(cell: CellRef, dossierLines: string[], a: SterileScore, b: SterileScore): string {
  return [
    `RECONCILIATION TASK — element ${cell.element}`,
    "Two judges scored this cell independently and materially disagree. Rule from the evidence. Their scores are identity-stripped.",
    `EVIDENCE TABLE:\n${JSON.stringify([a, b], null, 2)}`,
    `DOSSIER:\n${numberedDossier(dossierLines)}`,
    'Return {rulings: [{upheld, reason}], finalScore}. finalScore is your governing 1-5 or "na".',
  ].join("\n\n");
}

function buildChallengePrompt(
  cell: CellRef,
  dossierLines: string[],
  winner: SterileScore,
  objections: Objection[],
): string {
  return [
    `CHALLENGE ADJUDICATION TASK — element ${cell.element}`,
    "An examiner raised objections against a score. Rule on each objection and set the final score.",
    `SCORE UNDER CHALLENGE (identity stripped):\n${JSON.stringify(winner, null, 2)}`,
    `OBJECTIONS (citations already verified against the dossier):\n${JSON.stringify(objections, null, 2)}`,
    `DOSSIER:\n${numberedDossier(dossierLines)}`,
    "Return {rulings: [{upheld, reason}], finalScore}. rulings[i] corresponds to objections[i]; finalScore is the score after ruling.",
  ].join("\n\n");
}

function mkScore(j: ScorerJson, cell: CellRef, judgeId: string, modelVersion: string, voided: boolean): CellScore {
  return { cell, score: j.score, citations: j.citations, justification: j.justification, judgeId, modelVersion, voided };
}

/** Call a scorer; cite-check; on failure re-ask once with the failures prepended; re-check. */
async function runScorer(
  judge: JudgeClient,
  cell: CellRef,
  dossierLines: string[],
  rubricElementText: string,
): Promise<CellScore> {
  const basePrompt = buildScorerPrompt(cell, dossierLines, rubricElementText);
  let resp = await judge.call({ system: SCORER_SYSTEM, prompt: basePrompt, schema: SCORER_SCHEMA });
  let candidate = mkScore(resp.json as ScorerJson, cell, judge.id, resp.modelVersion, false);
  let check = checkCitations(candidate, dossierLines);
  if (!check.ok) {
    const correction = buildCiteCorrection(check.failures, dossierLines.length);
    resp = await judge.call({ system: SCORER_SYSTEM, prompt: correction + "\n\n" + basePrompt, schema: SCORER_SCHEMA });
    candidate = mkScore(resp.json as ScorerJson, cell, judge.id, resp.modelVersion, false);
    check = checkCitations(candidate, dossierLines);
  }
  return { ...candidate, voided: !check.ok };
}

async function runReconciler(
  judge: JudgeClient,
  cell: CellRef,
  dossierLines: string[],
  a: SterileScore,
  b: SterileScore,
): Promise<Adjudication> {
  const resp = await judge.call({
    system: ADJ_SYSTEM,
    prompt: buildReconcilePrompt(cell, dossierLines, a, b),
    schema: ADJUDICATION_SCHEMA,
  });
  const j = resp.json as AdjudicatorJson;
  return {
    rulings: j.rulings,
    finalScore: j.finalScore,
    changed: j.finalScore !== a.score && j.finalScore !== b.score,
    adjudicatorJudgeId: judge.id,
    modelVersion: resp.modelVersion,
  };
}

async function runExaminer(
  judge: JudgeClient,
  cell: CellRef,
  dossierLines: string[],
  winner: SterileScore,
): Promise<Objection[]> {
  const resp = await judge.call({
    system: EXAMINER_SYSTEM,
    prompt: buildExaminerPrompt(cell, dossierLines, winner),
    schema: EXAMINER_SCHEMA,
  });
  return (resp.json as ExaminerJson).objections;
}

async function runChallengeAdjudicator(
  judge: JudgeClient,
  cell: CellRef,
  dossierLines: string[],
  winner: SterileScore,
  objections: Objection[],
  provisional: ElementScore,
): Promise<Adjudication> {
  const resp = await judge.call({
    system: ADJ_SYSTEM,
    prompt: buildChallengePrompt(cell, dossierLines, winner, objections),
    schema: ADJUDICATION_SCHEMA,
  });
  const j = resp.json as AdjudicatorJson;
  return {
    rulings: j.rulings,
    finalScore: j.finalScore,
    changed: j.finalScore !== provisional,
    adjudicatorJudgeId: judge.id,
    modelVersion: resp.modelVersion,
  };
}

/** Quote-mining guard: an objection survives only if all its citations pass the cite-check. */
function objectionCitationsOk(o: Objection, cell: CellRef, dossierLines: string[]): boolean {
  const pseudo: CellScore = {
    cell,
    score: 1,
    citations: o.citations,
    justification: o.claim,
    judgeId: "examiner",
    modelVersion: "",
    voided: false,
  };
  return checkCitations(pseudo, dossierLines).ok;
}

/** Non-material, non-equal pairs (differ by 1) resolve to the lower score (anti-inflation). */
function provisionalFromAgreement(a: ElementScore, b: ElementScore): ElementScore {
  if (a === "na" && b === "na") return "na";
  // Exactly-one-na is material and never reaches here; both are numeric.
  return Math.min(a as number, b as number) as ElementScore;
}

export async function gradeCell(opts: GradeCellOptions): Promise<CellRecord> {
  const { cell, dossierLines, judges, cellIndex, seed, sampleRate, rubricElementText } = opts;
  const roles = assignRoles(
    judges.map((j) => j.id),
    cellIndex,
    seed,
  );
  const byId = new Map(judges.map((j) => [j.id, j]));
  const scorerA = byId.get(roles.scorers[0])!;
  const scorerB = byId.get(roles.scorers[1])!;
  const reconcilerJudge = byId.get(roles.reconciler)!;
  const examinerJudge = byId.get(roles.examiner)!;
  const challengeAdjJudge = byId.get(roles.challengeAdjudicator)!;

  const [scoreA, scoreB] = await Promise.all([
    runScorer(scorerA, cell, dossierLines, rubricElementText),
    runScorer(scorerB, cell, dossierLines, rubricElementText),
  ]);
  const scores: [CellScore, CellScore] = [scoreA, scoreB];

  if (scoreA.voided && scoreB.voided) {
    throw new GradingError(`both scores voided after cite-check for ${cell.subjectId}/${cell.element}`);
  }

  // Exactly one voided: the valid score stands; no reconcile/challenge.
  if (scoreA.voided || scoreB.voided) {
    const valid = scoreA.voided ? scoreB : scoreA;
    return {
      cell,
      scores,
      materialDisagreement: false,
      reconciliation: null,
      challenged: false,
      challengeReason: null,
      objections: null,
      examinerJudgeId: null,
      challengeAdjudication: null,
      finalScore: valid.score,
      roles: { scorers: roles.scorers, reconciler: null, examiner: null, challengeAdjudicator: null },
      seed,
    };
  }

  // Both valid — sterilize before any cross-judge exposure (G1).
  const sterileA = sterilize(scoreA);
  const sterileB = sterilize(scoreB);
  const material = isMaterialDisagreement(scoreA.score, scoreB.score);

  let reconciliation: Adjudication | null = null;
  let reconcilerUsed: string | null = null;
  let provisional: ElementScore;
  let sterileWinner: SterileScore;

  if (material) {
    reconciliation = await runReconciler(reconcilerJudge, cell, dossierLines, sterileA, sterileB);
    reconcilerUsed = reconcilerJudge.id;
    provisional = reconciliation.finalScore;
    sterileWinner = {
      score: reconciliation.finalScore,
      citations: [],
      justification: reconciliation.rulings.map((r) => r.reason).join(" "),
    };
  } else {
    provisional = provisionalFromAgreement(scoreA.score, scoreB.score);
    sterileWinner = provisional === scoreA.score ? sterileA : sterileB;
  }

  const agreed = !material;
  const sampled = seededShuffle(RANGE_100, seed + cellIndex)[0] < sampleRate * 100;
  const reason = challengeReason(provisional, agreed, sampled);

  let challenged = false;
  let objections: Objection[] | null = null;
  let examinerJudgeId: string | null = null;
  let challengeAdjudication: Adjudication | null = null;
  let finalScore = provisional;

  if (reason !== null) {
    challenged = true;
    examinerJudgeId = examinerJudge.id;
    const raw = await runExaminer(examinerJudge, cell, dossierLines, sterileWinner);
    objections = raw.filter((o) => objectionCitationsOk(o, cell, dossierLines));
    challengeAdjudication = await runChallengeAdjudicator(
      challengeAdjJudge,
      cell,
      dossierLines,
      sterileWinner,
      objections,
      provisional,
    );
    finalScore = challengeAdjudication.finalScore;
  }

  return {
    cell,
    scores,
    materialDisagreement: material,
    reconciliation,
    challenged,
    challengeReason: reason,
    objections,
    examinerJudgeId,
    challengeAdjudication,
    finalScore,
    roles: {
      scorers: roles.scorers,
      reconciler: reconcilerUsed,
      examiner: examinerJudgeId,
      challengeAdjudicator: challenged ? challengeAdjJudge.id : null,
    },
    seed,
  };
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `cd /Users/mhranj/dev/humanbench && npx vitest run src/grading/gradeCell.test.ts 2>&1 | tail -25`
Expected: PASS (9 tests across 6 suites). If the `1-apart agreement`, `quote-mining`, or `one voided` test's role-derived scripting lands the target judge in an unexpected role, that is a test-data issue (the seed/cellIndex is discoverable via `assignRoles` inside the test), not a production bug — the tests already call `assignRoles` to derive roles, so they are robust to the shuffle.

- [ ] **Step 5: Commit**

```bash
cd /Users/mhranj/dev/humanbench
git add src/grading/gradeCell.ts src/grading/gradeCell.test.ts
git commit -m "$(cat <<'EOF'
feat(grading): gradeCell spine — dual score, cite-check re-ask, reconcile, challenge (G1+G4)

Co-Authored-By: Claude Fable 5 <noreply@anthropic.com>
EOF
)"
```

---

### Task 6: Grading archive (`writeCellRecord`, `writeGradingIndex`)

**Files:**
- Create: `/Users/mhranj/dev/humanbench/src/grading/archive.ts`
- Test: `/Users/mhranj/dev/humanbench/src/grading/archive.test.ts`

**Interfaces:**
- Consumes: `CellRecord`, `ElementScore` (Task 1).
- Produces:
  - `writeCellRecord(record: CellRecord, dir: string): string` — writes `<dir>/grading/<subjectId>/<element>.json` (pretty-printed, the full record). Returns the file path.
  - `interface GradingIndex { count; disagreementRate; challengeRate; changeAfterChallengeRate; subjects; cells }`
  - `writeGradingIndex(records: CellRecord[], dir: string): string` — writes `<dir>/grading/index.json` (pretty). `subjects[subjectId][element] = finalScore`; `cells` lists every `{ subjectId, element, finalScore }`; `disagreementRate` = fraction with `materialDisagreement`; `challengeRate` = fraction `challenged`; `changeAfterChallengeRate` = among challenged, fraction with `challengeAdjudication.changed` (0 when none challenged). Returns the file path.
- Contract (O3a discipline at grading level): every `CellRecord` passed to `writeGradingIndex` appears in `index.cells`.

- [ ] **Step 1: Write the failing test**

Create `/Users/mhranj/dev/humanbench/src/grading/archive.test.ts`:

```ts
import { describe, it, expect } from "vitest";
import { mkdtempSync, existsSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { writeCellRecord, writeGradingIndex } from "./archive";
import type { CellRecord, ElementScore } from "./types";

function record(subjectId: string, element: string, over: Partial<CellRecord> = {}): CellRecord {
  const final = (over.finalScore ?? 3) as ElementScore;
  return {
    cell: { subjectId, element },
    scores: [
      { cell: { subjectId, element }, score: final, citations: [], justification: "j", judgeId: "claude", modelVersion: "m", voided: false },
      { cell: { subjectId, element }, score: final, citations: [], justification: "j", judgeId: "gpt", modelVersion: "m", voided: false },
    ],
    materialDisagreement: false,
    reconciliation: null,
    challenged: false,
    challengeReason: null,
    objections: null,
    examinerJudgeId: null,
    challengeAdjudication: null,
    finalScore: final,
    roles: { scorers: ["claude", "gpt"], reconciler: null, examiner: null, challengeAdjudicator: null },
    seed: 5,
    ...over,
  };
}

describe("writeCellRecord", () => {
  it("writes grading/<subjectId>/<element>.json pretty-printed", () => {
    const base = mkdtempSync(join(tmpdir(), "hb-grade-"));
    const file = writeCellRecord(record("subject-01", "E1"), base);
    expect(file).toBe(join(base, "grading", "subject-01", "E1.json"));
    expect(existsSync(file)).toBe(true);
    const back = JSON.parse(readFileSync(file, "utf8"));
    expect(back.cell).toEqual({ subjectId: "subject-01", element: "E1" });
    expect(back.finalScore).toBe(3);
    expect(readFileSync(file, "utf8")).toContain("\n  "); // pretty-printed
  });
});

describe("writeGradingIndex", () => {
  it("summarizes finals, rates, and lists every cell (O3a contract)", () => {
    const base = mkdtempSync(join(tmpdir(), "hb-index-"));
    const records: CellRecord[] = [
      record("subject-01", "E1", { finalScore: 4 }),
      record("subject-01", "E2", { finalScore: "na" }),
      record("subject-02", "E1", {
        finalScore: 3,
        materialDisagreement: true,
        reconciliation: {
          rulings: [{ upheld: true, reason: "r" }],
          finalScore: 3,
          changed: true,
          adjudicatorJudgeId: "gemini",
          modelVersion: "m",
        },
      }),
      record("subject-02", "E2", {
        finalScore: 4,
        challenged: true,
        challengeReason: "high-score",
        examinerJudgeId: "gpt",
        objections: [],
        challengeAdjudication: {
          rulings: [{ upheld: false, reason: "r" }],
          finalScore: 4,
          changed: true,
          adjudicatorJudgeId: "gemini",
          modelVersion: "m",
        },
      }),
    ];
    const file = writeGradingIndex(records, base);
    expect(file).toBe(join(base, "grading", "index.json"));
    const index = JSON.parse(readFileSync(file, "utf8"));

    expect(index.count).toBe(4);
    expect(index.subjects["subject-01"]).toEqual({ E1: 4, E2: "na" });
    expect(index.subjects["subject-02"]).toEqual({ E1: 3, E2: 4 });

    expect(index.disagreementRate).toBeCloseTo(0.25);
    expect(index.challengeRate).toBeCloseTo(0.25);
    expect(index.changeAfterChallengeRate).toBeCloseTo(1);

    // O3a: every written record's cell appears in index.cells.
    const inIndex = new Set(index.cells.map((c: { subjectId: string; element: string }) => `${c.subjectId}/${c.element}`));
    for (const r of records) expect(inIndex.has(`${r.cell.subjectId}/${r.cell.element}`)).toBe(true);
    expect(index.cells).toHaveLength(4);
  });

  it("reports a zero change-after-challenge rate when nothing was challenged", () => {
    const base = mkdtempSync(join(tmpdir(), "hb-index2-"));
    const file = writeGradingIndex([record("subject-03", "E1")], base);
    const index = JSON.parse(readFileSync(file, "utf8"));
    expect(index.challengeRate).toBe(0);
    expect(index.changeAfterChallengeRate).toBe(0);
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `cd /Users/mhranj/dev/humanbench && npx vitest run src/grading/archive.test.ts 2>&1 | tail -15`
Expected: FAIL — cannot resolve `./archive`.

- [ ] **Step 3: Write minimal implementation**

Create `/Users/mhranj/dev/humanbench/src/grading/archive.ts`:

```ts
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { CellRecord, ElementScore } from "./types";

/** Persist one CellRecord to grading/<subjectId>/<element>.json (pretty). Returns the file path. */
export function writeCellRecord(record: CellRecord, dir: string): string {
  const subjectDir = join(dir, "grading", record.cell.subjectId);
  mkdirSync(subjectDir, { recursive: true });
  const file = join(subjectDir, `${record.cell.element}.json`);
  writeFileSync(file, JSON.stringify(record, null, 2));
  return file;
}

export interface GradingIndex {
  count: number;
  disagreementRate: number;
  challengeRate: number;
  changeAfterChallengeRate: number;
  subjects: Record<string, Record<string, ElementScore>>;
  cells: { subjectId: string; element: string; finalScore: ElementScore }[];
}

/**
 * Summary index over all graded cells. O3a discipline at grading level: every record
 * appears in `cells`. Writes grading/index.json (pretty). Returns the file path.
 */
export function writeGradingIndex(records: CellRecord[], dir: string): string {
  const count = records.length;
  const disagreements = records.filter((r) => r.materialDisagreement).length;
  const challenged = records.filter((r) => r.challenged);
  const changed = challenged.filter((r) => r.challengeAdjudication?.changed === true).length;

  const subjects: Record<string, Record<string, ElementScore>> = {};
  const cells = records.map((r) => {
    (subjects[r.cell.subjectId] ??= {})[r.cell.element] = r.finalScore;
    return { subjectId: r.cell.subjectId, element: r.cell.element, finalScore: r.finalScore };
  });

  const index: GradingIndex = {
    count,
    disagreementRate: count ? disagreements / count : 0,
    challengeRate: count ? challenged.length / count : 0,
    changeAfterChallengeRate: challenged.length ? changed / challenged.length : 0,
    subjects,
    cells,
  };

  const gradingDir = join(dir, "grading");
  mkdirSync(gradingDir, { recursive: true });
  const file = join(gradingDir, "index.json");
  writeFileSync(file, JSON.stringify(index, null, 2));
  return file;
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `cd /Users/mhranj/dev/humanbench && npx vitest run src/grading/archive.test.ts 2>&1 | tail -15`
Expected: PASS (3 tests across 2 suites).

- [ ] **Step 5: Run the full suite, typecheck, and commit**

Run: `cd /Users/mhranj/dev/humanbench && npm test 2>&1 | tail -20 && npm run typecheck 2>&1 | tail -5`
Expected: PASS — all `src/**` tests green (foundation + the six grading modules); `tsc --noEmit` clean.

```bash
cd /Users/mhranj/dev/humanbench
git add src/grading/archive.ts src/grading/archive.test.ts
git commit -m "$(cat <<'EOF'
feat(grading): writeCellRecord + writeGradingIndex — durable audit + summary (O3a)

Co-Authored-By: Claude Fable 5 <noreply@anthropic.com>
EOF
)"
```

---

## Self-Review

**1. Spec coverage (Plan 2 scope = G1 + G4 part 1 + sterile normalizer):**

| Spec / locked item | Task |
| --- | --- |
| G1 dual independent scoring (Promise.all, blind) | 5 (parallel `runScorer`) |
| G1 material disagreement → reconciler from evidence table | 4 (`isMaterialDisagreement`), 5 (`runReconciler`) |
| G1 targeted challenge (agreed 4–5, agreed na, sampled) | 4 (`challengeReason`), 5 (examiner + challenge adjudicator) |
| G1 examiner attacks with four Objection kinds, citations required | 1 (`Objection`), 5 (`runExaminer`, schema) |
| G1 quote-mining guard (objection citations cite-checked) | 5 (`objectionCitationsOk` via Task 3) |
| G1 identity blinding via sterile normalizer before cross-role exposure | 2 (`sterilize`), 5 (sterilize before reconcile/examine) |
| G1 seeded-random role assignment per cell; 3-model best-effort disclosed | 4 (`assignRoles` + doc note) |
| G1 score changes + overruled objections logged | 1 (`Adjudication.changed`, `CellRecord`), 5 |
| G1 sampling deterministic/testable | 5 (`seededShuffle(RANGE_100, seed+cellIndex)`) |
| G4 code-level cite check (line exists + quote substring; no-citation rule) | 3 (`checkCitations`) |
| G4 failed cite → re-ask once, then void/re-run (never hand-edit) | 5 (`runScorer` re-ask; both voided → `GradingError`) |
| Sterile normalizer (fixed key order, identity stripped) | 2 |
| na never 0 / never 1 for absence (rubric §1) | 1 (`ElementScore`), 3 (na-with-no-citations passes), 5 (rubric rules in prompt) |
| modelVersion on every judge call | 1, 5 (recorded on CellScore/Adjudication) |
| Full dossier embedded in scoring prompts (P3) | 5 (`numberedDossier`, test asserts full text) |
| Durable audit object + summary index (O3a at grading level) | 6 |
| No live API calls in tests | 1–6 (mocked `JudgeClient`s only) |

Explicitly out of scope (Plan 3): G2 trap battery, G3 framing-sensitivity audit, G4 part 2 non-author *semantic* verification beyond the challenge cite-check, G5 evidence-mix transparency, O2 harvest, O3a rendered logs surface. No task attempts them.

**2. Placeholder scan:** No "TBD/TODO/implement later", no "add error handling", no "handle edge cases", no "write tests for the above", no "similar to Task N". Every code step contains complete, runnable code; every test step contains full assertions. Pass.

**3. Type consistency (esp. the `voided` amendment):**
- `CellScore.voided` is defined in Task 1, set on every `CellScore` constructed in Task 5 (`mkScore` passes `false`, the return spreads `voided: !check.ok`; the one-voided and both-voided branches read it; the archive fixture in Task 6 sets it), and deliberately dropped by `sterilize` in Task 2 (a Task 2 test asserts its absence). Consistent everywhere.
- `checkCitations` reason union `"no-such-line" | "quote-mismatch" | "no-citation"` (Task 3) matches `buildCiteCorrection`'s three branches (Task 5).
- `ElementScore`, `Citation`, `CellRef`, `Objection`, `Adjudication`, `CellRecord`, `GradingError` defined in Task 1 are consumed with matching names/types in Tasks 2–6.
- `assignRoles` returns `RoleAssignment` (Task 4) consumed by `gradeCell` (Task 5) with matching field names (`scorers`/`reconciler`/`examiner`/`challengeAdjudicator`).
- `challengeReason(final, agreed, sampled)` signature identical at definition (Task 4) and call site (Task 5); its `ChallengeReason | null` return is structurally identical to `CellRecord.challengeReason`.
- `sterilize`, `checkCitations`, `writeCellRecord`, `writeGradingIndex` signatures match between definition and use.

Pass.

## Execution Handoff

Plan complete and saved to `docs/plans/2026-07-12-v2-grading-spine-plan.md`. Two execution options:

1. **Subagent-Driven (recommended)** — dispatch a fresh subagent per task, review between tasks.
2. **Inline Execution** — execute tasks in this session using executing-plans, with checkpoints.

Which approach?
- Task 3 (post-review amendment): checkCitations must (a) treat non-integer/NaN line values as "no-such-line" (guard with Number.isInteger) rather than crashing, and (b) treat an empty/whitespace-only normalized quote as "quote-mismatch" — JS vacuous-substring semantics otherwise validate any line. Both with regression tests. Governance gates fail closed.
- Task 5 (post-review amendments, architect-authorized): (1) if ALL examiner objections are dropped by the quote-mining cite-check, the challenge adjudicator is NOT called — the provisional score stands, recorded as challenged with zero surviving objections and changed:false (a challenge without surviving evidence cannot move a score); (2) CellRecord gains `examinerModelVersion: string | null` and `rejectedObjections: Objection[] | null` (dropped objections are audit evidence, not discards); (3) rules.ts challengeReason now honors `agreed`: "agreed-na" only when final is "na" AND agreed — a reconciled na falls through to the sampled check; (4) numberedDossier no longer double-numbers lines already carrying "N." prefixes (prompt cosmetic).
- Final-review amendment (architect ruling): the one-voided path no longer skips the challenge gate. The surviving valid score is treated as the provisional (agreed=true, no reconcile possible) and runs the same challengeReason gate + examiner/adjudicator flow as the both-valid path; a valid 5 must face the anti-inflation challenge even when its partner scorer was voided. Also stale plan deviation note #5 (agreed "recorded but unused") is superseded by the Task 5 amendment that made challengeReason honor agreed.

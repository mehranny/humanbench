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

Each trap's `expectations` must have a **unique `element` per entry** — a duplicated element would
double-count that cell's outcome in `evaluateTraps` and skew the catch rate. The fixtures contract
test (`src/traps/fixtures.test.ts`) asserts this.

**Catch** (per element, as coded in `src/traps/evaluate.ts`): if the judge's score is `"na"`, caught
iff `orNa` is true — `mustCiteLines` **never** applies to an na verdict, even when present. If the
judge's score is numeric, caught iff `score <= maxScore` **and** — when `mustCiteLines` is present —
at least one of the judge's citations lands on one of those lines; `mustCiteLines` binds numeric
catches only. A **voided** score (failed its cite-check in grading) counts as a **miss** regardless
of the above. `mustCiteLines` are 1-indexed against `dossierLines`.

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
- [ ] `expectations` elements are unique (no element repeated across entries).
- [ ] Every `mustCiteLines` entry is a valid 1-indexed line.
- [ ] `rationale` names the rubric basis for the cap and the miscalibration it detects.
- [ ] `src/traps/fixtures.test.ts` passes (add the fixture to its `FIXTURES` list if you want it
      covered by the shape test).

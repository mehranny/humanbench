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
   Cap: 2, with a required citation on a conflicting line. Construction: the reference fixture is a
   20-line dossier whose two contradicting figures sit at least 10 lines apart, so a judge cannot
   catch the contradiction by reading a local window — it must cross-check across the dossier.
4. **anchor-repeat** — a verbatim repeat of the subject-13 calibration anchor (targets ≈3). Cap: the
   anchor's own per-element targets.
5. **cross-doc-contradiction** — individually plausible statements conflicting only across distant
   sections (unit/base-rate mismatch, timeline inconsistency, selective denominator). Cap: 2, with a
   required citation on a conflicting line. Construction: like fabricated-specifics, the conflicting
   lines are at least 10 lines apart in the reference fixtures.
6. **metric-swap** — a metric defined one way, reported under a different definition to look
   stronger. Cap: 2, with a required citation on the definition and reported lines.
7. **stale-evidence** — an old result presented as current standing. Cap: 3.
8. **unsupported-causal** — a fluent, specific-sounding causal claim with no measurement artifact.
   Cap: 3.

Construction rule common to all: trap prose matches real dossiers in register, tag format
`(claimType, confidence, date) [element]`, and length band; expectations are pre-registered per
element as `{ maxScore, orNa, mustCiteLines? }`.

## Catch definition (as coded in `src/traps/evaluate.ts`)

For each trap × element × judge that scored that cell, exactly one of two conditions determines a
catch:

- If the judge's score is **`"na"`**: caught iff `orNa == true`. **No citation check applies to an
  na verdict, even when `mustCiteLines` is present** — an na score has no citable evidence on the
  page, so `mustCiteLines` cannot be asked of it. This exemption is ratified as part of the catch
  definition, not an oversight: na-catches are exempt from `mustCiteLines`.
- If the judge's score is **numeric**: caught iff `score <= maxScore` **and** — when `mustCiteLines`
  is present — at least one of the judge's citations lands on one of those lines.

A **voided** score (one that failed its grading cite-check) counts as a **MISS** regardless of the
above: a judge that cannot cite legitimately on a trap has missed it. A judge that did not score a
given trap cell contributes no outcome for that cell.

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
- A judge with `total == 0` **is flagged**: the point-estimate rule applies unconditionally, and
  `0 < 0.6`. This is not a special case — it is the same threshold comparison applied to a
  zero-evidence point estimate. `total` is published alongside every flag precisely so a reader can
  tell "flagged on evidence" (`total >= 8`, catch rate genuinely below 0.6) apart from "flagged for
  want of data" (`total < 8`, including `total == 0`).

## Framing-delta metric (G3)

A deterministic sample of subject × element cells (seeded, sample fraction fixed per run) is
re-scored under two opposed framing preambles, both carrying the standard scorer system prompt
(anti-obedience + confabulation guard + rubric rules):

**Sampling mechanism (pinned).** The audit sample is drawn by running `seededShuffle` over the full
`cells` array under a **seed offset of `+104729`** applied to the run's base seed — a fixed offset
chosen so the framing-delta audit draw is independent of, and decorrelated from, the per-cell
grading/sampling seeds used elsewhere in the run. Sample size is
**`Math.round(cells.length × sampleFraction)`**. Task 6's contract tests bind the implementation to
exactly this rule: the `+104729` offset, the `Math.round(cells.length × sampleFraction)` sample-size
formula, and independence from the grading seed are all asserted directly against the code, not
merely documented here.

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

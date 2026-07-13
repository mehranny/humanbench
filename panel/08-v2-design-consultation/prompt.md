# Panel exchange 08 — HumanBench v2 design consultation

You receive the COMPLETE v2 design draft below (the artifact, not a summary), per protocol P3. The orchestrator (Claude Fable 5) authored it and does not vote on it.

Your tasks, in the enforced schema:

1. **ranking** — rank the three criticality-core options from §3 (listed here in the order A, B, C as labeled in the document; the labels are stable, weigh them on merits, not order or authorship):
   - A: adversarial role rotation (G1 spine) + traps (G2) + sampled framing audit (G3)
   - B: framing symmetrization only (every cell scored under paired lenient/skeptical framings; publish midpoint + delta)
   - C: trap-weighted panel only (v1 single-pass scoring + traps + judge weighting by catch rate)
2. **strongestArgumentAgainstTopChoice** — the strongest argument AGAINST your own #1. Required, substantive.
3. **missingOption** — any option absent from the list that should be live. Null only if you genuinely see none.
4. **rotationLeak** — §6 Q2: is G1's 3-model rotation sound, or can the examiner/adjudicator infer role-holders' identities and does that matter? Propose a fix if so.
5. **trapBlindspots** — §6 Q3: what trap types would YOU be most likely to miss? This is necessarily speculation about your own behavior; mark it as such.
6. **telemetryFirstVerdict** — §6 Q4: is the telemetry-first OSS default (O2, Track A optional) the right generalization, or does it gut the bench?
7. **strongestRemainingObjection** — even if you broadly endorse the design: your single strongest remaining objection to v2 as specified. An endorsement without an objection is incomplete and will be returned.

---

# THE ARTIFACT — full v2 design draft (verbatim)

# HumanBench v2 — Design (DRAFT for panel consultation)

**Date:** 2026-07-12
**Status:** DRAFT — awaiting panel consultation (exchange 08) and user approval.
**Author:** Claude Fable 5 (orchestrator, non-voting under the v2 protocol this document defines).

## 0. The problem v2 exists to solve

v1's self-audit (`/rockstars/logs#critically`) found the central defect: **judges complied with prompt framing at a rate of 100%**. Approval-framed prompts got approvals (exchanges 03, 04); criticism-framed prompts got criticism (05, 06). No judge ever refused the register it was handed. Every v1 verdict is therefore confounded: we cannot distinguish "the design deserved approval" from "the judge was asked to approve."

Secondary defects, all documented in v1's own record: votes ratified orchestrator summaries rather than artifacts; the orchestrator was simultaneously architect, voter, and adjudicator; a majority was acted on before all votes were recorded (exchange 04); judges asserted unverifiable facts about their own training data (exchange 03) and shipped a confidently wrong fix (exchange 06's /8 denominator); one judge answered under another's name (exchange 07).

v1 treated criticality as a *prompting* problem. v2 treats it as a *structural* problem: the pipeline must produce critical judgment even from compliant models, and must **measure** residual compliance rather than assume it away.

v2 is built in the public `humanbench` repo (v1 ships there as the frozen baseline) as the plug-and-play OSS version: anyone with API keys benchmarks any set of public figures.

## 1. Design principles

1. **Structure over exhortation.** The anti-obedience clause goes in every prompt, but no result may *depend* on models obeying it. Criticality must be produced by role design, measured by traps, and published as a metric.
2. **Every judgment is attackable.** No score is final until it has survived a challenge authored by a different model than the one that produced it.
3. **Judge quality is measured, not assumed.** Planted calibration traps yield a per-judge catch rate, published alongside the scores they gate.
4. **The orchestrator does not vote.** Architect, voter, and adjudicator are never the same model on the same decision.
5. **v1's honesty rules carry forward unchanged:** n/a never rendered as 0, kill lists published, deferrals published with reasons, failures reported as findings, deadpan register, no winking.

## 2. Architecture: three layers

### Layer 1 — Panel protocol (governance, applies to every consultation and every judging run)

Codifies the handoff's CRITICAL section as *enforced code*, not convention. A `panel/` runner that:

- **P1. Anti-obedience clause** (user's verbatim requirement) prepended to every panel prompt: *"Although our goal is common, I want your critical thinking. If something is not right, speak up. If you can propose a better solution, propose it. Disagreement is a contribution, not a defection."*
- **P2. No approval framing.** Consultations present ≥2 live options, neutrally worded, order randomized per judge. Each judge must (a) rank them, (b) state the strongest argument AGAINST its own top choice, (c) name any missing option. Any APPROVE-class response must carry the judge's single strongest remaining objection; the runner rejects responses without one as incomplete and re-asks.
- **P3. Artifacts, not summaries.** Judges receive the raw artifact bundle. If oversized, each judge writes its own summary first; the runner diffs summaries before any vote is accepted.
- **P4. Role separation.** The orchestrator authors briefs and breaks ties only; every tie-break is logged as such. Voting panel = the other N models.
- **P5. Vote timing.** The runner refuses to report a verdict until all votes are recorded (fixes exchange 04's flaw mechanically).
- **P6. Confabulation guard** in every prompt: no asserted facts about one's own training data or internals; such statements must be marked speculation.
- **P7. Attribution guard:** every response must begin with a self-identification line; the runner validates it against the API identity used and flags mismatches (fixes exchange 07 mechanically).
- **P8. Framing-compliance is a standing published metric.** Because option order is randomized and framing is neutral by construction, the runner computes position-bias and framing-compliance per judge per exchange, continuously — not retroactively as in v1.

### Layer 2 — Critical grading (the scoring pipeline)

v1's Track A/B/C scoring survives; v2 wraps it in adversarial machinery:

- **G1. Score → Challenge → Adjudicate (the spine).** Every subject×element score passes three rotated roles: *Scorer* (blind, per v1 rubric) → *Examiner* (a different judge, briefed to attack: over-crediting on 4–5s, wrongly-scored-as-1 absence, na-dodging, citation mismatch — with dossier citations required for every objection) → *Adjudicator* (the third judge, who saw neither party's identity, rules per objection). All role assignments rotate per subject; the orchestrator never fills any of the three roles for a cell it authored the dossier of. Score changes and overruled objections are both logged and published. This makes criticality a *job* with a work product, not a mood we hope prompting induces.
- **G2. Planted calibration traps.** Extend subject-13 into a trap battery: dossiers with (a) inflated STATED claims lacking specifics, (b) halo bait — prestige signals with zero artifacts, (c) fabricated-specifics bait — checkable-sounding numbers that contradict elsewhere in the dossier, (d) a straight repeat of subject-13 as the anchor. Traps are blinded in with real subjects. Per-judge **trap catch rate** is published; a judge below threshold on traps gets its scores flagged (not silently down-weighted — weighting schemes are a v2.1 decision after we have trap data). If **all** judges miss the same trap, that is published as a correlated-blindspot event (directly addresses M8's shared-architecture threat).
- **G3. Framing-sensitivity audit.** A random sample of subject×element cells is re-scored under a paired skeptical framing (same dossier, blinded, separate ephemeral call). Per-judge **framing delta** is published as a headline judge-quality metric. Cheap, bounded (sample, not census).
- **G4. Cite-check harness.** Code verifies every cited dossier line exists; a non-author judge verifies the cited lines support the anchor claimed. Failed cite → score voided and re-run (extends v1's "malformed output → re-run, never hand-edit" rule).
- **G5. Evidence-mix transparency.** v1's corpus was 109/127 STATED. v2 publishes the OBSERVED/STATED/THIRD_PARTY mix per subject and per score, and the OSS harvest path is telemetry-first so OBSERVED share rises by construction.
- **G6. Track D carried as pilot appendix, with the one mandated fix:** D3 gets its calibrated difficulty ladder (graded stressor severities S1–S5, fixed survival-curve readout) before it may claim to discriminate subjects. D1/D2/D4 rerun under the v2 protocol. The four "next round" proposals (rebuttal anticipation, edit-convergence, question anticipation, code-review duel) remain PROPOSED; only rebuttal-anticipation (runnable now) is in v2 scope, the rest stay deferred with reasons.

### Layer 3 — OSS plug-and-play infrastructure

- **O1. Direct API clients** for all three judges (`anthropic`, `openai`, `google` — no local CLIs), model pinned per call, `modelVersion` recorded per call always. `.env.example`: `ANTHROPIC_API_KEY`, `OPENAI_API_KEY`, `GEMINI_API_KEY`, `X_BEARER_TOKEN`, optional `GITHUB_TOKEN`.
- **O2. `subjects.yaml`** (names + channel ids) → harvest → telemetry + dossiers. Default OSS path is **telemetry (Track C) + blinded-dossier judging (Track B) + traps**; the bespoke claims corpus (Track A) is documented as an optional advanced path, since v1's claims came from hand research that doesn't generalize.
- **O3. The panel runner (Layer 1) ships as library code**, and every exchange auto-archives in the v1 `panel/NN-*/` format (prompt.md, response-*.md, index.json) — the audit trail is a feature of the product, not of the write-up.
- **O4. Docs:** README with epistemics up front, rubric, prompt templates, reproduction guide. LICENSE: user decision pending (MIT or Apache-2.0 suggested).

## 3. Approaches considered for the criticality core

- **A. Adversarial role rotation (G1) as the spine, traps (G2) + framing audit (G3) as measurement.** Criticality is structural; compliance is measured, not trusted. Cost: ~3× judge calls on Track B. **Recommended.**
- **B. Framing symmetrization only:** every cell scored under paired lenient/skeptical framings; publish midpoint + delta. Cheaper (2×), but it measures compliance without producing adversarial scrutiny — a compliant judge scores compliantly twice.
- **C. Trap-weighted panel only:** keep v1 single-pass scoring, add traps, weight judges by catch rate. Cheapest, but weighting can't rescue an uncritical first pass — it only tells you it was uncritical.

The recommendation is A with B's mechanism demoted to a sampled audit (G3) and C's mechanism kept as a flag-not-weight (G2). The panel consultation presents all three as live options per protocol P2.

## 4. Phasing

- **v2.0:** Layer 1 runner + G1–G5 on the v1 subject set (re-scored) + O1–O4. Success: framing-compliance and trap-catch metrics published; every score survived challenge; a stranger reproduces the run with only API keys.
- **v2.1 (deferred):** D3 difficulty ladder, rebuttal-anticipation pilot, judge weighting decision (needs v2.0 trap data), arbitrary-subject harvest hardening.

## 5. Error handling & testing

- Runner enforces P5/P7 mechanically; malformed or unattributed responses are re-asked, never edited.
- Contract tests carry over from v1 (n/a-never-zero, formula guards, logs verbatim-completeness) plus new ones: trap dossiers never appear in published scores; every published score links a surviving challenge record; cite-check failures block the build.
- All raw calls archived with model version, as in v1.

## 6. Open questions for the panel (exchange 08)

1. Rank options A/B/C (§3); strongest argument against your top choice; name any missing option.
2. Is G1's rotation scheme sound, or does 3-model rotation leak identity (the examiner can often infer who scored)? Propose fixes.
3. Trap design (G2): what trap types would YOU be most likely to miss? (Self-report marked as speculation per P6.)
4. Is the telemetry-first OSS default (O2) the right generalization, or does dropping Track A by default gut the bench?

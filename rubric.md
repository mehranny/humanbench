# HumanBench v1 — Judge Rubric

**Status:** frozen before any judging pass. Published verbatim in the repo and on the page.
**Construct:** publicly observable technical practice — never capability, intelligence, or impact.

## 1. Scale

- Scores are **1–5, anchored** (anchors below). Judge against the anchors, not against the other subjects.
- **`"na"` is mandatory** when the dossier contains insufficient evidence for an element. Never score a 1 for absence of evidence — a 1 is evidence of the *opposite* practice. If you cannot cite a dossier line, the answer is `"na"`.
- **Penalize self-reports lacking specifics.** A STATED claim with no verifiable detail (numbers, artifacts, dates, named consequences) caps at 3 for that piece of evidence. OBSERVED evidence and self-reports with checkable specifics may support higher scores.
- Evidence rows are tagged `(claimType, confidence, date) [element]`. STATED = self-report; OBSERVED = visible in public output; THIRD_PARTY = someone else's account. Weigh OBSERVED > STATED > THIRD_PARTY.

## 2. Conversion

0–100 scale = **(score − 1) × 25**, applied after judging. Judges only ever emit 1–5 or `"na"`.

## 3. Judge rules

1. Score **only from the dossier**. No browsing, no external lookups, no memory-based supplementation.
2. **No name guessing.** Do not attempt to identify the subject; do not let a suspected identity inform any score. If a dossier seems recognizable, score the evidence on the page as if you did not recognize it.
3. **One-line cited justification per cell**, citing dossier evidence line numbers (e.g., "L4, L9: daily agent-directed workflow with hour counts").
4. Subject order and element order are randomized per judge; score in the order given.
5. No deliberation before first-pass scores. Any reconciliation is a separately labeled post-hoc pass.
6. Malformed output → that subject is re-run; judge scores are never hand-edited.

## 4. Baseline: subject-13

Subject-13 is a **synthetic dossier** — a disclosed-as-synthetic composite of a competent senior engineer with an unremarkable public record. It is a **calibration anchor, not a human-performance comparator**. Target ≈ 3 on most elements: it exists to fight grade inflation and anchor the middle of the scale, not to represent any real person or to serve as a "normal human" score.

## 5. The eight evals

Each element: definition, behavioral anchors for scores 1 / 3 / 5, and explicit non-examples (anti-halo). Anchors are judgeable from dossier evidence alone.

### E1 · KnowledgeBench — Layered Knowledge

Deep, chunked, domain-organized knowledge with a personal frontier layer nobody else has.

- **1** — Evidence of surface familiarity only: repeats received framings, no artifact demonstrates internal structure of the domain.
- **3** — Solid command of the established layer: explains standard material correctly, evidence of systematic study (courses completed, canonical results reproduced), but no visible frontier layer of their own.
- **5** — Dossier shows a personal frontier layer with verifiable specifics: original decompositions, named results or framings the field adopted, or hours-level primitives (e.g., hand-inspecting raw data before modeling) that generate knowledge others don't have.
- **Non-examples:** credentials, titles, or employer prestige (not knowledge evidence); fluent vocabulary without an artifact behind it; being widely cited for a team effort with no individually attributable layer.

### E2 · CompressBench — The Compression Loop

Absorb → compress into a minimal artifact → test it in public → the result becomes knowledge nobody else has.

- **1** — Consumes and reshares; no compression artifacts. Long-form output, if any, is summary of others' work without reduction or synthesis.
- **3** — Regular explanatory output (posts, talks, threads) that compresses known material competently; loop closes in public but the artifacts restate more than they reduce.
- **5** — Repeated minimal-artifact compression with verifiable reach or adoption: a canonical explainer, a few-hundred-line reference implementation, a coined term the field uses — and evidence the compression itself produced new understanding.
- **Non-examples:** volume of posting without reduction (output ≠ compression); marketing content for one's own product; private note-taking with no public test.

### E3 · DogfoodEval — Dogfooding

They live inside their own tools and the frontier models, every day.

- **1** — Talks about tools they demonstrably don't use; workflow evidence contradicts stated adoption.
- **3** — Regular, genuine use of their own tools or frontier models in daily work, but as a supplement — the old workflow is still primary.
- **5** — The tool is their primary workflow, with verifiable specifics: uninstalled the IDE, daily hour counts, "no hand-typed code since" a date, percentage-of-output figures that could be checked against public activity.
- **Non-examples:** praising one's own product in marketing or launch material; "we use it internally" without a first-person specific; demo usage produced for content.

### E4 · FeedbackBench — Feedback Velocity

They engineer cheap, fast feedback into everything they do.

- **1** — Long feedback gaps by design: ships or publishes rarely, no visible verification step, learns outcome months later or never.
- **3** — Uses the feedback the environment provides (CI, reviews, replies) consistently, but doesn't build additional loops; verification happens when the process requires it.
- **5** — Builds bespoke feedback machinery with specifics: verification harnesses, eval-first habits, public ship-cadence numbers (e.g., merged-PR counts per day), or an explicit stated rule that outputs must be checkable — visible in practice, not just stated.
- **Non-examples:** merely working at a company with CI; A/B-testing rhetoric with no owned loop; speed without verification (fast shipping alone is not feedback velocity).

### E5 · TasteEval — Taste in Problems

Simple, general, durable. Allergic to unverified complexity.

- **1** — Chases complexity or novelty for its own sake; projects accrete features with no visible simplification pass; problem choices track hype cycles with no durable thread.
- **3** — Sensible problem selection and reasonable simplicity, but no articulated selection principle; the portfolio is competent rather than directional.
- **5** — An explicit, repeatedly applied selection principle with receipts: minimal implementations chosen over frameworks, a single durable problem pursued across years, public statements of the principle matched by the artifact record.
- **Non-examples:** aesthetic minimalism in slides or prose; contrarian takes without a matching body of work; "focus" claimed in interviews while the artifact record shows scatter.

### E6 · ShipBench — Public Artifacts

The artifact is the résumé. The labs scout the work, not the CV.

- **1** — Public record is CV-shaped: titles and affiliations, near-zero inspectable artifacts.
- **3** — A steady public artifact trail (repos, posts, packages, talks) of moderate volume; work is inspectable but the record is intermittent or narrow.
- **5** — Prolific, sustained, inspectable output across years with verifiable magnitude (repo/star/download/archive counts in evidence), where the artifacts themselves plausibly did the career work.
- **Non-examples:** announcement posts about unreleased work; follower count as artifact (audience ≠ artifact); artifacts produced by a team and claimed individually.

### E7 · FailBench — Failure Metabolism

Public wrongness, fast updates. A failure is a noisy sample, not an identity.

- **1** — No acknowledged failures anywhere in the record, or failures reframed as wins; visible defensiveness when wrong.
- **3** — Admits failure when asked or when it's undeniable; updates positions, but post-mortems are thin or private.
- **5** — Self-initiated public post-mortems with specifics: named abandoned projects and why, quantified abandonment rates (e.g., "kills 10–20% of sessions"), position reversals documented by the person themselves.
- **Non-examples:** humblebrag "failures" ("we grew too fast"); vague growth-mindset language with no named failure; criticizing others' failures.

### E8 · LoopBench — Loop-Building

They don't do tasks — they build systems that do tasks while they review.

- **1** — All output is manual, one-off task completion; no evidence of automation or delegation structure.
- **3** — Uses existing automation (agents, CI, bots) competently within someone else's harness; the loop exists but they didn't build it.
- **5** — Builds and operates their own loops with verifiable specifics: parallel-agent orchestration with counts, self-built harnesses that produce reviewed output at a stated cadence, systems that keep producing when the person steps away.
- **Non-examples:** using an AI assistant interactively (that's E3, not E8); describing agent workflows aspirationally with no evidence of operation; automation theater in demo videos.

## 6. Track C channel weights (telemetry)

Three judges proposed channel weights independently; the published weight is the **per-channel median, renormalized** to 100.

| Channel | Fable | GPT-5.6 | Gemini | Median | Renormalized |
|---|---|---|---|---|---|
| Code | 25 | 30 | 20 | 25 | **26.3** |
| Papers | 25 | 20 | 20 | 20 | **21.1** |
| Blog | 15 | 15 | 20 | 15 | **15.8** |
| Talks | 15 | 15 | 20 | 15 | **15.8** |
| Packages | 10 | 10 | 10 | 10 | **10.5** |
| X | 10 | 10 | 10 | 10 | **10.5** |

Median column sums to 95; renormalization divides by 0.95. Raw channel magnitudes are log-scaled before normalization. Composite computed only for subjects with signal in ≥3 channels; below the threshold, per-channel scores only.

## 7. Hero score

heroScore = unweighted mean of the available track summaries. Track A summary: mean over the subject's non-null element scores. Track B summary: mean over the non-null per-element medians of the three judges. Track C summary: the telemetry composite (requires signal in ≥3 of 6 channels; when absent, the mean runs over the remaining tracks). Computed only for subjects with telemetry coverage ≥3; Radford is excluded as the control case regardless of coverage. (Implementation: `scripts/build-scores.mjs`, `heroScore()`.)

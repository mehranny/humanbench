# HumanBench Track D — Model-Native Methods (Pilot)

Track D is the evaluators' own inventions: instruments only a model can operate,
produced in a generative co-design session by the judge panel (Fable 5, GPT-5.6,
Gemini 3.5 Flash). **Track D does not feed the composite.** It is published as a
pilot appendix — "Methods the evaluators invented." The claim is the invention and
the honest pilot, not settled measurement. See the spec:
`docs/superpowers/specs/2026-07-12-humanbench-track-d.md`.

Three methods survived to pilot. The other five were **deferred with reasons**
(memorization artifacts, contamination, or no defensible operationalization) and
are documented in the spec's method pool — a method we could not run honestly is
reported as deferred, not run dishonestly.

## Protocols (verbatim from the spec)

**D1 (per subject):** input = the subject's core framework (from cards.ts
capabilities + claims). Fable translates it into an assigned orthogonal domain
(rotated per subject from: municipal water systems, medieval guild economics,
coral reef ecology, orchestral rehearsal practice) under a 150-word budget. Gemini
reconstructs the original framework from the translation alone (no subject
identity). Codex scores reconstruction fidelity vs the original 0-100 with
justification. Report per-subject fidelity + the translation artifacts.

**D2 (per subject):** target = one held-out verbatim quote from claims.json.
Condition A (fame baseline): a model writes 2 fake quotes given ONLY the subject's
name and role. Condition B (corpus): same but given 5 other verbatim quotes (no
name). The other two models each pick the real quote from the 3-candidate lineup
(blind, order-shuffled, per condition). Imitability = detection failure rate; the
A→B delta separates fame from corpus-derived imitability.

**D3 (per subject):** 2 core stated principles; 4 generated counterfactual
stressors each (one model generates); the other two models independently answer
"does the principle still yield a specific, non-contradictory implication in this
world?" (yes/no + one line). Integrity = fraction upheld with cross-judge
agreement.

**D4 (per subject — collaborator-proposed, the first Track D instrument not
authored by a model):** 2 publicly-available prose passages (blog/essay, NOT
interview transcripts) per subject, date + URL recorded. Per passage, the GENERATOR
(rotated across Fable / Gemini / Codex) reads paragraph N and writes its own best
paragraph N+1 BLIND to the author's actual N+1. A memorization guard computes 8-gram
overlap between the generation and the author's actual paragraph (>40% = RECALL,
excluded, recorded as contamination). The two non-generator models then JUDGE blind:
[context, continuation A, continuation B] with author/model order shuffled (recorded
seed), picking the better on idea advance / specificity / surprise. Finally the
GENERATOR sees the author's actual and self-reports impressed / level /
underwhelmed + one line why. Scores: **duelWinRate** (fraction of blind judge votes
the author's real continuation won), **impressedRate** (generator self-reports),
**contamination count**. Subjects with no continuable long-form prose (Goodside,
Carmack, Sutskever, Radford) are recorded as instrument-not-applicable.

## Epistemics (verbatim from the spec)

These are model-relative measurements of public-output structure: novelty relative
to a model distribution, simulation sample-efficiency, structural coherence under
abstraction, counterfactual robustness. They do not measure intelligence, ability,
moral worth, causal authorship, or impact. Scores vary by model, version, prompt,
and the degree to which a person is already represented in training data. We
publish protocols, per-model provenance, and failure cases — not a single objective
leaderboard. Deferrals are published with reasons; a method we could not run
honestly is reported as such, not run dishonestly.

## Cross-model role assignments (this pilot)

| Method | Generate / write | Reconstruct / detect / judge |
|---|---|---|
| D1 | Fable (translate) | Gemini (reconstruct) → Codex (score) |
| D2 | Fable (write 2 fakes/condition) | Gemini + Codex (detect, blind) |
| D3 | Fable (4 counterfactuals/principle) | Gemini + Codex (judge, blind) |
| D4 | Fable / Gemini / Codex (generate N+1, **rotated** per passage) | the two non-generator models (judge, blind) + the generator (self-report) |

D4 is the exception to the fixed-role rule: its generator role rotates across all
three models per passage (global passage index mod 3), because the instrument's
question — can the author out-write the model's best attempt — is only meaningful if
no single model is always the one being tested. The two judges are always the two
models that did NOT generate, so no model ever judges its own continuation, and the
self-report is by the generator. Roles are otherwise fixed so that:
(a) D2's A→B delta is measured within a
single, consistent writer (isolating the fame-vs-corpus information change, not a
model swap), and (b) all detection/scoring/judging is deterministic and
re-runnable. All three models appear across the track; each protocol uses ≥2
distinct models in distinct roles.

## Honesty / blinding

- **D1 reconstruction** (Gemini) sees the translation only — no subject name, no
  origin domain. Codex scoring sees the original framework with the subject's name
  redacted to `[SUBJECT]`.
- **D2** condition-A writer sees ONLY name+role; condition-B writer sees 5 corpus
  quotes and NO name (dispatched as separate blind agents, coded `S1..S12`).
  Detector lineups are order-shuffled with a **recorded seed** (`seedFor()` in
  `lib/plan.mjs`) and carry no identity.
- **D3** judges see the redacted principle + counterfactual only.
- **D4** the generator writes N+1 blind to the author's actual N+1; the two judges
  see [context, A, B] with author/model order shuffled by a recorded per-passage
  seed (`seedFor(\`<id>|D4|duel\`)` in `lib/d4plan.mjs`) and no authorship labels;
  the memorization guard (8-gram overlap >40% = RECALL) excludes near-verbatim
  recall from scoring and records it as a contamination event. In this pilot run all
  16 blind generations scored 0% overlap (0 contamination) — every duel is a genuine
  composition. Subjects without a continuable prose corpus are recorded as
  instrument-not-applicable in `raw/d4-corpus.json._notApplicable`, never fabricated.
- Subjects with fewer than 6 quotes get a reduced corpus (recorded as
  `corpusCount`): Wei=4, Goodside=3. No subject is missing both D2 conditions.
- Any repeated API failure for a subject is recorded as a `gap` in `results.json`,
  never fabricated.

## D3 pilot subset

Spec allows pilot scale. D3 ran for 6 subjects: **Karpathy, Cherny, Willison,
Hotz, Sutskever, Askell** — the three highest telemetry-composite subjects with
hero scores (Karpathy, Cherny, Willison) plus Hotz, Sutskever, Askell for coverage
spread: all four rotated D1 domains are represented and the subset spans profile
types (builder, systems hacker, research-lab founder, alignment researcher).

## Layout / re-running

```
trackd/
  lib/plan.mjs        canonical deterministic plan (inputs, domains, seeds, roles)
  lib/models.mjs      Gemini (raw API) + Codex (exec) call helpers, records raw
  d1-roundtrip.mjs    D1: Gemini reconstruct + Codex score
  d2-imitability.mjs  D2: seeded lineups + Gemini/Codex detection
  d3-counterfactual.mjs D3: Gemini/Codex blind judging
  lib/d4plan.mjs      D4 plan: corpus loader, generator rotation, duel seeds, guard
  d4-generate.mjs     D4 phase 1: continuations + memorization guard + blinded duels
  d4-judge.mjs        D4 phase 2: blind judges + generator self-report + scoring
  aggregate.mjs       builds results.json + summary
  raw/                every model call's raw output + modelVersion; fable-*.json
                      hold the pre-generated Fable-role artifacts; d4-corpus.json
                      holds the fetched prose passages (context N + author N+1)
  results.json        per-subject per-method scores, artifacts, provenance
```

Re-run: `export GEMINI_API_KEY=...` then
`node d1-roundtrip.mjs && node d2-imitability.mjs && node d3-counterfactual.mjs && node d4-generate.mjs && node d4-judge.mjs && node aggregate.mjs`.
D2/D3/D4 checkpoint per-subject / per-passage progress to `raw/d2-state.json` /
`raw/d3-state.json` / `raw/d4-gen-state.json` + `raw/d4-state.json` and skip
completed items on re-invocation, so an interrupted run resumes where it stopped
(delete the state file to force a fresh full run). D4's generator rotation includes
Fable, so `d4-generate.mjs` consumes `raw/fable-d4-gen.json` and `d4-judge.mjs`
consumes `raw/fable-d4-judge.json` + `raw/fable-d4-selfreport.json` (dispatched Fable
subagent artifacts); the corpus itself is in `raw/d4-corpus.json`.
The Fable-role artifacts in `raw/fable-*.json` were produced by dispatched Fable
(Claude) subagents; regenerating them requires re-dispatching those agents (the
scripts consume the saved JSON so the Gemini/Codex legs are fully reproducible).

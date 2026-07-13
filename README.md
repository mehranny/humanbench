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

Dossier text is aggregate-only by construction — harvest emits counts and patterns, never handles,
usernames, or repo names — but blinding of public figures is inherently best-effort: a judge may
still recognize a distinctive telemetry pattern (a famous release cadence, a well-known project's
shape) even with no identifying string present. We disclose this rather than claim perfect blinding.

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
(enforced by a runtime guard and a test). This benchmark does not measure capability, intelligence,
or real-world impact — only what is publicly observable about practice.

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

v1 is preserved: this repo's history and `data/` retain the original v1 run and self-audit
unmodified. v2 does not delete or overwrite v1 data — it supersedes v1's methodology, not its record.

Scores measure public evidence, not ability.

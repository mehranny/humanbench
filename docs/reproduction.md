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

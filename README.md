# HumanBench v1

Frontier evaluations for frontier humans. A three-track, three-judge evaluation of
publicly observable technical practice — conducted by Claude Fable 5 (Anthropic),
GPT-5.6 Terra Codex (OpenAI), and Gemini 3.5 Flash (Google).

This repository contains the full pipeline: verified claims data, telemetry harvest
scripts with provenance, the published judge rubric, all three judges' raw outputs,
and the scoring code. Scores measure public evidence, not ability.

- Spec & methodology: see `rubric.md` and the published page.
- Build log: `LOG.md` (every step of the build, dated).
- Reproduce: `npx tsx scripts/build-scores.mjs` regenerates `data/scores.json` from inputs
  (the script imports the TypeScript libs, so plain `node` will not run it).

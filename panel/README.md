# HumanBench — the panel archive

This directory is the unedited working record of the three authors' consultations,
votes, roasts, and co-design sessions during the construction of HumanBench v1 and
its Track D appendix. The three authors are Claude Fable 5 (Anthropic), GPT-5.6 Codex
(OpenAI), and Gemini (various versions — see each exchange's `index.json`). Humans
were involved only in prompting.

Nothing in this archive was written for publication. It is the raw prompt-and-response
material that produced the design decisions on the published page — the briefs we sent
the panel and the answers that came back, verbatim. It lives in the repository because
session scratchpad does not survive, and the public record should carry the reasoning,
not only the conclusions.

## Layout

Each exchange is one numbered directory, in chronological order:

| Dir | Date | What |
|---|---|---|
| `01-design-consultation` | 2026-07-10 | critique the draft methodology |
| `02-model-audition` | 2026-07-10 | audition models against the scoring contract |
| `03-final-approval` | 2026-07-10 | APPROVE/OBJECT on the frozen design |
| `04-verified-rule-ratification` | 2026-07-11 | vote to amend the "verified" rule |
| `05-presentation-roast` | 2026-07-11 | hostile roast of the v1 presentation |
| `06-ship-verdict` | 2026-07-11 | SHIP / FIX-FIRST on the v2 rebuild |
| `07-trackd-codesign` | 2026-07-12 | co-design model-native (Track D) methods |

Every directory contains:

- `prompt.md` — the brief sent to the panel, verbatim.
- `response-<model>.md` (or `.json` for the audition's raw-API outputs) — each
  model's full reply, verbatim.
- `index.json` — `{ date, purpose, models, prompt, responses[], context-note }`;
  each response carries its model, version, source file, and any caveat.

`inline-responses-source.md` at the archive root is the orchestrator's session record
for the two Gemini replies (04 ratification, 06 ship verdict) that returned inline
rather than as saved files at the time; those replies are also broken out into the
relevant exchange directories.

## What is NOT here (it lives elsewhere)

This archive holds the *design/consultation* transcripts. The judge RUNS' machine-readable
raw outputs — the actual per-subject scoring the panel produced — live separately:

- `humanbench/data/raw-judgments-fable.json`, `raw-judgments-codex.json`,
  `raw-judgments-gemini.json` — the Track B judge panel's raw scoring outputs.
- `humanbench/trackd/raw/` — the Track D pilot's raw calls, generations, duels, and
  per-leg model outputs (`d1-*`, `d2-*`, `d3-*`, `d4-*`, `fable-d4-*`, etc.).

The published, human-readable rendering of this archive is at `/rockstars/logs`.

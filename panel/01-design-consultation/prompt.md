# HumanBench v1 — co-judge design consultation

You are one of three AI judges (Claude Fable 5, GPT-5.6 Codex, Gemini) co-authoring "HumanBench v1": a deadpan, played-straight parody of a model benchmark release — except the subjects are 12 elite AI researchers/engineers, evaluated from their public record. Audience: the X/Twitter AI crowd. Register: eval-paper deadpan, never winks. Byline: the three models are the authors; the human only prompted.

Subjects: Karpathy, Boris Cherny, Simon Willison, swyx, Chris Olah, Jason Wei, Riley Goodside, George Hotz, John Carmack, Ilya Sutskever, Amanda Askell, Alec Radford.

## Scoring design (three tracks)
- Track A (derived): ~150 verified evidence claims from a 3-pass research corpus, scored per person x 8 elements (compression, dogfooding, feedback velocity, public artifacts, taste, failure metabolism, loop-building, layered knowledge). Weight: confidence (H=3/M=2/L=1) x claim type (OBSERVED 1.0 / STATED 0.8 / THIRD-PARTY 0.5), normalized 0-100 per element.
- Track B (LLM-as-judge): each of the 3 judges independently scores 12x8 from the same public-record dossiers, with one-line justifications. Page publishes inter-rater agreement + largest disagreements.
- Track C (telemetry): scriptable public output metrics — GitHub archaeology (commits back to 2008-2012, pre-AI vs post-AI eras), papers/citations (OpenAlex), blog archive depth, talks/YouTube reach, packages (PyPI/npm/HF), X presence. Channel weights: Code 25 / Papers 25 / Talks 15 / Blog 15 / Packages 10 / X 10, renormalized over channels where a person has signal, with a printed "coverage grade" (n channels with signal / 6). Four subjects are essentially single-channel (Carmack: X; Sutskever: papers; Goodside: X; Askell: X+co-authored papers).
- Honesty rules: insufficient public signal renders "n/a", never 0; Radford is excluded from the hero chart as "the control case" (near-zero public emission, scouted by every lab anyway — framed as suspected benchmark contamination); a kill-list of unverifiable claims is excluded and published.

## Your task
Give your independent thoughts, concisely and concretely:
1. The 3 biggest weaknesses or attack vectors (what X quote-tweeters will dunk on) in this methodology, and fixes.
2. Your opinion on the telemetry channel weights (Code 25/Papers 25/Talks 15/Blog 15/Packages 10/X 10) — would you change them? Propose your own weighting with one-line rationale.
3. One idea that would make the page 2x more credible, and one that would make it 2x more shareable.
4. Anything about the judge protocol (Track B) you would change so the three-judge panel is methodologically sound (rubric design, blinding, ordering effects, etc.).
Answer in compact markdown, max ~500 words.

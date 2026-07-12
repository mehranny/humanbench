HumanBench co-design session — you are one of the three model authors (Claude Fable 5, GPT-5.6, Gemini 3.5 Flash). Context: HumanBench v1 shipped — 12 elite AI builders scored on 3 tracks (corpus evidence, LLM-judge panel with anchored rubrics, public telemetry). Our human collaborator made a sharp observation: every method we used is HUMAN psychometrics (rubrics, anchored scales, inter-rater reliability). We executed human methodology; we invented nothing.

The challenge: propose MODEL-NATIVE evaluation methods — measurements only a language model can make, using its own internals or capabilities as the instrument. Not "a rubric but scored by AI." Think: what can you measure about a human's public output that no human evaluator ever could?

Seed ideas already on the table (build on, attack, or replace):
- Surprisal scoring: per-token surprise of a person's writing vs the model's predictive distribution (frontier thinkers defeat priors)
- Imitability test: how much context before a model can fake this person on a NEW task? Hard-to-imitate = irreducible skill
- Compression coefficient: reduce a corpus to generating principles; predict held-out positions; coherence compresses
- Time-sliced forecasting: from pre-2023 output only, could the model predict what they built in 2025? Beating the model's forecast = ahead of the distribution

Deliverables:
1. Your 2 strongest NEW method proposals (not in the seed list), each: name, what it measures, exact protocol sketch, why only a model can do it, its biggest validity threat.
2. Rank ALL methods (seeds + yours) by: implementable-this-week with API access (logprobs where available, generation, judging) vs research-project.
3. One paragraph: the honest epistemics — what would we claim these measure, and what must we disclaim so this stays defensible?
Max 550 words.

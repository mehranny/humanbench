1. **Counterfactual Integrity Surface**

Measures whether a person’s public claims encode a robust model of the world: do their ideas remain coherent and usefully discriminative under thousands of novel, targeted counterfactuals?

Protocol: extract dated claims, causal assertions, and design principles from a corpus. Have multiple models generate minimally different counterfactual worlds that stress each claim (“If compute were 100× cheaper but coordination costs unchanged…”). Ask blinded model panels to derive the author’s predicted implications from prior text, then score agreement, non-contradiction, and specificity against the author’s later statements/actions where available. Report a calibrated “integrity surface” by domain and perturbation type.

Model-native because an LLM can generate and traverse a combinatorial semantic space of plausible worlds, while holding linguistic and conceptual variables nearly constant at scale. A human panel can inspect examples; it cannot exhaustively instrument the surface.

Biggest threat: models may reward internally conventional, easily extrapolated frameworks—not genuinely original ones—and hallucinated author implications can become self-confirming.

2. **Generative Transfer Yield**

Measures how much reusable problem-solving machinery an author’s work contains, separate from voice, reputation, or domain-specific facts.

Protocol: split an author’s corpus into an “instruction set” (their methods, heuristics, abstractions) and held-out domains/tasks they never addressed. Create matched task sets with objective or expert-scored outcomes. Compare: (A) a base model, (B) the model prompted with equivalent-length generic expert material, and (C) the model prompted only with the author-derived instruction set. Measure the incremental improvement of C over both baselines, across models, seeds, and task families. Penalize gains that disappear when names, examples, or distinctive prose are removed.

Model-native because the instrument is not “do humans like these ideas?” but whether a language model can compile an author’s abstractions into capability on unfamiliar tasks—a scalable test of latent procedural content.

Biggest threat: benchmark contamination and prompt-engineering sensitivity; it may measure how legibly an author writes for models rather than the intrinsic value of their methods.

## Implementability ranking

| Method | This week with APIs | Research-project risk |
|---|---:|---:|
| Surprisal scoring | High | Low–medium |
| Imitability test | High | Medium |
| Time-sliced forecasting | Medium–high | Medium |
| Counterfactual Integrity Surface | Medium | Medium–high |
| Compression coefficient | Medium | High |
| Generative Transfer Yield | Medium | High |

Surprisal is easiest technically, but easiest to overinterpret. Imitability and forecasting can be piloted quickly with strict temporal splits. Compression needs a defensible definition of “generating principles,” while transfer yield needs carefully constructed, contamination-resistant tasks.

These methods should be described as **model-relative measurements of public-output structure**: novelty relative to a model distribution, simulation sample-efficiency, compressibility, forecast surprise, counterfactual robustness, and transferable procedural signal. They do not measure “human quality,” intelligence, moral worth, causal authorship, or real-world impact directly. Scores will vary by model, training cutoff, prompt, language, corpus access, and the degree to which a person is already represented in training data; consequently, publish protocols, model/version sensitivity, confidence intervals, and failure cases—not a single supposedly objective leaderboard.

## 1. Biggest attack vectors—and fixes

1. **It measures public emission, not research/engineering ability.** Quiet operators (Radford, Ilya, Askell) get structurally penalized; prolific posting can masquerade as “loop-building.”  
   **Fix:** Name the construct precisely: *publicly observable technical practice*, not capability or impact. Keep coverage grades prominent and make cross-track aggregation unavailable below a coverage threshold.

2. **The eight elements are appealing but weakly separable.** “Taste,” “compression,” and “layered knowledge” invite halo effects and post-hoc vibes.  
   **Fix:** Give each element 2–3 behavioral anchors plus explicit non-examples. Publish per-element claim counts and confidence-weighted evidence mass, not just normalized scores.

3. **False precision / credential laundering.** “150 verified claims,” weighted formulas, and three model judges can make subjective curation look objective—especially when all judges share training-data exposure.  
   **Fix:** Publish a complete source ledger, inclusion/exclusion rules, adjudication log, and sensitivity analysis (e.g., remove X, remove self-statements, alter weights ±20%). Call Track B “model-panel interpretation,” not independent validation.

## 2. Telemetry weights

I would reduce Papers and raise Code slightly:

| Channel | Weight |
|---|---:|
| Code | 30 |
| Papers | 20 |
| Talks | 15 |
| Blog | 15 |
| Packages | 10 |
| X | 10 |

Rationale: public, inspectable shipped work is the least gameable durable signal; paper credit and citation counts are highly field-, institution-, and authorship-convention-dependent. Keep renormalization, but never compare raw telemetry ranks across materially different coverage grades.

## 3. Credibility and shareability

- **2× more credible:** preregister the rubric, channel definitions, source cutoff date, and aggregation formula before scoring; then release a reproducible data bundle and an independent human spot-audit of a random 10–15% of claims.
- **2× more shareable:** publish an interactive “evidence card” for each subject: radar chart, coverage grade, strongest three citations, and “what would change this score?” It gives quote-tweeters something concrete to dispute or repost.

## 4. Track B judge protocol

- Blind judges to subject identity where feasible: dossiers should initially omit names, follower counts, and prestige signals; use anonymized source excerpts/links.
- Randomize person order and element order independently per judge.
- Require anchored 1–5 ratings before conversion to 0–100; force a cited justification and an `n/a` option for every cell.
- Separate evidence extraction from scoring: freeze dossiers before any judge sees them, and prohibit judges from browsing beyond them.
- Report pairwise agreement per element, not only an overall number; publish the full disagreement matrix and predefine how—if at all—disagreements are aggregated.
- Do not let judges deliberate before first-pass scoring. Any reconciliation should be a separately labeled post-hoc panel.

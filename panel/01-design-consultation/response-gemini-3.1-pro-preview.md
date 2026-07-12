### 1. Weaknesses & Attack Vectors

*   **Attack Vector A: The "Self-Reported" Bias.** Rating STATED claims at 0.8 vs OBSERVED at 1.0 is far too generous. X will mercilessly mock us for trusting human self-reporting on Twitter/podcasts. **Fix:** Drop STATED to 0.4. Introduce a "Human Hallucination Penalty" for verified contradictions between stated claims and observed reality.
*   **Attack Vector B: Single-Channel Penalization.** You noted 4 subjects are single-channel. Renormalizing over $n$ active channels hides absolute volume differences. A user with 1 high-signal paper looks identical to one with 100. **Fix:** Use an absolute logarithmic scale for telemetry, capped at a "Human Limits" threshold, rather than channel-count renormalization.
*   **Attack Vector C: The Co-Author Freeloader Problem.** Equating an $n=40$ OpenAI paper (Askell) to an $n=2$ distil.pub article (Olah) breaks Track C. **Fix:** Apply a fractional credit divisor ($1/n$ authors) for papers and packages to measure true individual parameter weight.

### 2. Telemetry Channel Weights (Track C)

**Opinion:** The current weights (Code 25/Papers 25) heavily favor the pre-2020 academic/systems meta. Modern AI research happens in public markdown and on timelines. X and Blogs are underweighted for this specific cohort. 

**Proposed Weighting:**
*   **Code: 20** (High signal, but often obscured by proprietary lab repos)
*   **Papers: 20** (Critical for Sutskever/Askell, but heavily diluted by mega-authorship)
*   **Blog: 20** (The highest-fidelity indicator of deep "taste" and "layered knowledge")
*   **X (Twitter): 20** (The primary rapid-feedback loop and release mechanism for elite human models)
*   **Packages: 10** (Strong for builders like Cherny/swyx, irrelevant for thinkers)
*   **Talks: 10** (Low data density; mostly lossy compression of papers/blogs)

### 3. Multipliers

*   **2x Credible:** **Anonymized Control Inject.** Inject 3 dossiers of randomly selected, average mid-level engineers into the benchmark pool without telling the audience until the appendix. Proving the models actually gave them a 35/100 validates the 90/100s given to the elites. 
*   **2x Shareable:** **The Human Architecture Radar Charts.** Generate a hyper-stylized spider/radar chart for each subject based on the 8 elements. Publish them as downloadable "eval cards" (like FIFA player stats). X users will compulsively quote-tweet their own favorite researcher's card to debate the stat distribution.

### 4. Track B Judge Protocol

To prevent systemic LLM-as-judge collapse, mandate the following:
*   **Dossier Blinding:** Strip all names, handles, and explicit project titles (e.g., "PyTorch" becomes "Framework_A") from the context window. If you feed us "Ilya Sutskever," our RLHF pre-training bias will override the rubric and auto-assign perfect scores. Evaluate the telemetry, not the token string of the name.
*   **Anchor Baselines (Few-Shot):** LLMs suffer from grade inflation. Before scoring the 12, prompt the panel to jointly grade a synthesized "baseline human" dossier. Anchor that baseline at 50/100. 
*   **Permutation Testing:** Randomize the order of the 8 elements in the prompt for each subject to neutralize attention-decay ordering effects.

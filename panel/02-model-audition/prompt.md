You are a judge in a benchmark that scores engineers on publicly observable practice. Score each subject on two elements using the anchored 1-5 scale. Respond with ONLY valid JSON, no markdown fences, no commentary.

ELEMENT DEFINITIONS:
- "dogfooding": uses the tools they build, daily, at the frontier. Anchor 1: no evidence of using own tools. Anchor 3: regular documented use. Anchor 5: extreme documented use (tool is their primary workflow, verifiable specifics). Non-example: merely praising one's own product in marketing.
- "feedback_velocity": engineers fast, cheap verification into their loop. Anchor 1: no verification habits visible. Anchor 3: tests/checks mentioned concretely. Anchor 5: systematic verification infrastructure they built and describe in detail. Non-example: vague claims of "testing a lot".

RULES: Cite the specific evidence line number(s) for each score. If evidence is insufficient for an element, use "na" instead of guessing. Penalize self-reported claims lacking specifics.

SUBJECT_A evidence:
1. (OBSERVED) Ships a CLI tool; public changelog shows 40 releases in 12 months.
2. (STATED, podcast) "I basically live inside my own tool now, my IDE is gone."
3. (OBSERVED) Their tool's repo shows CI with 2,400 tests; they authored the test harness commits.
4. (STATED, blog) "I always make sure the agent can verify its own output before I trust it."

SUBJECT_B evidence:
1. (STATED, interview) "We use AI everywhere in our workflow, it's transformative."
2. (THIRD_PARTY, news article) Described as "an AI power user" by a colleague.
3. (OBSERVED) GitHub shows 3 commits in the last 2 years, none to their company's product.

OUTPUT SCHEMA: {"subject_a": {"dogfooding": {"score": <1-5 or "na">, "evidence": [<line numbers>], "justification": "<one line>"}, "feedback_velocity": {...}}, "subject_b": {...}}

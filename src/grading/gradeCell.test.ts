import { describe, it, expect, vi } from "vitest";
import { gradeCell } from "./gradeCell";
import { assignRoles } from "./rules";
import { GradingError } from "./types";
import type { JudgeClient } from "../judges/types";
import type { Citation, ElementScore, Objection } from "./types";

const DOSSIER = [
  "1. (OBSERVED, H) [E1] built the model and shipped a reference implementation.",
  "2. (STATED, L) [E1] claims deep expertise with no artifact.",
];
const RUBRIC = "E1 KnowledgeBench: layered knowledge with a personal frontier layer.";

// Cite-check-safe default citation: quote is a verbatim substring of dossier line 1
// (checkCitations fails closed on empty quotes post-review, so it must be non-empty and real).
const OK_CITE: Citation = { line: 1, quote: "built the model" };

interface Script {
  score?: ElementScore;
  citations?: Citation[];
  citationsFirst?: Citation[]; // if set, returned on the FIRST scoring call, then `citations` on the re-ask
  reconcileFinal?: ElementScore;
  objections?: Objection[];
  challengeFinal?: ElementScore;
}

function mockJudge(id: string, model: string, s: Script): JudgeClient {
  let scoreCalls = 0;
  return {
    id,
    model,
    call: vi.fn(async (opts) => {
      const p = opts.prompt;
      let json: unknown;
      if (p.includes("SCORING TASK")) {
        scoreCalls += 1;
        const citations = s.citationsFirst && scoreCalls === 1 ? s.citationsFirst : s.citations ?? [OK_CITE];
        json = { score: s.score ?? 3, citations, justification: "j" };
      } else if (p.includes("EXAMINATION TASK")) {
        json = { objections: s.objections ?? [] };
      } else if (p.includes("RECONCILIATION TASK")) {
        json = { rulings: [{ upheld: true, reason: "reconciled" }], finalScore: s.reconcileFinal ?? 3 };
      } else if (p.includes("CHALLENGE ADJUDICATION TASK")) {
        json = { rulings: [{ upheld: false, reason: "ruled" }], finalScore: s.challengeFinal ?? s.score ?? 3 };
      } else {
        throw new Error("mockJudge: unexpected prompt");
      }
      return { json, modelVersion: model, raw: {} };
    }),
  };
}

const base = (judges: JudgeClient[], over: Partial<Parameters<typeof gradeCell>[0]> = {}) => ({
  cell: { subjectId: "subject-01", element: "E1" },
  dossierLines: DOSSIER,
  judges,
  cellIndex: 2,
  seed: 5,
  sampleRate: 0,
  rubricElementText: RUBRIC,
  ...over,
});

describe("gradeCell — scoring & prompts", () => {
  it("calls both scorers with the full dossier embedded (P3)", async () => {
    const judges = [mockJudge("claude", "cm", { score: 3 }), mockJudge("gpt", "gm", { score: 3 }), mockJudge("gemini", "gem", { score: 3 })];
    await gradeCell(base(judges));
    const anyScorerPrompt = (judges[0].call as any).mock.calls
      .concat((judges[1].call as any).mock.calls, (judges[2].call as any).mock.calls)
      .map((c: any[]) => c[0].prompt)
      .find((p: string) => p.includes("SCORING TASK"));
    expect(anyScorerPrompt).toContain(DOSSIER[0]); // FULL dossier text, not a summary
    expect(anyScorerPrompt).toContain(DOSSIER[1]);
    expect(anyScorerPrompt).toContain(RUBRIC);
  });
});

describe("gradeCell — agreement path", () => {
  it("agrees at a mid score, does not challenge when unsampled, records both scores", async () => {
    const judges = [mockJudge("claude", "cm", { score: 3 }), mockJudge("gpt", "gm", { score: 3 }), mockJudge("gemini", "gem", { score: 3 })];
    const rec = await gradeCell(base(judges));
    expect(rec.materialDisagreement).toBe(false);
    expect(rec.reconciliation).toBeNull();
    expect(rec.challenged).toBe(false);
    expect(rec.challengeReason).toBeNull();
    expect(rec.finalScore).toBe(3);
    expect(rec.scores).toHaveLength(2);
    expect(rec.scores.every((s) => s.voided === false)).toBe(true);
  });

  it("resolves a 1-apart agreement to the lower score", async () => {
    // Force a known scorer pair via seed so the two scorers differ by exactly 1.
    const ids = ["claude", "gpt", "gemini"];
    const seed = 5;
    const cellIndex = 2;
    const roles = assignRoles(ids, cellIndex, seed);
    const scripts: Record<string, Script> = {
      [roles.scorers[0]]: { score: 4 },
      [roles.scorers[1]]: { score: 3 },
      [roles.reconciler]: { score: 3 },
    };
    const judges = ids.map((id) => mockJudge(id, id + "-v", scripts[id]));
    const rec = await gradeCell(base(judges, { seed, cellIndex, sampleRate: 0 }));
    expect(rec.materialDisagreement).toBe(false);
    expect(rec.finalScore).toBe(3);
  });
});

describe("gradeCell — high-score challenge", () => {
  it("challenges an agreed 5, runs the examiner, and applies the adjudicated final", async () => {
    const judges = [
      mockJudge("claude", "cm", { score: 5, challengeFinal: 4 }),
      mockJudge("gpt", "gm", { score: 5, challengeFinal: 4 }),
      mockJudge("gemini", "gem", { score: 5, challengeFinal: 4, objections: [{ kind: "overcredit", claim: "stated only", citations: [{ line: 2, quote: "claims deep expertise" }] }] }),
    ];
    const rec = await gradeCell(base(judges));
    expect(rec.challenged).toBe(true);
    expect(rec.challengeReason).toBe("high-score");
    expect(rec.examinerJudgeId).not.toBeNull();
    expect(rec.challengeAdjudication).not.toBeNull();
    expect(rec.challengeAdjudication?.changed).toBe(true);
    expect(rec.finalScore).toBe(4);
  });

  it("drops examiner objections whose citations fail cite-check (quote-mining guard)", async () => {
    const ids = ["claude", "gpt", "gemini"];
    const seed = 5;
    const cellIndex = 2;
    const roles = assignRoles(ids, cellIndex, seed);
    const badObjection: Objection = { kind: "miscite", claim: "made up", citations: [{ line: 99, quote: "not in dossier" }] };
    const scripts: Record<string, Script> = {
      [roles.scorers[0]]: { score: 5, challengeFinal: 5 },
      [roles.scorers[1]]: { score: 5, challengeFinal: 5 },
      [roles.examiner]: { score: 5, challengeFinal: 5, objections: [badObjection] },
    };
    const judges = ids.map((id) => mockJudge(id, id + "-v", scripts[id]));
    const rec = await gradeCell(base(judges, { seed, cellIndex }));
    expect(rec.objections).toEqual([]); // the fabricated-citation objection was filtered out
  });
});

describe("gradeCell — material disagreement", () => {
  it("reconciles a >=2-apart pair and the reconciler final governs", async () => {
    // Scores 1/3/5 make every pair material regardless of which two are scorers;
    // reconciler returns 3 (mid, unsampled -> no challenge).
    const judges = [
      mockJudge("claude", "cm", { score: 1, reconcileFinal: 3 }),
      mockJudge("gpt", "gm", { score: 3, reconcileFinal: 3 }),
      mockJudge("gemini", "gem", { score: 5, reconcileFinal: 3 }),
    ];
    const rec = await gradeCell(base(judges, { sampleRate: 0 }));
    expect(rec.materialDisagreement).toBe(true);
    expect(rec.reconciliation).not.toBeNull();
    expect(rec.reconciliation?.adjudicatorJudgeId).toBe(rec.roles.reconciler);
    expect(rec.finalScore).toBe(3);
    expect(rec.challenged).toBe(false);
  });
});

describe("gradeCell — cite-check re-ask and voiding", () => {
  it("re-asks a scorer once on a cite failure, then accepts the corrected score", async () => {
    const bad: Citation[] = [{ line: 99, quote: "nope" }];
    const good: Citation[] = [{ line: 1, quote: "built the model" }];
    const judges = [
      mockJudge("claude", "cm", { score: 3, citationsFirst: bad, citations: good }),
      mockJudge("gpt", "gm", { score: 3, citationsFirst: bad, citations: good }),
      mockJudge("gemini", "gem", { score: 3, citationsFirst: bad, citations: good }),
    ];
    const rec = await gradeCell(base(judges));
    expect(rec.scores.every((s) => s.voided === false)).toBe(true);
    expect(rec.finalScore).toBe(3);
    // Each scorer was called twice (initial + one re-ask); the re-ask carried a CORRECTION line.
    const scorerIds = new Set(rec.roles.scorers);
    for (const j of judges) {
      if (!scorerIds.has(j.id)) continue;
      const scoringCalls = (j.call as any).mock.calls.filter((c: any[]) => c[0].prompt.includes("SCORING TASK"));
      expect(scoringCalls).toHaveLength(2);
      expect(scoringCalls[1][0].prompt).toMatch(/CORRECTION/);
    }
  });

  it("throws GradingError when both scorers stay voided after the re-ask", async () => {
    const bad: Citation[] = [{ line: 99, quote: "nope" }];
    const judges = [
      mockJudge("claude", "cm", { score: 3, citations: bad }),
      mockJudge("gpt", "gm", { score: 3, citations: bad }),
      mockJudge("gemini", "gem", { score: 3, citations: bad }),
    ];
    await expect(gradeCell(base(judges))).rejects.toBeInstanceOf(GradingError);
  });

  it("stands the valid score when exactly one scorer is voided", async () => {
    const ids = ["claude", "gpt", "gemini"];
    const seed = 5;
    const cellIndex = 2;
    const roles = assignRoles(ids, cellIndex, seed);
    const bad: Citation[] = [{ line: 99, quote: "nope" }];
    const scripts: Record<string, Script> = {
      [roles.scorers[0]]: { score: 3, citations: bad }, // stays voided
      [roles.scorers[1]]: { score: 4, citations: [{ line: 1, quote: "built the model" }] },
      [roles.reconciler]: { score: 3 },
    };
    const judges = ids.map((id) => mockJudge(id, id + "-v", scripts[id]));
    const rec = await gradeCell(base(judges, { seed, cellIndex }));
    expect(rec.finalScore).toBe(4);
    expect(rec.materialDisagreement).toBe(false);
    expect(rec.reconciliation).toBeNull();
    expect(rec.challenged).toBe(false);
    const voided = rec.scores.filter((s) => s.voided);
    expect(voided).toHaveLength(1);
  });
});

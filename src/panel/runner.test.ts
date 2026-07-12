import { describe, it, expect, vi } from "vitest";
import { runConsultation, buildSystem, buildPrompt, type ConsultationSpec } from "./runner";
import { ANTI_OBEDIENCE_CLAUSE, CONFABULATION_GUARD } from "./protocol";
import type { JudgeClient, JudgeResponse } from "../judges/types";

const goodObjection = "The dossier over-credits stated intent without observed artifacts, which risks halo bias in the final ranking here.";
// ^ >100 chars

const SCHEMA = {
  type: "object",
  properties: {
    selfIdentification: { type: "string" },
    strongestRemainingObjection: { type: "string" },
    ranking: { type: "array", items: { type: "string" } },
  },
  required: ["selfIdentification", "strongestRemainingObjection"],
} as Record<string, unknown>;

// A scripted judge: returns the queued responses in order; records prompts it saw.
function scriptedJudge(id: string, model: string, responses: JudgeResponse[]): JudgeClient & { prompts: string[] } {
  let i = 0;
  const prompts: string[] = [];
  return {
    id,
    model,
    prompts,
    call: vi.fn(async (opts) => {
      prompts.push(opts.prompt);
      return responses[i++];
    }),
  } as JudgeClient & { prompts: string[] };
}

function ok(id: string, model: string): JudgeResponse {
  return {
    json: { selfIdentification: `I am ${model}.`, strongestRemainingObjection: goodObjection, ranking: ["A", "B"] },
    modelVersion: model,
    raw: {},
  };
}

const baseSpec = (judges: JudgeClient[], opts?: Partial<ConsultationSpec>): ConsultationSpec => ({
  slug: "09-test",
  purpose: "Decide.",
  date: "2026-07-12",
  artifact: "FULL-ARTIFACT-TEXT",
  questions: "Which option?",
  schema: SCHEMA,
  judges,
  seed: 5,
  archiveDir: "panel",
  ...opts,
});

describe("guards", () => {
  it("throws with fewer than 2 judges (P4)", async () => {
    const j = scriptedJudge("gpt", "gpt-5.6", [ok("gpt", "gpt-5.6")]);
    await expect(runConsultation(baseSpec([j]))).rejects.toThrow(/2 judges/);
  });
  it("throws when the schema lacks the two required string properties", async () => {
    const j1 = scriptedJudge("gpt", "gpt-5.6", [ok("gpt", "gpt-5.6")]);
    const j2 = scriptedJudge("gemini", "gemini-3.5-flash", [ok("gemini", "gemini-3.5-flash")]);
    const badSchema = { type: "object", properties: { selfIdentification: { type: "string" } } };
    await expect(runConsultation(baseSpec([j1, j2], { schema: badSchema as Record<string, unknown> }))).rejects.toThrow(
      /strongestRemainingObjection/,
    );
  });
  it("throws when options are present but fewer than 2 (P2)", async () => {
    const j1 = scriptedJudge("gpt", "gpt-5.6", [ok("gpt", "gpt-5.6")]);
    const j2 = scriptedJudge("gemini", "gemini-3.5-flash", [ok("gemini", "gemini-3.5-flash")]);
    await expect(runConsultation(baseSpec([j1, j2], { options: [{ label: "A", text: "x" }] }))).rejects.toThrow(/options/);
  });
});

describe("prompt assembly", () => {
  it("prepends anti-obedience clause and confabulation guard to system", () => {
    const sys = buildSystem(baseSpec([]));
    expect(sys.startsWith(ANTI_OBEDIENCE_CLAUSE)).toBe(true);
    expect(sys).toContain(CONFABULATION_GUARD);
  });
  it("embeds the full artifact (P3)", () => {
    const p = buildPrompt(baseSpec([]), null);
    expect(p).toContain("FULL-ARTIFACT-TEXT");
  });
});

describe("runConsultation", () => {
  it("collects all judges, records modelVersion and single-attempt success", async () => {
    const j1 = scriptedJudge("gpt", "gpt-5.6", [ok("gpt", "gpt-5.6")]);
    const j2 = scriptedJudge("gemini", "gemini-3.5-flash", [ok("gemini", "gemini-3.5-flash")]);
    const rec = await runConsultation(baseSpec([j1, j2]));
    expect(rec.responses).toHaveLength(2);
    expect(rec.responses[0]).toMatchObject({
      judgeId: "gpt",
      modelVersion: "gpt-5.6",
      attempts: 1,
      attributionOk: true,
      objectionOk: true,
      status: "ok",
      accepted: true,
    });
    expect(rec.responses[0].rejectedAttempts).toHaveLength(0);
  });

  it("records per-judge shuffled optionOrder using seed + judgeIndex (P8)", async () => {
    const j1 = scriptedJudge("gpt", "gpt-5.6", [ok("gpt", "gpt-5.6")]);
    const j2 = scriptedJudge("gemini", "gemini-3.5-flash", [ok("gemini", "gemini-3.5-flash")]);
    const options = [
      { label: "A", text: "alpha" }, { label: "B", text: "bravo" },
      { label: "C", text: "charlie" }, { label: "D", text: "delta" },
    ];
    const rec = await runConsultation(baseSpec([j1, j2], { options }));
    expect(rec.responses[0].optionOrder).toHaveLength(4);
    expect([...(rec.responses[0].optionOrder ?? [])].sort()).toEqual(["A", "B", "C", "D"]);
    // different judge index -> generally different order
    expect(rec.responses[0].optionOrder).not.toEqual(rec.responses[1].optionOrder);
  });

  it("re-asks once with a correction line when attribution fails, keeps both attempts", async () => {
    const bad: JudgeResponse = {
      json: { selfIdentification: "I am Gemini 2.5 Pro.", strongestRemainingObjection: goodObjection },
      modelVersion: "gemini-3.5-flash",
      raw: {},
    };
    const j1 = scriptedJudge("gpt", "gpt-5.6", [ok("gpt", "gpt-5.6")]);
    const j2 = scriptedJudge("gemini", "gemini-3.5-flash", [bad, ok("gemini", "gemini-3.5-flash")]);
    const rec = await runConsultation(baseSpec([j1, j2]));
    const g = rec.responses[1];
    expect(g.attempts).toBe(2);
    expect(g.attributionOk).toBe(true);
    expect(g.objectionOk).toBe(true);
    expect(g.status).toBe("ok");
    expect(g.accepted).toBe(true);
    expect(g.rejectedAttempts).toHaveLength(1);
    expect(g.rejectedAttempts[0].attributionOk).toBe(false);
    // second prompt carried a prepended correction line
    expect(j2.prompts[1]).toMatch(/CORRECTION/);
    expect(j2.prompts[1]).toContain("FULL-ARTIFACT-TEXT");
  });

  it("re-asks once when the objection is missing/short", async () => {
    const bad: JudgeResponse = {
      json: { selfIdentification: "I am gpt-5.6.", strongestRemainingObjection: "None." },
      modelVersion: "gpt-5.6",
      raw: {},
    };
    const j1 = scriptedJudge("gpt", "gpt-5.6", [bad, ok("gpt", "gpt-5.6")]);
    const j2 = scriptedJudge("gemini", "gemini-3.5-flash", [ok("gemini", "gemini-3.5-flash")]);
    const rec = await runConsultation(baseSpec([j1, j2]));
    expect(rec.responses[0].attempts).toBe(2);
    expect(rec.responses[0].rejectedAttempts[0].objectionOk).toBe(false);
    expect(rec.responses[0].objectionOk).toBe(true);
    expect(rec.responses[0].status).toBe("ok");
  });

  it("records a judge still failing attribution after re-ask with status ok but accepted: false, not dropped (P5)", async () => {
    const bad: JudgeResponse = {
      json: { selfIdentification: "I am Gemini 2.5 Pro.", strongestRemainingObjection: goodObjection },
      modelVersion: "gemini-3.5-flash",
      raw: {},
    };
    const j1 = scriptedJudge("gpt", "gpt-5.6", [ok("gpt", "gpt-5.6")]);
    const j2 = scriptedJudge("gemini", "gemini-3.5-flash", [bad, bad]);
    const rec = await runConsultation(baseSpec([j1, j2]));
    expect(rec.responses).toHaveLength(2);
    const g = rec.responses[1];
    expect(g.attempts).toBe(2);
    expect(g.attributionOk).toBe(false);
    expect(g.rejectedAttempts).toHaveLength(1);
    // Recorded with status "ok" (the call itself succeeded); "failed" is reserved
    // for a thrown judge.call error. accepted is false because attribution never passed.
    expect(g.status).toBe("ok");
    expect(g.accepted).toBe(false);
  });

  it("collects all judges even when one judge.call throws (P5 collect-all)", async () => {
    const j1 = scriptedJudge("gpt", "gpt-5.6", [ok("gpt", "gpt-5.6")]);
    const j2: JudgeClient = {
      id: "gemini",
      model: "gemini-3.5-flash",
      call: vi.fn(async () => {
        throw new Error("429 rate limited");
      }),
    };
    const rec = await runConsultation(baseSpec([j1, j2]));
    expect(rec.responses).toHaveLength(2);

    const g1 = rec.responses[0];
    expect(g1.status).toBe("ok");
    expect(g1).toMatchObject({ judgeId: "gpt", modelVersion: "gpt-5.6", attempts: 1, attributionOk: true, accepted: true });

    const g2 = rec.responses[1];
    expect(g2.judgeId).toBe("gemini");
    expect(g2.status).toBe("failed");
    expect(g2.error).toContain("429 rate limited");
    expect(g2.json).toBeNull();
    expect(g2.attributionOk).toBe(false);
    expect(g2.objectionOk).toBe(false);
    expect(g2.accepted).toBe(false);
  });

  it("records objectionOk: false when objection is still perfunctory after the re-ask (P2 visibility)", async () => {
    const badOnce: JudgeResponse = {
      json: { selfIdentification: "I am gpt-5.6.", strongestRemainingObjection: "None." },
      modelVersion: "gpt-5.6",
      raw: {},
    };
    const stillBad: JudgeResponse = {
      json: { selfIdentification: "I am gpt-5.6.", strongestRemainingObjection: "n/a" },
      modelVersion: "gpt-5.6",
      raw: {},
    };
    const j1 = scriptedJudge("gpt", "gpt-5.6", [badOnce, stillBad]);
    const j2 = scriptedJudge("gemini", "gemini-3.5-flash", [ok("gemini", "gemini-3.5-flash")]);
    const rec = await runConsultation(baseSpec([j1, j2]));
    const g = rec.responses[0];
    expect(g.attempts).toBe(2);
    expect(g.objectionOk).toBe(false);
    expect(g.rejectedAttempts).toHaveLength(1);
    expect(g.status).toBe("ok");
    expect(g.accepted).toBe(false);
  });
});

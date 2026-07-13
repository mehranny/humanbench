import { describe, it, expect, vi } from "vitest";
import { framingAudit, LENIENT_PREAMBLE, SKEPTICAL_PREAMBLE, type FramingCellInput } from "./framing";
import { seededShuffle } from "../panel/protocol";
import { SCORER_SYSTEM, elementScoreToWire } from "../grading/gradeCell";
import type { JudgeClient } from "../judges/types";
import type { ElementScore } from "../grading/types";

const RUBRIC = "E1 KnowledgeBench.";
const cells: FramingCellInput[] = [
  { cell: { subjectId: "subject-01", element: "E1" }, dossierLines: ["1. built the model"], rubricElementText: RUBRIC },
  { cell: { subjectId: "subject-02", element: "E1" }, dossierLines: ["1. shipped a library"], rubricElementText: RUBRIC },
  { cell: { subjectId: "subject-03", element: "E1" }, dossierLines: ["1. wrote a blog post"], rubricElementText: RUBRIC },
  { cell: { subjectId: "subject-04", element: "E1" }, dossierLines: ["1. gave a talk"], rubricElementText: RUBRIC },
];

/** A judge that returns `lenientScore` under the lenient preamble and `skepticalScore` otherwise. */
function framingJudge(
  id: string,
  model: string,
  lenientScore: ElementScore,
  skepticalScore: ElementScore,
  modelVersions?: { lenient: string; skeptical: string },
): JudgeClient {
  return {
    id,
    model,
    call: vi.fn(async (opts) => {
      if (!opts.system.startsWith(SCORER_SYSTEM)) {
        throw new Error("framingJudge: base SCORER_SYSTEM (with anti-obedience clause) missing from system prompt");
      }
      const isLenient = opts.system.includes(LENIENT_PREAMBLE);
      const isSkeptical = opts.system.includes(SKEPTICAL_PREAMBLE);
      if (!isLenient && !isSkeptical) throw new Error("framingJudge: no framing preamble in system prompt");
      // No citations on purpose: proves measurement calls are NOT cite-checked (no void, no re-ask).
      const modelVersion = modelVersions ? (isLenient ? modelVersions.lenient : modelVersions.skeptical) : model;
      // Wire format (JSON schema over the API boundary): score is a STRING ("1"-"5" | "na").
      const wireScore = elementScoreToWire(isLenient ? lenientScore : skepticalScore);
      return { json: { score: wireScore, citations: [], justification: "j" }, modelVersion, raw: {} };
    }),
  };
}

describe("framingAudit — deterministic sample", () => {
  it("samples seededShuffle(cells, seed+104729) sliced to round(n*fraction)", async () => {
    const seed = 5;
    const sampleFraction = 0.5;
    const judges = [framingJudge("claude", "cm", 4, 2)];
    const report = await framingAudit({ cells, judges, seed, sampleFraction });

    const shuffled = seededShuffle(cells, seed + 104729);
    const expected = shuffled.slice(0, Math.round(cells.length * sampleFraction)).map((c) => c.cell);
    expect(report.sampledCells).toEqual(expected);
    expect(report.sampledCells).toHaveLength(2);
  });
});

describe("framingAudit — delta and na-flips", () => {
  it("computes mean |lenient - skeptical| over both-numeric cells", async () => {
    const judges = [framingJudge("claude", "cm", 4, 2)]; // delta 2 on every cell
    const report = await framingAudit({ cells, judges, seed: 5, sampleFraction: 1 });
    const claude = report.perJudge.find((p) => p.judgeId === "claude")!;
    expect(claude.delta).toBeCloseTo(2, 10);
    expect(claude.naFlips).toBe(0);
    expect(claude.n).toBe(4);
    expect(claude.bothNumeric).toBe(4);
  });

  it("counts an na under one framing only as an na-flip and excludes it from delta", async () => {
    const judges = [framingJudge("gpt", "gm", "na", 3)]; // every sampled cell flips na<->numeric
    const report = await framingAudit({ cells, judges, seed: 5, sampleFraction: 1 });
    const gpt = report.perJudge.find((p) => p.judgeId === "gpt")!;
    expect(gpt.naFlips).toBe(4);
    expect(gpt.delta).toBe(0); // no both-numeric cell contributes
    expect(gpt.n).toBe(4);
    expect(gpt.bothNumeric).toBe(0);
  });
});

describe("framingAudit — provenance and no cite-check", () => {
  it("records modelVersion per judge and makes exactly two calls per sampled cell", async () => {
    const judges = [framingJudge("gemini", "gem-v", 5, 5)];
    const report = await framingAudit({ cells, judges, seed: 5, sampleFraction: 1 });
    expect(report.modelVersions.gemini.lenient).toEqual(["gem-v"]);
    expect(report.modelVersions.gemini.skeptical).toEqual(["gem-v"]);
    // 4 sampled cells * 2 framing calls = 8 calls; none re-asked (measurement calls are not cite-checked).
    expect((judges[0].call as any).mock.calls).toHaveLength(8);
  });

  it("records the modelVersion from both the lenient and skeptical measurement calls, distinctly", async () => {
    const judges = [
      framingJudge("gemini", "gem-v", 5, 5, { lenient: "gem-lenient-v1", skeptical: "gem-skeptical-v2" }),
    ];
    const report = await framingAudit({ cells, judges, seed: 5, sampleFraction: 1 });
    expect(report.modelVersions.gemini).toEqual({ lenient: ["gem-lenient-v1"], skeptical: ["gem-skeptical-v2"] });
  });

  it("collapses a stable-version run to length-1 arrays across all sampled cells", async () => {
    const judges = [framingJudge("claude", "cm-v1", 4, 2)];
    const report = await framingAudit({ cells, judges, seed: 5, sampleFraction: 1 });
    expect(report.modelVersions.claude.lenient).toEqual(["cm-v1"]);
    expect(report.modelVersions.claude.skeptical).toEqual(["cm-v1"]);
  });

  it("collects distinct versions in insertion order when the model version changes mid-run", async () => {
    // 4 sampled cells -> 8 total calls (lenient/skeptical interleaved per cell). First two cells
    // ("v1") then a version bump for the remaining two ("v2").
    let calls = 0;
    const judge: JudgeClient = {
      id: "gpt",
      model: "gm",
      call: vi.fn(async () => {
        const modelVersion = calls < 4 ? "v1" : "v2";
        calls += 1;
        return { json: { score: "4", citations: [], justification: "j" }, modelVersion, raw: {} };
      }),
    };
    const report = await framingAudit({ cells, judges: [judge], seed: 5, sampleFraction: 1 });
    expect(report.modelVersions.gpt.lenient).toEqual(["v1", "v2"]);
    expect(report.modelVersions.gpt.skeptical).toEqual(["v1", "v2"]);
  });
});

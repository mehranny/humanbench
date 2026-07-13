import { describe, it, expect } from "vitest";
import { buildDossiers, type SubjectDossierInput, type ChannelSummary } from "./dossier";
import { seededShuffle } from "../panel/protocol";

function gh(text: string): ChannelSummary {
  return { channel: "github", observed: true, element: "E4", confidence: "M", date: "2026-07-12", text };
}

const inputs: SubjectDossierInput[] = [
  { subjectId: "alpha", summaries: [gh("Public GitHub: 42 repositories, 1000 total stars, active ~5 years.")] },
  { subjectId: "beta", summaries: [gh("Public GitHub: 3 repositories, 10 total stars, active ~2 years.")] },
  { subjectId: "gamma", summaries: [gh("Public GitHub: 9 repositories, 200 total stars, active ~4 years.")] },
];

describe("buildDossiers", () => {
  it("assigns blind ids over a seeded shuffle and maps them back in the key", () => {
    const seed = 7;
    const { dossiers, key } = buildDossiers(inputs, seed);

    // Blind ids are the padded sequence in shuffled order.
    expect(dossiers.map((d) => d.blindId)).toEqual(["subject-01", "subject-02", "subject-03"]);

    // key is a bijection back to the real subject ids.
    expect(Object.keys(key).sort()).toEqual(["subject-01", "subject-02", "subject-03"]);
    expect([...new Set(Object.values(key))].sort()).toEqual(["alpha", "beta", "gamma"]);

    // The mapping matches an independent seededShuffle of the same inputs.
    const shuffled = seededShuffle(inputs, seed);
    shuffled.forEach((input, i) => {
      const blindId = `subject-${String(i + 1).padStart(2, "0")}`;
      expect(key[blindId]).toBe(input.subjectId);
    });
  });

  it("formats each summary as a numbered v1 dossier line", () => {
    const { dossiers, key } = buildDossiers(inputs, 7);
    const alphaBlind = Object.keys(key).find((b) => key[b] === "alpha")!;
    const alpha = dossiers.find((d) => d.blindId === alphaBlind)!;
    expect(alpha.lines).toEqual([
      "1. (OBSERVED, M, 2026-07-12) [E4] Public GitHub: 42 repositories, 1000 total stars, active ~5 years.",
    ]);
  });

  it("numbers multiple summaries and renders STATED for observed=false", () => {
    const multi: SubjectDossierInput[] = [
      {
        subjectId: "solo",
        summaries: [
          gh("first observed line"),
          { channel: "blog", observed: false, element: "E6", confidence: "L", date: "2026-01-01", text: "a stated line" },
        ],
      },
    ];
    const { dossiers } = buildDossiers(multi, 1);
    expect(dossiers[0].lines).toEqual([
      "1. (OBSERVED, M, 2026-07-12) [E4] first observed line",
      "2. (STATED, L, 2026-01-01) [E6] a stated line",
    ]);
  });

  it("is deterministic for the same seed", () => {
    expect(buildDossiers(inputs, 3)).toEqual(buildDossiers(inputs, 3));
  });
});

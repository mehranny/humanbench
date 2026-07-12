import { describe, it, expect } from "vitest";
import { mkdtempSync, existsSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { writeExchange } from "./archive";
import type { ConsultationSpec, ExchangeRecord } from "./runner";

const spec: ConsultationSpec = {
  slug: "09-test",
  purpose: "Decide.",
  date: "2026-07-12",
  artifact: "FULL-ARTIFACT-TEXT",
  questions: "Which option?",
  schema: { type: "object", properties: { selfIdentification: { type: "string" }, strongestRemainingObjection: { type: "string" } } },
  judges: [],
  seed: 5,
  archiveDir: "panel",
};

const record: ExchangeRecord = {
  slug: "09-test",
  date: "2026-07-12",
  purpose: "Decide.",
  responses: [
    {
      judgeId: "gpt",
      modelVersion: "gpt-5.6",
      json: { verdict: "A" },
      attempts: 1,
      attributionOk: true,
      objectionOk: true,
      optionOrder: ["B", "A"],
      rejectedAttempts: [],
      status: "ok",
      accepted: true,
    },
    {
      judgeId: "gemini",
      modelVersion: "gemini-3.5-flash",
      json: { verdict: "B" },
      attempts: 2,
      attributionOk: true,
      objectionOk: true,
      optionOrder: null,
      rejectedAttempts: [
        {
          json: { verdict: "?" },
          modelVersion: "gemini-3.5-flash",
          attributionOk: false,
          objectionOk: true,
          raw: {},
        },
      ],
      status: "ok",
      accepted: true,
    },
  ],
};

const recordWithFailure: ExchangeRecord = {
  slug: "10-test-failure",
  date: "2026-07-12",
  purpose: "Decide.",
  responses: [
    ...record.responses,
    {
      judgeId: "claude",
      modelVersion: "",
      json: null,
      attempts: 1,
      attributionOk: false,
      objectionOk: false,
      optionOrder: null,
      rejectedAttempts: [],
      status: "failed",
      error: "429 rate limited",
      accepted: false,
    },
  ],
};

describe("writeExchange", () => {
  it("writes prompt.md, per-attempt response files, and a v1-shaped index.json", () => {
    const base = mkdtempSync(join(tmpdir(), "hb-archive-"));
    const dir = writeExchange(record, spec, base);

    expect(existsSync(join(dir, "prompt.md"))).toBe(true);
    expect(readFileSync(join(dir, "prompt.md"), "utf8")).toContain("FULL-ARTIFACT-TEXT");

    expect(existsSync(join(dir, "response-gpt.json"))).toBe(true);
    expect(existsSync(join(dir, "response-gemini.json"))).toBe(true);
    expect(existsSync(join(dir, "response-gemini-attempt1-rejected.json"))).toBe(true);

    const index = JSON.parse(readFileSync(join(dir, "index.json"), "utf8"));
    expect(index.date).toBe("2026-07-12");
    expect(index.slug).toBe("09-test");
    expect(index.purpose).toBe("Decide.");
    expect(index.prompt).toBe("prompt.md");
    expect(new Set(index.models)).toEqual(new Set(["gpt", "gemini"]));

    // O3a: every response (final + rejected) is on disk AND in index.json.
    const files: string[] = index.responses.map((r: { file: string }) => r.file);
    expect(new Set(files)).toEqual(
      new Set(["response-gpt.json", "response-gemini-attempt1-rejected.json", "response-gemini.json"]),
    );
    for (const f of files) expect(existsSync(join(dir, f))).toBe(true);

    // rejected entry carries a caveat; the re-asked final carries a re-ask caveat.
    const rejected = index.responses.find((r: { file: string }) => r.file.includes("rejected"));
    expect(rejected.caveat).toMatch(/rejected/);
    const gemFinal = index.responses.find((r: { file: string }) => r.file === "response-gemini.json");
    expect(gemFinal.caveat).toMatch(/re-asked/);

    // index.json carries the top-level seed (finding 3).
    expect(index.seed).toBe(spec.seed);

    // Per-response JSON persists optionOrder, attempts, attributionOk, accepted (finding 3, 4).
    const gptFile = JSON.parse(readFileSync(join(dir, "response-gpt.json"), "utf8"));
    expect(gptFile.optionOrder).toEqual(["B", "A"]);
    expect(gptFile.attempts).toBe(1);
    expect(gptFile.attributionOk).toBe(true);
    expect(gptFile.accepted).toBe(true);

    const gemFile = JSON.parse(readFileSync(join(dir, "response-gemini.json"), "utf8"));
    expect(gemFile.optionOrder).toBeNull();
    expect(gemFile.attempts).toBe(2);
    expect(gemFile.attributionOk).toBe(true);
    expect(gemFile.accepted).toBe(true);

    // prompt.md notes canonical option order + per-judge served order (finding 3).
    const promptMd = readFileSync(join(dir, "prompt.md"), "utf8");
    expect(promptMd).toMatch(/canonical order/i);
    expect(promptMd).toMatch(/optionOrder/);
  });

  it("persists status/objectionOk/error and notes a failed judge in the index.json caveat", () => {
    const base = mkdtempSync(join(tmpdir(), "hb-archive-"));
    const dir = writeExchange(recordWithFailure, spec, base);

    expect(existsSync(join(dir, "response-claude.json"))).toBe(true);
    const claudeFile = JSON.parse(readFileSync(join(dir, "response-claude.json"), "utf8"));
    expect(claudeFile.status).toBe("failed");
    expect(claudeFile.error).toBe("429 rate limited");
    expect(claudeFile.objectionOk).toBe(false);
    expect(claudeFile.accepted).toBe(false);

    const index = JSON.parse(readFileSync(join(dir, "index.json"), "utf8"));
    const claudeEntry = index.responses.find((r: { model: string }) => r.model === "claude");
    expect(claudeEntry.caveat).toMatch(/failed/);
    expect(claudeEntry.caveat).toContain("429 rate limited");
  });
});

import { describe, it, expect } from "vitest";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { parseSubjects, loadSubjects } from "./subjects";

const VALID = `
subjects:
  - id: subject-alpha
    name: Alpha Person
    channels:
      github: alphahub
      x: alpha_x
  - id: subject-beta
    name: Beta Person
    channels:
      openalex: A5000000001
`;

describe("parseSubjects — happy path", () => {
  it("parses ids, names, and channels", () => {
    const subjects = parseSubjects(VALID);
    expect(subjects).toHaveLength(2);
    expect(subjects[0]).toEqual({
      id: "subject-alpha",
      name: "Alpha Person",
      channels: { github: "alphahub", x: "alpha_x" },
    });
    expect(subjects[1].channels).toEqual({ openalex: "A5000000001" });
  });
});

describe("parseSubjects — validation", () => {
  it("rejects a missing top-level subjects array", () => {
    expect(() => parseSubjects("nope: true")).toThrow(/subjects/);
  });

  it("rejects a duplicate id", () => {
    const yaml = `
subjects:
  - id: dup
    name: One
    channels: { github: a }
  - id: dup
    name: Two
    channels: { github: b }
`;
    expect(() => parseSubjects(yaml)).toThrow(/duplicate/i);
  });

  it("rejects an id with illegal characters", () => {
    const yaml = `
subjects:
  - id: Bad_Id
    name: X
    channels: { github: a }
`;
    expect(() => parseSubjects(yaml)).toThrow(/\^\[a-z0-9-\]\+\$/);
  });

  it("rejects a reserved trap- prefixed id and cites trap-authoring", () => {
    const yaml = `
subjects:
  - id: trap-sneaky
    name: X
    channels: { github: a }
`;
    expect(() => parseSubjects(yaml)).toThrow(/trap-authoring/);
  });

  it("rejects a subject with no channels", () => {
    const yaml = `
subjects:
  - id: nochan
    name: X
    channels: {}
`;
    expect(() => parseSubjects(yaml)).toThrow(/at least one channel/);
  });

  it("rejects a missing name", () => {
    const yaml = `
subjects:
  - id: noname
    channels: { github: a }
`;
    expect(() => parseSubjects(yaml)).toThrow(/name/);
  });

  it("rejects an unknown channel key, naming the subject id and the unknown key", () => {
    const yaml = `
subjects:
  - id: typo-sub
    name: X
    channels: { gihub: a }
`;
    expect(() => parseSubjects(yaml)).toThrow(/typo-sub/);
    expect(() => parseSubjects(yaml)).toThrow(/gihub/);
  });

  it("rejects a non-string channel value with a type error naming id, key, and expected type", () => {
    const yaml = `
subjects:
  - id: badtype-sub
    name: X
    channels: { github: 12345 }
`;
    expect(() => parseSubjects(yaml)).toThrow(/badtype-sub/);
    expect(() => parseSubjects(yaml)).toThrow(/github/);
    expect(() => parseSubjects(yaml)).toThrow(/string/i);
  });

  it("distinguishes the type error from the missing-channels error", () => {
    const yaml = `
subjects:
  - id: badtype-sub2
    name: X
    channels: { github: 12345 }
`;
    expect(() => parseSubjects(yaml)).not.toThrow(/at least one channel/);
  });
});

describe("loadSubjects — regression smoke test", () => {
  it("parses subjects.example.yaml from the repo root without throwing, yielding >= 1 subject", () => {
    const here = path.dirname(fileURLToPath(import.meta.url));
    const examplePath = path.resolve(here, "../../subjects.example.yaml");
    const subjects = loadSubjects(examplePath);
    expect(subjects.length).toBeGreaterThanOrEqual(1);
  });

  it("gives a friendly error naming the missing path when subjects.yaml does not exist", () => {
    const here = path.dirname(fileURLToPath(import.meta.url));
    const missingPath = path.resolve(here, "../../subjects.yaml");
    expect(() => loadSubjects(missingPath)).toThrow(
      /subjects\.yaml not found — run: cp subjects\.example\.yaml subjects\.yaml/,
    );
    // The original path is preserved in the message for debugging.
    expect(() => loadSubjects(missingPath)).toThrow(new RegExp(missingPath.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")));
  });
});

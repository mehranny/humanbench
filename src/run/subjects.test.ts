import { describe, it, expect } from "vitest";
import { parseSubjects } from "./subjects";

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
});

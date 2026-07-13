import { describe, it, expect } from "vitest";
import { join } from "node:path";
import {
  createCodexCliClient,
  strictifySchema,
  type CodexExec,
  type CodexFsSeam,
} from "./codexCli";
import { SCORER_SCHEMA } from "../grading/gradeCell";
import { JudgeSchemaError } from "./types";

const VALID = { score: "3", citations: [{ line: 1, quote: "x" }], justification: "j" };

/** In-memory fs + exec seams: exec is a no-op success; readFile returns queued verdict payloads. */
function seams(verdicts: string[], exitCodes: number[] = []) {
  const written: Record<string, string> = {};
  const removed: string[] = [];
  let readIdx = 0;
  let execIdx = 0;
  const execArgs: string[][] = [];
  const fs: CodexFsSeam = {
    writeFile: (path, data) => {
      written[path] = data;
    },
    readFile: () => verdicts[Math.min(readIdx++, verdicts.length - 1)],
    rm: (dir) => removed.push(dir),
  };
  const exec: CodexExec = async (args) => {
    execArgs.push(args);
    const code = exitCodes[execIdx++] ?? 0;
    return { stdout: "", exitCode: code };
  };
  let n = 0;
  const makeWorkDir = () => `/tmp/codex-fixture-${n++}`;
  return { fs, exec, makeWorkDir, written, removed, execArgs };
}

describe("strictifySchema", () => {
  it("stamps additionalProperties:false on every object node", () => {
    const out = strictifySchema(SCORER_SCHEMA) as Record<string, unknown>;
    expect(out.additionalProperties).toBe(false);
    const citations = (out.properties as Record<string, Record<string, unknown>>).citations;
    const items = citations.items as Record<string, unknown>;
    expect(items.additionalProperties).toBe(false);
  });
});

describe("createCodexCliClient", () => {
  it("has id 'gpt' and the default pinned model", () => {
    const { fs, exec, makeWorkDir } = seams([JSON.stringify(VALID)]);
    const client = createCodexCliClient({ fs, exec, makeWorkDir });
    expect(client.id).toBe("gpt");
    expect(client.model).toBe("gpt-5.6-terra");
  });

  it("writes AGENTS.md + schema, runs codex with the pinned flags, and reads the verdict", async () => {
    const { fs, exec, makeWorkDir, written, execArgs, removed } = seams([JSON.stringify(VALID)]);
    const client = createCodexCliClient({ model: "gpt-5.6-terra", fs, exec, makeWorkDir });
    const resp = await client.call({ system: "SYSTEM RULES", prompt: "SCORE THIS", schema: SCORER_SCHEMA });
    expect(resp.json).toEqual(VALID);
    expect(resp.modelVersion).toBe("gpt-5.6-terra"); // pinned model id (O1)
    // AGENTS.md carries the system channel.
    expect(written[join("/tmp/codex-fixture-0", "AGENTS.md")]).toBe("SYSTEM RULES");
    // Pinned containment flags + prompt on the command line.
    const args = execArgs[0];
    expect(args.slice(0, 2)).toEqual(["exec", "-C"]);
    expect(args).toContain("read-only");
    expect(args).toContain("--ephemeral");
    expect(args).toContain("--skip-git-repo-check");
    expect(args[args.indexOf("-m") + 1]).toBe("gpt-5.6-terra");
    expect(args).toContain("SCORE THIS");
    // Temp dir cleaned up.
    expect(removed).toContain("/tmp/codex-fixture-0");
  });

  it("re-asks exactly once on a schema violation (fresh workdir), then succeeds", async () => {
    const bad = JSON.stringify({ score: 9, citations: [], justification: "bad" });
    const { fs, exec, makeWorkDir, execArgs, removed } = seams([bad, JSON.stringify(VALID)]);
    const client = createCodexCliClient({ fs, exec, makeWorkDir });
    const resp = await client.call({ system: "S", prompt: "P", schema: SCORER_SCHEMA });
    expect(resp.json).toEqual(VALID);
    expect(execArgs).toHaveLength(2);
    expect(removed).toEqual(["/tmp/codex-fixture-0", "/tmp/codex-fixture-1"]); // both dirs cleaned
  });

  it("throws (no retry) and still cleans up on a non-zero exit", async () => {
    const { fs, exec, makeWorkDir, removed } = seams([""], [1]);
    const client = createCodexCliClient({ fs, exec, makeWorkDir });
    await expect(client.call({ system: "S", prompt: "P", schema: SCORER_SCHEMA })).rejects.toThrow(/exit/i);
    expect(removed).toContain("/tmp/codex-fixture-0");
  });

  it("re-asks once when the outfile is missing on the first exit-0 attempt, then succeeds", async () => {
    const written: Record<string, string> = {};
    const removed: string[] = [];
    const execArgs: string[][] = [];
    let readIdx = 0;
    const fs: CodexFsSeam = {
      writeFile: (path, data) => {
        written[path] = data;
      },
      readFile: () => {
        readIdx++;
        if (readIdx === 1) {
          const err = new Error("ENOENT: no such file or directory, open 'verdict.json'") as NodeJS.ErrnoException;
          err.code = "ENOENT";
          throw err;
        }
        return JSON.stringify(VALID);
      },
      rm: (dir) => removed.push(dir),
    };
    const exec: CodexExec = async (args) => {
      execArgs.push(args);
      return { stdout: "", exitCode: 0 };
    };
    let n = 0;
    const makeWorkDir = () => `/tmp/codex-fixture-${n++}`;
    const client = createCodexCliClient({ fs, exec, makeWorkDir });
    const resp = await client.call({ system: "S", prompt: "P", schema: SCORER_SCHEMA });
    expect(resp.json).toEqual(VALID);
    expect(execArgs).toHaveLength(2);
    expect(removed).toEqual(["/tmp/codex-fixture-0", "/tmp/codex-fixture-1"]);
  });

  it("throws JudgeSchemaError (not a raw parse error) when both attempts produce an empty/malformed outfile", async () => {
    const removed: string[] = [];
    const execArgs: string[][] = [];
    const fs: CodexFsSeam = {
      writeFile: () => {},
      readFile: () => "", // empty outfile -> JSON.parse throws SyntaxError
      rm: (dir) => removed.push(dir),
    };
    const exec: CodexExec = async (args) => {
      execArgs.push(args);
      return { stdout: "", exitCode: 0 };
    };
    let n = 0;
    const makeWorkDir = () => `/tmp/codex-fixture-${n++}`;
    const client = createCodexCliClient({ fs, exec, makeWorkDir });
    await expect(client.call({ system: "S", prompt: "P", schema: SCORER_SCHEMA })).rejects.toThrow(JudgeSchemaError);
    expect(execArgs).toHaveLength(2);
  });
});

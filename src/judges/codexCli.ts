import { spawn } from "node:child_process";
import { mkdtempSync, writeFileSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  callWithSchemaRetry,
  JudgeSchemaError,
  type JudgeClient,
  type JudgeCallOptions,
  type JudgeResponse,
} from "./types";
import { toOpenAiStrict } from "./openai";

/** Injectable process runner: run `codex` with args in `workDir`; resolve stdout+exit. */
export type CodexExec = (args: string[], workDir: string) => Promise<{ stdout: string; exitCode: number }>;

/** Injectable file seam so tests never touch disk. */
export interface CodexFsSeam {
  writeFile(path: string, data: string): void;
  readFile(path: string): string;
  rm(dir: string): void;
}

export interface CreateCodexCliOptions {
  model?: string;
  exec?: CodexExec;
  makeWorkDir?: () => string;
  fs?: CodexFsSeam;
}

/**
 * Stamp additionalProperties:false onto every object node (OpenAI strict structured output requires
 * it). Codex's --output-schema enforces the same strict-mode constraints as the OpenAI API, so this
 * reuses openai.ts's toOpenAiStrict rather than reimplementing the walk. Deep-clones; does not mutate
 * input.
 *
 * NOTE: gradeCell's ELEMENT_SCORE_SCHEMA was originally a mixed-type enum ({enum:[1,2,3,4,5,"na"]})
 * with no `type` — Gemini's v1beta responseSchema rejected that outright (400: enum values must be
 * TYPE_STRING) and codex strict mode was at similar risk. It is now a plain-string enum
 * ({type:"string", enum:["1","2","3","4","5","na"]}); the internal ElementScore (number | "na") is
 * unchanged — see wireToElementScore in gradeCell.ts for the wire→internal conversion.
 */
export function strictifySchema(node: unknown): unknown {
  return toOpenAiStrict(node as Record<string, unknown>);
}

const defaultExec: CodexExec = (args, workDir) =>
  new Promise((resolve, reject) => {
    const child = spawn("codex", args, { cwd: workDir, stdio: ["ignore", "pipe", "pipe"] });
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (d) => (stdout += d.toString()));
    child.stderr.on("data", (d) => (stderr += d.toString()));
    child.on("error", reject);
    child.on("close", (code) => resolve({ stdout: stdout || stderr, exitCode: code ?? 1 }));
  });

const defaultFs: CodexFsSeam = {
  writeFile: (path, data) => writeFileSync(path, data),
  readFile: (path) => readFileSync(path, "utf8"),
  rm: (dir) => rmSync(dir, { recursive: true, force: true }),
};

/**
 * Judge adapter over the local `codex exec` CLI. The system channel is an AGENTS.md in a fresh
 * ephemeral read-only workdir; the caller's schema (strictified) is enforced via --output-schema and
 * the final JSON captured via -o. modelVersion is the pinned model id (codex does not echo a served
 * version). Validation + the single re-ask are delegated to callWithSchemaRetry; every attempt uses a
 * fresh workdir and cleans it up. Additive: the OSS openai API client is untouched.
 */
export function createCodexCliClient(opts: CreateCodexCliOptions = {}): JudgeClient {
  const model = opts.model ?? "gpt-5.6-terra";
  const exec = opts.exec ?? defaultExec;
  const fs = opts.fs ?? defaultFs;
  const makeWorkDir = opts.makeWorkDir ?? (() => mkdtempSync(join(tmpdir(), "codex-judge-")));

  return {
    id: "gpt",
    model,
    call(callOpts: JudgeCallOptions): Promise<JudgeResponse> {
      return callWithSchemaRetry(callOpts.schema, async () => {
        const workDir = makeWorkDir();
        try {
          const schemaPath = join(workDir, "schema.json");
          const outPath = join(workDir, "verdict.json");
          fs.writeFile(join(workDir, "AGENTS.md"), callOpts.system);
          fs.writeFile(schemaPath, JSON.stringify(strictifySchema(callOpts.schema), null, 2));
          const args = [
            "exec",
            "-C",
            workDir,
            "-s",
            "read-only",
            "--ephemeral",
            "--skip-git-repo-check",
            "-m",
            model,
            "--output-schema",
            schemaPath,
            "-o",
            outPath,
            callOpts.prompt,
          ];
          const { stdout, exitCode } = await exec(args, workDir);
          if (exitCode !== 0) {
            throw new Error(`codex CLI exited ${exitCode}: ${stdout.slice(0, 500)}`);
          }
          let json: unknown;
          try {
            json = JSON.parse(fs.readFile(outPath));
          } catch (e) {
            const detail = e instanceof Error ? e.message : String(e);
            throw new JudgeSchemaError(`codex produced no parseable verdict: ${detail}`, []);
          }
          return { json, modelVersion: model, raw: { workDir } };
        } finally {
          fs.rm(workDir);
        }
      });
    },
  };
}

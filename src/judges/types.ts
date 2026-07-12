import Ajv from "ajv";

export interface JudgeCallOptions {
  system: string;
  prompt: string;
  schema: Record<string, unknown>; // JSON Schema (draft-07 subset)
  maxTokens?: number;              // default 4096
}
export interface JudgeResponse {
  json: unknown;        // parsed, schema-validated by the client
  modelVersion: string; // provenance, always recorded (O1)
  raw: unknown;         // full API response body
}
export interface JudgeClient {
  id: string;    // "claude" | "gpt" | "gemini"
  model: string; // pinned model id
  call(opts: JudgeCallOptions): Promise<JudgeResponse>;
}

export class JudgeSchemaError extends Error {
  constructor(message: string, public readonly errors: unknown[]) {
    super(message);
    this.name = "JudgeSchemaError";
  }
}

/** Validate parsed JSON against a draft-07 schema. Throws JudgeSchemaError on failure. */
export function validateAgainstSchema(json: unknown, schema: Record<string, unknown>): void {
  // Fresh Ajv per call avoids $id/compile-cache collisions across differing caller schemas.
  const ajv = new Ajv({ allErrors: true, strict: false });
  const validate = ajv.compile(schema);
  if (!validate(json)) {
    throw new JudgeSchemaError("schema validation failed", validate.errors ?? []);
  }
}

/**
 * Run `attempt`, validate its json against `schema`. On JudgeSchemaError, run
 * `attempt` exactly once more (the "one internal retry"), then rethrow if still invalid.
 * Non-schema errors propagate immediately.
 */
export async function callWithSchemaRetry(
  schema: Record<string, unknown>,
  attempt: () => Promise<{ json: unknown; modelVersion: string; raw: unknown }>,
): Promise<JudgeResponse> {
  const run = async (): Promise<JudgeResponse> => {
    const { json, modelVersion, raw } = await attempt();
    validateAgainstSchema(json, schema);
    return { json, modelVersion, raw };
  };
  try {
    return await run();
  } catch (e) {
    if (e instanceof JudgeSchemaError) return await run();
    throw e;
  }
}

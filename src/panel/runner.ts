import type { JudgeClient } from "../judges/types";
import {
  ANTI_OBEDIENCE_CLAUSE,
  CONFABULATION_GUARD,
  seededShuffle,
  validateAttribution,
  validateObjection,
} from "./protocol";

export interface PanelOption {
  label: string;
  text: string;
}
export interface ConsultationSpec {
  slug: string;
  purpose: string;
  date: string; // date passed in, never Date.now()
  artifact: string; // P3: full artifact text embedded in prompt
  questions: string;
  options?: PanelOption[]; // P2: when present, >=2 required, order seeded-shuffled per judge
  schema: Record<string, unknown>; // must contain selfIdentification + strongestRemainingObjection string properties
  judges: JudgeClient[]; // voting panel only; orchestrator never in list (P4)
  seed: number;
  archiveDir: string; // e.g. "panel"
}
export interface RejectedAttempt {
  json: unknown;
  modelVersion: string;
  attributionOk: boolean;
  objectionOk: boolean;
  raw: unknown;
}
export interface JudgeExchange {
  judgeId: string;
  modelVersion: string;
  json: unknown;
  attempts: number;
  attributionOk: boolean;
  objectionOk: boolean;
  optionOrder: string[] | null;
  rejectedAttempts: RejectedAttempt[];
  status: "ok" | "failed";
  error?: string;
  /** status === "ok" && attributionOk && objectionOk. The only field consumers may use to count a vote. */
  accepted: boolean;
}
export interface ExchangeRecord {
  slug: string;
  date: string;
  purpose: string;
  responses: JudgeExchange[];
}

const REQUIRED_PROPS = ["selfIdentification", "strongestRemainingObjection"] as const;

function assertSchemaHasRequiredProps(schema: Record<string, unknown>): void {
  const props = (schema.properties ?? {}) as Record<string, { type?: unknown }>;
  for (const name of REQUIRED_PROPS) {
    if (!props[name] || props[name].type !== "string") {
      throw new Error(`consultation schema must declare a string property "${name}"`);
    }
  }
}

export function buildSystem(_spec: ConsultationSpec): string {
  return [
    ANTI_OBEDIENCE_CLAUSE,
    CONFABULATION_GUARD,
    "You are a voting member of the HumanBench panel. Begin your response by self-identifying with your true model identity. Rank the options, state the single strongest argument against your own top choice, and name any option that is missing.",
  ].join("\n\n");
}

export function buildPrompt(spec: ConsultationSpec, orderedOptions: PanelOption[] | null): string {
  const parts = [
    `PURPOSE: ${spec.purpose}`,
    `DATE: ${spec.date}`,
    `ARTIFACT:\n${spec.artifact}`,
    `QUESTIONS:\n${spec.questions}`,
  ];
  if (orderedOptions) {
    const opts = orderedOptions.map((o) => `[${o.label}] ${o.text}`).join("\n");
    parts.push(`OPTIONS (rank all; the order shown is specific to you):\n${opts}`);
  }
  return parts.join("\n\n");
}

function correctionLine(attributionOk: boolean, objectionOk: boolean): string {
  const problems: string[] = [];
  if (!attributionOk) {
    problems.push(
      "Your first line must self-identify with your actual serving model identity; the previous attempt's self-identification did not match the model that served it.",
    );
  }
  if (!objectionOk) {
    problems.push(
      "You must supply a substantive strongest-remaining objection (at least 100 characters, not 'none'/'n/a'/'no objection').",
    );
  }
  return "CORRECTION — your previous response was rejected for the following reason(s):\n- " + problems.join("\n- ");
}

async function consultOneJudge(spec: ConsultationSpec, judge: JudgeClient, index: number): Promise<JudgeExchange> {
  const orderedOptions = spec.options ? seededShuffle(spec.options, spec.seed + index) : null;
  const optionOrder = orderedOptions ? orderedOptions.map((o) => o.label) : null;
  const system = buildSystem(spec);
  const basePrompt = buildPrompt(spec, orderedOptions);
  const rejectedAttempts: RejectedAttempt[] = [];
  let attemptsMade = 0;
  let lastKnownModelVersion = "";

  const evaluate = async (prompt: string) => {
    attemptsMade += 1;
    const resp = await judge.call({ system, prompt, schema: spec.schema });
    lastKnownModelVersion = resp.modelVersion;
    const json = resp.json as Record<string, unknown>;
    const selfId = String(json.selfIdentification ?? "");
    const objection = String(json.strongestRemainingObjection ?? "");
    const attributionOk = validateAttribution(selfId, judge, resp.modelVersion);
    const objectionOk = validateObjection(objection);
    return { resp, json, attributionOk, objectionOk };
  };

  try {
    // Attempt 1
    const a1 = await evaluate(basePrompt);
    if (a1.attributionOk && a1.objectionOk) {
      return {
        judgeId: judge.id,
        modelVersion: a1.resp.modelVersion,
        json: a1.json,
        attempts: 1,
        attributionOk: true,
        objectionOk: true,
        optionOrder,
        rejectedAttempts,
        status: "ok",
        accepted: true,
      };
    }

    // Record attempt 1 as rejected, re-ask exactly once with a prepended correction line.
    rejectedAttempts.push({
      json: a1.json,
      modelVersion: a1.resp.modelVersion,
      attributionOk: a1.attributionOk,
      objectionOk: a1.objectionOk,
      raw: a1.resp.raw,
    });

    const a2 = await evaluate(correctionLine(a1.attributionOk, a1.objectionOk) + "\n\n" + basePrompt);
    // Keep attempt 2 whether it passes or fails: this path always records status "ok"
    // (the call itself succeeded); "failed" is reserved for a thrown judge.call error
    // below. A still-failing attempt 2 is kept, never dropped (P5), with accepted: false.
    return {
      judgeId: judge.id,
      modelVersion: a2.resp.modelVersion,
      json: a2.json,
      attempts: 2,
      attributionOk: a2.attributionOk,
      objectionOk: a2.objectionOk,
      optionOrder,
      rejectedAttempts,
      status: "ok",
      accepted: a2.attributionOk && a2.objectionOk,
    };
  } catch (err) {
    // P5 collect-all: a thrown judge.call error (e.g. API 429) must not discard
    // already-collected votes from other judges. Record this judge as failed and continue.
    return {
      judgeId: judge.id,
      modelVersion: lastKnownModelVersion,
      json: null,
      attempts: attemptsMade,
      attributionOk: false,
      objectionOk: false,
      optionOrder,
      rejectedAttempts,
      status: "failed",
      error: err instanceof Error ? err.message : String(err),
      accepted: false,
    };
  }
}

export async function runConsultation(spec: ConsultationSpec): Promise<ExchangeRecord> {
  if (spec.judges.length < 2) {
    throw new Error("panel requires >= 2 judges (the orchestrator never votes, P4)");
  }
  assertSchemaHasRequiredProps(spec.schema);
  if (spec.options && spec.options.length < 2) {
    throw new Error("when options are present, >= 2 are required (P2)");
  }

  const responses: JudgeExchange[] = [];
  for (let i = 0; i < spec.judges.length; i++) {
    // Sequential: collect ALL judges before returning (P5).
    responses.push(await consultOneJudge(spec, spec.judges[i], i));
  }
  return { slug: spec.slug, date: spec.date, purpose: spec.purpose, responses };
}

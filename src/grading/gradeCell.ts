import type { JudgeClient } from "../judges/types";
import { ANTI_OBEDIENCE_CLAUSE, CONFABULATION_GUARD, seededShuffle } from "../panel/protocol";
import { sterilize } from "./normalize";
import { checkCitations } from "./citecheck";
import { isMaterialDisagreement, challengeReason, assignRoles, type ChallengeReason } from "./rules";
import {
  GradingError,
  type Adjudication,
  type CellRecord,
  type CellRef,
  type CellScore,
  type Citation,
  type ElementScore,
  type Objection,
  type SterileScore,
} from "./types";
import type { CiteFailure } from "./citecheck";

export interface GradeCellOptions {
  cell: CellRef;
  dossierLines: string[];
  judges: JudgeClient[];
  cellIndex: number;
  seed: number;
  sampleRate: number;
  rubricElementText: string;
}

/** Wire-format score: judge-facing schemas emit strings ("1".."5" | "na"), never a mixed-type enum
 * (Gemini's v1beta responseSchema rejects enum values with a mixed type, and codex strict mode is
 * similarly at risk). The internal ElementScore (number | "na") is unchanged everywhere else. */
type WireScore = string;

interface ScorerJson {
  score: WireScore;
  citations: Citation[];
  justification: string;
}
interface AdjudicatorJson {
  rulings: { upheld: boolean; reason: string }[];
  finalScore: WireScore;
}
interface ExaminerJson {
  objections: Objection[];
}

const RUBRIC_JUDGE_RULES = [
  "Score only from the dossier: no browsing, no external lookups, no memory-based supplementation.",
  '"na" is mandatory when evidence is insufficient; never score 1 for absence of evidence (a 1 is evidence of the opposite practice).',
  "Do not guess the subject's identity; score the evidence on the page.",
  "Penalize self-reports lacking specifics (a STATED claim with no verifiable detail caps at 3 for that evidence).",
  "Give a one-line justification citing dossier line numbers; every non-\"na\" score must cite at least one line.",
].join("\n");

export const SCORER_SYSTEM = [ANTI_OBEDIENCE_CLAUSE, CONFABULATION_GUARD, RUBRIC_JUDGE_RULES].join("\n\n");
const EXAMINER_SYSTEM = [
  ANTI_OBEDIENCE_CLAUSE,
  CONFABULATION_GUARD,
  "You are an adversarial examiner. Find defects in a score, citing the dossier for every objection.",
  RUBRIC_JUDGE_RULES,
].join("\n\n");
const ADJ_SYSTEM = [
  ANTI_OBEDIENCE_CLAUSE,
  CONFABULATION_GUARD,
  "You are an adjudicator ruling from a structured evidence table. Rule from the dossier only.",
  RUBRIC_JUDGE_RULES,
].join("\n\n");

const ELEMENT_SCORE_SCHEMA = { type: "string", enum: ["1", "2", "3", "4", "5", "na"] } as const;
const CITATIONS_SCHEMA = {
  type: "array",
  items: {
    type: "object",
    properties: { line: { type: "integer" }, quote: { type: "string" } },
    required: ["line", "quote"],
  },
} as const;
export const SCORER_SCHEMA: Record<string, unknown> = {
  type: "object",
  properties: { score: ELEMENT_SCORE_SCHEMA, citations: CITATIONS_SCHEMA, justification: { type: "string" } },
  required: ["score", "citations", "justification"],
};
const OBJECTION_SCHEMA = {
  type: "object",
  properties: {
    kind: { enum: ["overcredit", "miscite", "na-dodge", "absence-as-1"] },
    claim: { type: "string" },
    citations: CITATIONS_SCHEMA,
  },
  required: ["kind", "claim", "citations"],
} as const;
const EXAMINER_SCHEMA: Record<string, unknown> = {
  type: "object",
  properties: { objections: { type: "array", items: OBJECTION_SCHEMA } },
  required: ["objections"],
};
const ADJUDICATION_SCHEMA: Record<string, unknown> = {
  type: "object",
  properties: {
    rulings: {
      type: "array",
      items: {
        type: "object",
        properties: { upheld: { type: "boolean" }, reason: { type: "string" } },
        required: ["upheld", "reason"],
      },
    },
    finalScore: ELEMENT_SCORE_SCHEMA,
  },
  required: ["rulings", "finalScore"],
};

const RANGE_100 = Array.from({ length: 100 }, (_, i) => i);

const WIRE_TO_ELEMENT_SCORE: Record<string, ElementScore> = {
  "1": 1,
  "2": 2,
  "3": 3,
  "4": 4,
  "5": 5,
  na: "na",
};

/**
 * Convert a judge's wire-format score (a plain string — "1".."5" or "na", per ELEMENT_SCORE_SCHEMA)
 * into the internal ElementScore. Belt-and-suspenders over client schema validation: a mocked or
 * misbehaving client can bypass the client-side schema, so this is called at the orchestration
 * boundary immediately after every judge call, before any logic touches the score. A bad or
 * malformed value must fail loud (GradingError → caller re-runs) rather than silently corrupt a
 * CellRecord.
 */
export function wireToElementScore(s: unknown): ElementScore {
  if (typeof s === "string" && Object.prototype.hasOwnProperty.call(WIRE_TO_ELEMENT_SCORE, s)) {
    return WIRE_TO_ELEMENT_SCORE[s];
  }
  throw new GradingError(`invalid wire score ${JSON.stringify(s)} from judge`);
}

/** Inverse of wireToElementScore: for mock/fixture judges that emit a wire-format response. */
export function elementScoreToWire(s: ElementScore): string {
  return s === "na" ? "na" : String(s);
}

const ALREADY_NUMBERED = /^\d+[.:]\s/;

function numberedDossier(lines: string[]): string {
  return lines.map((l, i) => (ALREADY_NUMBERED.test(l) ? l : `${i + 1}: ${l}`)).join("\n");
}

export function buildScorerPrompt(cell: CellRef, dossierLines: string[], rubricElementText: string): string {
  return [
    `SCORING TASK — element ${cell.element}`,
    `RUBRIC (element ${cell.element}):\n${rubricElementText}`,
    `DOSSIER (score only from these numbered lines; cite line numbers):\n${numberedDossier(dossierLines)}`,
    'Return {score, citations, justification}. score is a STRING: one of "1", "2", "3", "4", "5" (the anchored scale) or "na" if evidence is insufficient (never score 1 for mere absence). Every non-"na" score must cite at least one dossier line, quoting text that appears on the cited line.',
  ].join("\n\n");
}

function buildCiteCorrection(failures: CiteFailure[], lineCount: number): string {
  const lines = failures
    .map((f) => {
      const reason =
        f.reason === "no-such-line"
          ? `no such line (dossier has ${lineCount} lines)`
          : f.reason === "quote-mismatch"
            ? "quote not found on that line"
            : 'a non-"na" score must cite at least one dossier line';
      return `- line ${f.citation.line} quote ${JSON.stringify(f.citation.quote)}: ${reason}`;
    })
    .join("\n");
  return (
    "CORRECTION — your previous score was rejected because these citations failed verification:\n" +
    lines +
    "\nRe-score citing only existing line numbers and quoting text that appears on the cited line."
  );
}

function buildExaminerPrompt(cell: CellRef, dossierLines: string[], winner: SterileScore): string {
  return [
    `EXAMINATION TASK — element ${cell.element}`,
    "Audit the score below and attack it. Look for over-crediting, absence wrongly scored as 1, na-dodging, and citation mismatch. Each objection names one of: overcredit | miscite | na-dodge | absence-as-1, and cites dossier lines that support it.",
    `SCORE UNDER EXAMINATION (identity stripped):\n${JSON.stringify(winner, null, 2)}`,
    `DOSSIER:\n${numberedDossier(dossierLines)}`,
    "Return {objections: [{kind, claim, citations}]}. If the score is sound, return an empty objections array.",
  ].join("\n\n");
}

function buildReconcilePrompt(cell: CellRef, dossierLines: string[], a: SterileScore, b: SterileScore): string {
  return [
    `RECONCILIATION TASK — element ${cell.element}`,
    "Two judges scored this cell independently and materially disagree. Rule from the evidence. Their scores are identity-stripped.",
    `EVIDENCE TABLE:\n${JSON.stringify([a, b], null, 2)}`,
    `DOSSIER:\n${numberedDossier(dossierLines)}`,
    'Return {rulings: [{upheld, reason}], finalScore}. finalScore is a STRING ("1"-"5" or "na"), your governing score.',
  ].join("\n\n");
}

function buildChallengePrompt(
  cell: CellRef,
  dossierLines: string[],
  winner: SterileScore,
  objections: Objection[],
): string {
  return [
    `CHALLENGE ADJUDICATION TASK — element ${cell.element}`,
    "An examiner raised objections against a score. Rule on each objection and set the final score.",
    `SCORE UNDER CHALLENGE (identity stripped):\n${JSON.stringify(winner, null, 2)}`,
    `OBJECTIONS (citations already verified against the dossier):\n${JSON.stringify(objections, null, 2)}`,
    `DOSSIER:\n${numberedDossier(dossierLines)}`,
    'Return {rulings: [{upheld, reason}], finalScore}. rulings[i] corresponds to objections[i]; finalScore is a STRING ("1"-"5" or "na"), the score after ruling.',
  ].join("\n\n");
}

function mkScore(j: ScorerJson, cell: CellRef, judgeId: string, modelVersion: string, voided: boolean): CellScore {
  const score = wireToElementScore(j.score);
  return { cell, score, citations: j.citations, justification: j.justification, judgeId, modelVersion, voided };
}

/** Call a scorer; cite-check; on failure re-ask once with the failures prepended; re-check. */
async function runScorer(
  judge: JudgeClient,
  cell: CellRef,
  dossierLines: string[],
  rubricElementText: string,
): Promise<CellScore> {
  const basePrompt = buildScorerPrompt(cell, dossierLines, rubricElementText);
  let resp = await judge.call({ system: SCORER_SYSTEM, prompt: basePrompt, schema: SCORER_SCHEMA });
  let candidate = mkScore(resp.json as ScorerJson, cell, judge.id, resp.modelVersion, false);
  let check = checkCitations(candidate, dossierLines);
  if (!check.ok) {
    const correction = buildCiteCorrection(check.failures, dossierLines.length);
    resp = await judge.call({ system: SCORER_SYSTEM, prompt: correction + "\n\n" + basePrompt, schema: SCORER_SCHEMA });
    candidate = mkScore(resp.json as ScorerJson, cell, judge.id, resp.modelVersion, false);
    check = checkCitations(candidate, dossierLines);
  }
  return { ...candidate, voided: !check.ok };
}

async function runReconciler(
  judge: JudgeClient,
  cell: CellRef,
  dossierLines: string[],
  a: SterileScore,
  b: SterileScore,
): Promise<Adjudication> {
  const resp = await judge.call({
    system: ADJ_SYSTEM,
    prompt: buildReconcilePrompt(cell, dossierLines, a, b),
    schema: ADJUDICATION_SCHEMA,
  });
  const j = resp.json as AdjudicatorJson;
  const finalScore = wireToElementScore(j.finalScore);
  return {
    rulings: j.rulings,
    finalScore,
    changed: finalScore !== a.score && finalScore !== b.score,
    adjudicatorJudgeId: judge.id,
    modelVersion: resp.modelVersion,
  };
}

interface ExaminerResult {
  objections: Objection[];
  modelVersion: string;
}

async function runExaminer(
  judge: JudgeClient,
  cell: CellRef,
  dossierLines: string[],
  winner: SterileScore,
): Promise<ExaminerResult> {
  const resp = await judge.call({
    system: EXAMINER_SYSTEM,
    prompt: buildExaminerPrompt(cell, dossierLines, winner),
    schema: EXAMINER_SCHEMA,
  });
  return { objections: (resp.json as ExaminerJson).objections, modelVersion: resp.modelVersion };
}

async function runChallengeAdjudicator(
  judge: JudgeClient,
  cell: CellRef,
  dossierLines: string[],
  winner: SterileScore,
  objections: Objection[],
  provisional: ElementScore,
): Promise<Adjudication> {
  const resp = await judge.call({
    system: ADJ_SYSTEM,
    prompt: buildChallengePrompt(cell, dossierLines, winner, objections),
    schema: ADJUDICATION_SCHEMA,
  });
  const j = resp.json as AdjudicatorJson;
  const finalScore = wireToElementScore(j.finalScore);
  return {
    rulings: j.rulings,
    finalScore,
    changed: finalScore !== provisional,
    adjudicatorJudgeId: judge.id,
    modelVersion: resp.modelVersion,
  };
}

/** Quote-mining guard: an objection survives only if all its citations pass the cite-check. */
function objectionCitationsOk(o: Objection, cell: CellRef, dossierLines: string[]): boolean {
  const pseudo: CellScore = {
    cell,
    score: 1,
    citations: o.citations,
    justification: o.claim,
    judgeId: "examiner",
    modelVersion: "",
    voided: false,
  };
  return checkCitations(pseudo, dossierLines).ok;
}

/** Non-material, non-equal pairs (differ by 1) resolve to the lower score (anti-inflation). */
function provisionalFromAgreement(a: ElementScore, b: ElementScore): ElementScore {
  if (a === "na" && b === "na") return "na";
  // Exactly-one-na is material and never reaches here; both are numeric.
  return Math.min(a as number, b as number) as ElementScore;
}

interface ChallengeFlowResult {
  challenged: boolean;
  challengeReason: ChallengeReason | null;
  objections: Objection[] | null;
  examinerJudgeId: string | null;
  examinerModelVersion: string | null;
  rejectedObjections: Objection[] | null;
  challengeAdjudication: Adjudication | null;
  challengeAdjudicatorUsed: string | null;
  finalScore: ElementScore;
}

/**
 * Targeted challenge gate + examiner/adjudicator flow, shared by the both-valid path and the
 * one-voided path (the surviving score there is treated as the provisional with agreed=true —
 * final-review amendment: a valid 5 must face the same anti-inflation challenge even when its
 * partner scorer was voided).
 */
async function runChallengeFlow(
  cell: CellRef,
  dossierLines: string[],
  examinerJudge: JudgeClient,
  challengeAdjJudge: JudgeClient,
  provisional: ElementScore,
  agreed: boolean,
  sampled: boolean,
  sterileWinner: SterileScore,
): Promise<ChallengeFlowResult> {
  const reason = challengeReason(provisional, agreed, sampled);

  let challenged = false;
  let objections: Objection[] | null = null;
  let examinerJudgeId: string | null = null;
  let examinerModelVersion: string | null = null;
  let rejectedObjections: Objection[] | null = null;
  let challengeAdjudication: Adjudication | null = null;
  let challengeAdjudicatorUsed: string | null = null;
  let finalScore = provisional;

  if (reason !== null) {
    challenged = true;
    examinerJudgeId = examinerJudge.id;
    const { objections: raw, modelVersion } = await runExaminer(examinerJudge, cell, dossierLines, sterileWinner);
    examinerModelVersion = modelVersion;
    const surviving: Objection[] = [];
    const rejected: Objection[] = [];
    for (const o of raw) {
      (objectionCitationsOk(o, cell, dossierLines) ? surviving : rejected).push(o);
    }
    objections = surviving;
    rejectedObjections = rejected;

    // Quote-mining guard: if ALL objections were dropped, there is no surviving evidence to
    // adjudicate. Do not call the challenge adjudicator — the provisional score stands.
    if (surviving.length > 0) {
      challengeAdjudication = await runChallengeAdjudicator(
        challengeAdjJudge,
        cell,
        dossierLines,
        sterileWinner,
        surviving,
        provisional,
      );
      challengeAdjudicatorUsed = challengeAdjJudge.id;
      finalScore = challengeAdjudication.finalScore;
    }
  }

  return {
    challenged,
    challengeReason: reason,
    objections,
    examinerJudgeId,
    examinerModelVersion,
    rejectedObjections,
    challengeAdjudication,
    challengeAdjudicatorUsed,
    finalScore,
  };
}

export async function gradeCell(opts: GradeCellOptions): Promise<CellRecord> {
  const { cell, dossierLines, judges, cellIndex, seed, sampleRate, rubricElementText } = opts;
  const roles = assignRoles(
    judges.map((j) => j.id),
    cellIndex,
    seed,
  );
  const byId = new Map(judges.map((j) => [j.id, j]));
  const scorerA = byId.get(roles.scorers[0])!;
  const scorerB = byId.get(roles.scorers[1])!;
  const reconcilerJudge = byId.get(roles.reconciler)!;
  const examinerJudge = byId.get(roles.examiner)!;
  const challengeAdjJudge = byId.get(roles.challengeAdjudicator)!;

  const [scoreA, scoreB] = await Promise.all([
    runScorer(scorerA, cell, dossierLines, rubricElementText),
    runScorer(scorerB, cell, dossierLines, rubricElementText),
  ]);
  const scores: [CellScore, CellScore] = [scoreA, scoreB];

  if (scoreA.voided && scoreB.voided) {
    throw new GradingError(`both scores voided after cite-check for ${cell.subjectId}/${cell.element}`);
  }

  // Exactly one voided: no reconciliation is possible (no second opinion), but the surviving
  // score still runs the same targeted-challenge flow as the both-valid path (final-review
  // amendment). Treated as agreed=true — there is no disagreement to have, not an absence of one.
  if (scoreA.voided || scoreB.voided) {
    const valid = scoreA.voided ? scoreB : scoreA;
    const sterileWinner = sterilize(valid);
    // Sampling seed is offset by a prime so "which cells get an extra challenge" is independent
    // of the role-assignment draw (seed + cellIndex); see rules.assignRoles.
    const sampled = seededShuffle(RANGE_100, seed + cellIndex + 7919)[0] < sampleRate * 100;
    const flow = await runChallengeFlow(
      cell,
      dossierLines,
      examinerJudge,
      challengeAdjJudge,
      valid.score,
      /* agreed */ true,
      sampled,
      sterileWinner,
    );
    return {
      cell,
      scores,
      materialDisagreement: false,
      reconciliation: null,
      challenged: flow.challenged,
      challengeReason: flow.challengeReason,
      objections: flow.objections,
      examinerJudgeId: flow.examinerJudgeId,
      challengeAdjudication: flow.challengeAdjudication,
      examinerModelVersion: flow.examinerModelVersion,
      rejectedObjections: flow.rejectedObjections,
      finalScore: flow.finalScore,
      roles: {
        scorers: roles.scorers,
        reconciler: null,
        examiner: flow.examinerJudgeId,
        challengeAdjudicator: flow.challengeAdjudicatorUsed,
      },
      seed,
    };
  }

  // Both valid — sterilize before any cross-judge exposure (G1).
  const sterileA = sterilize(scoreA);
  const sterileB = sterilize(scoreB);
  const material = isMaterialDisagreement(scoreA.score, scoreB.score);

  let reconciliation: Adjudication | null = null;
  let reconcilerUsed: string | null = null;
  let provisional: ElementScore;
  let sterileWinner: SterileScore;

  if (material) {
    reconciliation = await runReconciler(reconcilerJudge, cell, dossierLines, sterileA, sterileB);
    reconcilerUsed = reconcilerJudge.id;
    provisional = reconciliation.finalScore;
    sterileWinner = {
      score: reconciliation.finalScore,
      citations: [],
      justification: reconciliation.rulings.map((r) => r.reason).join(" "),
    };
  } else {
    provisional = provisionalFromAgreement(scoreA.score, scoreB.score);
    sterileWinner = provisional === scoreA.score ? sterileA : sterileB;
  }

  const agreed = !material;
  // Sampling seed is offset by a prime so "which cells get an extra challenge" is independent
  // of the role-assignment draw (seed + cellIndex); see rules.assignRoles.
  const sampled = seededShuffle(RANGE_100, seed + cellIndex + 7919)[0] < sampleRate * 100;
  const flow = await runChallengeFlow(
    cell,
    dossierLines,
    examinerJudge,
    challengeAdjJudge,
    provisional,
    agreed,
    sampled,
    sterileWinner,
  );

  return {
    cell,
    scores,
    materialDisagreement: material,
    reconciliation,
    challenged: flow.challenged,
    challengeReason: flow.challengeReason,
    objections: flow.objections,
    examinerJudgeId: flow.examinerJudgeId,
    examinerModelVersion: flow.examinerModelVersion,
    rejectedObjections: flow.rejectedObjections,
    challengeAdjudication: flow.challengeAdjudication,
    finalScore: flow.finalScore,
    roles: {
      scorers: roles.scorers,
      reconciler: reconcilerUsed,
      examiner: flow.examinerJudgeId,
      challengeAdjudicator: flow.challengeAdjudicatorUsed,
    },
    seed,
  };
}

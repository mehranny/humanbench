import { seededShuffle } from "../panel/protocol";

/** One harvested channel signal, ready to render as a dossier evidence line. */
export interface ChannelSummary {
  channel: "github" | "x" | "openalex" | "blog";
  observed: boolean; // true -> OBSERVED, false -> STATED
  element: string; // "E1".."E8"
  confidence: "H" | "M" | "L";
  date: string; // ISO date, e.g. "2026-07-12"
  text: string; // blinded evidence text (no real names/handles/orgs)
}

export interface SubjectDossierInput {
  subjectId: string;
  summaries: ChannelSummary[];
}

export interface BlindedDossier {
  blindId: string; // "subject-01", ...
  lines: string[]; // v1-format numbered evidence lines
}

export interface DossierBuildResult {
  dossiers: BlindedDossier[];
  key: Record<string, string>; // blindId -> real subjectId
}

function formatLine(n: number, s: ChannelSummary): string {
  const claimType = s.observed ? "OBSERVED" : "STATED";
  return `${n}. (${claimType}, ${s.confidence}, ${s.date}) [${s.element}] ${s.text}`;
}

/**
 * Build blinded dossiers. Blind ids (subject-01, subject-02, ...) are assigned over a SEEDED SHUFFLE
 * of the inputs so the blind-id order does not reveal the input order; `key` maps each blind id back
 * to the real subject id. Pure and deterministic given `seed`.
 */
export function buildDossiers(inputs: SubjectDossierInput[], seed: number): DossierBuildResult {
  const order = seededShuffle(inputs, seed);
  const dossiers: BlindedDossier[] = [];
  const key: Record<string, string> = {};

  order.forEach((input, i) => {
    const blindId = `subject-${String(i + 1).padStart(2, "0")}`;
    key[blindId] = input.subjectId;
    dossiers.push({ blindId, lines: input.summaries.map((s, j) => formatLine(j + 1, s)) });
  });

  return { dossiers, key };
}

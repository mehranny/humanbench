export type ElementScore = 1 | 2 | 3 | 4 | 5 | "na";

export interface Citation {
  line: number;
  quote: string;
}

export interface CellRef {
  subjectId: string;
  element: string; // "E1".."E8"
}

export interface CellScore {
  cell: CellRef;
  score: ElementScore;
  citations: Citation[];
  justification: string;
  judgeId: string;
  modelVersion: string;
  voided: boolean; // set true when the score still fails cite-check after its one re-ask (Task 5)
}

/** Identity-stripped view (G1 blinding). No judgeId / modelVersion / cell / voided. */
export interface SterileScore {
  score: ElementScore;
  citations: Citation[];
  justification: string;
}

export interface Objection {
  kind: "overcredit" | "miscite" | "na-dodge" | "absence-as-1";
  claim: string;
  citations: Citation[];
}

export interface Adjudication {
  rulings: { upheld: boolean; reason: string }[];
  finalScore: ElementScore;
  changed: boolean;
  adjudicatorJudgeId: string;
  modelVersion: string;
}

export interface CellRecord {
  cell: CellRef;
  scores: [CellScore, CellScore];
  materialDisagreement: boolean;
  reconciliation: Adjudication | null; // present iff materialDisagreement
  challenged: boolean;
  challengeReason: "high-score" | "agreed-na" | "sampled" | null;
  objections: Objection[] | null;
  examinerJudgeId: string | null;
  examinerModelVersion: string | null; // from the examiner call's response modelVersion; null when unchallenged
  rejectedObjections: Objection[] | null; // objections dropped by the cite-check filter; null when unchallenged, [] when none dropped
  challengeAdjudication: Adjudication | null;
  finalScore: ElementScore;
  roles: {
    scorers: [string, string];
    reconciler: string | null;
    examiner: string | null;
    challengeAdjudicator: string | null;
  };
  seed: number;
}

/** Thrown when a cell cannot produce a valid score (both scorers voided). Caller re-runs the cell. */
export class GradingError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "GradingError";
  }
}

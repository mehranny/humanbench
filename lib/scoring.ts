export type ClaimType = "OBSERVED" | "STATED" | "THIRD_PARTY";
export type Confidence = "H" | "M" | "L";

export type Claim = {
  id: string;
  person: string;
  element: string; // E1..E8
  claim: string;
  quote: string;
  sourceUrl: string;
  date: string;
  claimType: ClaimType;
  confidence: Confidence;
  verified: boolean;
};

const CONFIDENCE_W: Record<Confidence, number> = { H: 3, M: 2, L: 1 };
const TYPE_W: Record<ClaimType, number> = { OBSERVED: 1.0, STATED: 0.6, THIRD_PARTY: 0.4 };

export function claimMass(c: Claim): number {
  return CONFIDENCE_W[c.confidence] * TYPE_W[c.claimType];
}

/** Normalized 0–100 per element (max evidence mass = 100); null = no verified claims (n/a). */
export function elementScores(claims: Claim[]): Record<string, Record<string, number | null>> {
  const mass: Record<string, Record<string, number>> = {};
  const persons = new Set<string>();
  const elements = new Set<string>();
  for (const c of claims) {
    persons.add(c.person);
    elements.add(c.element);
    if (!c.verified) continue;
    (mass[c.person] ??= {})[c.element] = (mass[c.person]?.[c.element] ?? 0) + claimMass(c);
  }
  const out: Record<string, Record<string, number | null>> = {};
  for (const el of elements) {
    const max = Math.max(0, ...[...persons].map((p) => mass[p]?.[el] ?? 0));
    for (const p of persons) {
      const m = mass[p]?.[el] ?? 0;
      (out[p] ??= {})[el] = m === 0 ? null : Math.round((m / max) * 1000) / 10;
    }
  }
  return out;
}

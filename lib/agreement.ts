export type Judgment = {
  judge: string;
  subject: string;
  element: string;
  score: number | null; // anchored 1-5; null = n/a
  justification: string;
  modelVersion?: string;
};

export function pairwiseAgreement(judgments: Judgment[]) {
  const judges = [...new Set(judgments.map((j) => j.judge))].sort();
  const elements = [...new Set(judgments.map((j) => j.element))].sort();
  const get = (judge: string, subject: string, element: string) =>
    judgments.find((j) => j.judge === judge && j.subject === subject && j.element === element)?.score ?? null;
  const subjects = [...new Set(judgments.map((j) => j.subject))];
  const rows: { pair: [string, string]; element: string; exact: number; within1: number; n: number }[] = [];
  for (let a = 0; a < judges.length; a++) {
    for (let b = a + 1; b < judges.length; b++) {
      for (const el of elements) {
        const pairs = subjects
          .map((s) => [get(judges[a], s, el), get(judges[b], s, el)] as const)
          .filter(([x, y]) => x != null && y != null) as [number, number][];
        if (pairs.length === 0) continue;
        rows.push({
          pair: [judges[a], judges[b]],
          element: el,
          exact: pairs.filter(([x, y]) => x === y).length / pairs.length,
          within1: pairs.filter(([x, y]) => Math.abs(x - y) <= 1).length / pairs.length,
          n: pairs.length,
        });
      }
    }
  }
  return rows;
}

export function disagreements(judgments: Judgment[]) {
  const cells = new Map<string, Judgment[]>();
  for (const j of judgments) {
    const k = JSON.stringify([j.subject, j.element]);
    cells.set(k, [...(cells.get(k) ?? []), j]);
  }
  return [...cells.entries()]
    .map(([k, js]) => {
      const [subject, element] = JSON.parse(k);
      const scores = Object.fromEntries(js.map((j) => [j.judge, j.score]));
      const nums = js.map((j) => j.score).filter((s): s is number => s != null);
      return {
        subject, element, scores,
        spread: nums.length ? Math.max(...nums) - Math.min(...nums) : 0,
        justifications: Object.fromEntries(js.map((j) => [j.judge, j.justification])),
      };
    })
    .sort((a, b) => b.spread - a.spread);
}

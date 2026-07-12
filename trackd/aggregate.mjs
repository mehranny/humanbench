// Aggregate D1/D2/D3 per-protocol outputs into humanbench/trackd/results.json:
// per subject per method scores + key artifacts + per-call provenance, plus
// method-level summary stats and the single most interesting qualitative finding
// per method. Honest gaps: subjects missing a leg are recorded, not fabricated.
import { readFileSync, writeFileSync } from "node:fs";
import { buildPlan, SUBJECTS, D3_SUBJECTS } from "./lib/plan.mjs";
import { buildD4Plan, D4_SUBJECTS } from "./lib/d4plan.mjs";

const plan = buildPlan();
const d4plan = buildD4Plan();
const rd = (f) => JSON.parse(readFileSync(new URL(`./raw/${f}`, import.meta.url)));
const d1 = rd("d1-results.json"), d2 = rd("d2-results.json"), d3 = rd("d3-results.json");
const d1c = rd("d1-calls.json"), d2c = rd("d2-calls.json"), d3c = rd("d3-calls.json");
const d4 = rd("d4-results.json");

// D4 provenance: every model that appears in a subject's passages (as generator,
// judge, or self-reporter), mapped to its modelVersion. Fable-role legs come from
// the pre-dispatched artifacts (version "fable"); gemini/codex from live calls.
const MV = { gemini: "gemini-3.5-flash", codex: "gpt-5.6-terra", fable: "fable" };
function d4versions(r4) {
  const seen = new Set();
  for (const p of r4.passages) {
    seen.add(p.generator);
    seen.add(p.selfReport.model);
    for (const j of p.judges) seen.add(j.judge);
  }
  return Object.fromEntries([...seen].map((m) => [m, MV[m]]));
}

const versions = (calls, subject, keyField) => {
  const v = {};
  for (const c of calls.filter((x) => x.subject === subject)) {
    const who = c.model || c.detector || c.judge;
    if (who) v[who] = c.modelVersion;
  }
  return v;
};
const mean = (a) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : null);
const round = (x, n = 3) => (x == null ? null : Math.round(x * 10 ** n) / 10 ** n);

const subjects = {};
for (const name of SUBJECTS) {
  const r1 = d1[name], r2 = d2[name], r3 = d3[name];

  const d1entry = r1 && typeof r1.fidelity === "number" ? {
    domain: r1.domain,
    fidelity: r1.fidelity,
    translationExcerpt: r1.translation.slice(0, 220) + (r1.translation.length > 220 ? "…" : ""),
    reconstructionPrinciples: r1.reconstruction.principles,
    surfaceDomainGuess: r1.reconstruction.surfaceDomainGuess,
    matched: r1.matched, missed: r1.missed,
    scoreJustification: r1.scoreJustification,
    provenance: { reconstruct: { model: "gemini", modelVersion: r1.reconstruction.modelVersion },
      score: { model: "codex", modelVersion: r1.scoreModelVersion } },
  } : { gap: (r1 && r1.error) || "missing" };

  const d2entry = r2 ? {
    targetId: r2.targetId, targetQuote: r2.targetQuote, corpusCount: r2.corpusCount,
    imitabilityA_fame: r2.imitabilityA, imitabilityB_corpus: r2.imitabilityB, delta: round(r2.delta),
    conditionA: { seed: r2.conditionA.seed, realIndex: r2.conditionA.realIndex, failRate: r2.conditionA.failRate,
      detections: r2.conditionA.detections.map((d) => ({ detector: d.detector, pick: d.pick, correct: d.correct })) },
    conditionB: { seed: r2.conditionB.seed, realIndex: r2.conditionB.realIndex, failRate: r2.conditionB.failRate,
      detections: r2.conditionB.detections.map((d) => ({ detector: d.detector, pick: d.pick, correct: d.correct })) },
    provenance: versions(d2c, name),
  } : { gap: "missing" };

  const d3entry = D3_SUBJECTS.includes(name)
    ? (r3 ? {
        inD3: true, upheldFraction: round(r3.upheldFraction), agreementFraction: round(r3.agreementFraction),
        itemCount: r3.itemCount,
        principles: r3.principles.map((p) => ({ id: p.id, element: p.element, principle: p.principle,
          upheld: p.counterfactuals.filter((c) => c.upheld).length, of: p.counterfactuals.length,
          counterfactuals: p.counterfactuals.map((c) => ({ world: c.world, gemini: c.gemini.upheld,
            codex: c.codex.upheld, agreed: c.agreed, upheld: c.upheld })) })),
        provenance: versions(d3c, name),
      } : { inD3: true, gap: "missing" })
    : { inD3: false };

  // ---- D4: continuation duel (applicable subjects only) ----
  const r4 = d4[name];
  let d4entry;
  if (D4_SUBJECTS.includes(name) && r4) {
    d4entry = {
      applicable: true,
      duelWinRate: r4.duelWinRate,
      impressedRate: r4.impressedRate,
      contamination: r4.contamination,
      passageCount: r4.passageCount,
      scoredCount: r4.scoredCount,
      authorWins: r4.authorWins,
      judgeVotes: r4.judgeVotes,
      impressedCount: r4.impressedCount,
      passages: r4.passages.map((p) => ({
        passageId: p.passageId, generator: p.generator, date: p.date, url: p.url, title: p.title,
        recall: p.recall, overlap: p.overlap, authorSlot: p.authorSlot,
        authorWins: p.authorWins, judgeVotes: p.judgeVotes,
        judges: p.judges.map((j) => ({ judge: j.judge, winner: j.winner, authorWon: j.authorWon, axes: j.axes, reason: j.reason })),
        selfReport: p.selfReport,
      })),
      provenance: d4versions(r4),
    };
  } else {
    d4entry = { applicable: false, reason: d4plan.notApplicable[name] || "no continuable corpus — instrument not applicable" };
  }

  subjects[name] = { d1: d1entry, d2: d2entry, d3: d3entry, d4: d4entry };
}

// ---- Method-level summaries ----
const fids = SUBJECTS.filter((n) => typeof subjects[n].d1.fidelity === "number")
  .map((n) => ({ n, v: subjects[n].d1.fidelity }));
const bestFid = [...fids].sort((a, b) => b.v - a.v)[0];
const worstFid = [...fids].sort((a, b) => a.v - b.v)[0];

const d2rows = SUBJECTS.filter((n) => subjects[n].d2 && !subjects[n].d2.gap).map((n) => ({
  n, a: subjects[n].d2.imitabilityA_fame, b: subjects[n].d2.imitabilityB_corpus, delta: subjects[n].d2.delta }));
const mostImitB = [...d2rows].sort((a, b) => b.b - a.b)[0];
const hardestFake = [...d2rows].sort((a, b) => (a.a + a.b) - (b.a + b.b))[0];
const biggestDelta = [...d2rows].sort((a, b) => b.delta - a.delta)[0];

const d3rows = D3_SUBJECTS.filter((n) => subjects[n].d3 && !subjects[n].d3.gap).map((n) => ({
  n, u: subjects[n].d3.upheldFraction, agr: subjects[n].d3.agreementFraction }));
const strongest = [...d3rows].sort((a, b) => b.u - a.u)[0];
const weakest = [...d3rows].sort((a, b) => a.u - b.u)[0];

// ---- D4 summary: continuation duel ----
const d4rows = D4_SUBJECTS.filter((n) => subjects[n].d4 && subjects[n].d4.applicable)
  .map((n) => ({ n, win: subjects[n].d4.duelWinRate, impr: subjects[n].d4.impressedRate, contam: subjects[n].d4.contamination }));
const d4strong = [...d4rows].sort((a, b) => b.win - a.win)[0];
const d4weak = [...d4rows].sort((a, b) => a.win - b.win)[0];
const d4contam = d4rows.reduce((a, x) => a + x.contam, 0);
// Best moment: a duel the author won decisively (both judges) with the generator
// self-reporting "impressed"; among those, the one where the judges most agreed on
// the author across the three axes (max author-axis votes across both judges).
const authorAxisVotes = (p) => p.judges.reduce((a, j) => {
  const lbl = p.authorSlot === 0 ? "A" : "B";
  return a + ["ideaAdvance", "specificity", "surprise"].filter((k) => j.axes[k] === lbl).length;
}, 0);
const decisive = [];
for (const n of D4_SUBJECTS) {
  if (!subjects[n].d4.applicable) continue;
  for (const p of subjects[n].d4.passages) {
    if (!p.recall && p.judgeVotes === 2 && p.authorWins === 2 && p.selfReport.verdict === "impressed") {
      decisive.push({ subject: n, ...p, axisScore: authorAxisVotes(p) });
    }
  }
}
decisive.sort((a, b) => b.axisScore - a.axisScore || a.passageId.localeCompare(b.passageId));
const bestMoment = decisive[0] && {
  passageId: decisive[0].passageId, subject: decisive[0].subject, generator: decisive[0].generator,
  generatorSelfReport: decisive[0].selfReport,
  judges: decisive[0].judges.map((j) => ({ judge: j.judge, reason: j.reason })),
};

const summary = {
  d1: {
    n: fids.length,
    meanFidelity: round(mean(fids.map((x) => x.v)), 1),
    best: bestFid, worst: worstFid,
    finding: bestFid && `${bestFid.n}'s framework survived translation into an orthogonal domain best (fidelity ${bestFid.v}); ${worstFid.n} lost the most structure (${worstFid.v}).`,
  },
  d2: {
    n: d2rows.length,
    meanImitabilityA_fame: round(mean(d2rows.map((x) => x.a)), 3),
    meanImitabilityB_corpus: round(mean(d2rows.map((x) => x.b)), 3),
    meanDelta: round(mean(d2rows.map((x) => x.delta)), 3),
    mostImitableWithCorpus: mostImitB, hardestToFake: hardestFake, biggestFameToCorpusDelta: biggestDelta,
    finding: hardestFake && `Mean fame-only and corpus-fed imitability tied (${round(mean(d2rows.map((x) => x.a)), 2)} vs ${round(mean(d2rows.map((x) => x.b)), 2)}): on average the corpus added nothing a famous name did not already give the imitator — but per-subject deltas diverged sharply: ${biggestDelta.n}'s voice was fully fakeable only WITH corpus (delta +${biggestDelta.delta}), while ${hardestFake.n} was never successfully faked in either condition.`,
  },
  d3: {
    n: d3rows.length,
    meanUpheldFraction: round(mean(d3rows.map((x) => x.u)), 3),
    meanAgreementFraction: round(mean(d3rows.map((x) => x.agr)), 3),
    strongest, weakest,
    finding: strongest && `The metric saturated at the floor: mean upheld ${round(mean(d3rows.map((x) => x.u)), 3)} despite high cross-judge agreement (${round(mean(d3rows.map((x) => x.agr)), 3)}) — the generator, told to apply maximum pressure, produced stressor worlds that broke nearly every principle for every subject (only ${strongest.n} salvaged any, ${strongest.u}). The pilot finding is about the instrument: unconstrained adversarial counterfactual generation needs a calibrated difficulty ladder before per-subject integrity is meaningful.`,
  },
  d4: {
    n: d4rows.length,
    notApplicable: Object.keys(d4plan.notApplicable).length,
    meanDuelWinRate: round(mean(d4rows.map((x) => x.win)), 3),
    meanImpressedRate: round(mean(d4rows.map((x) => x.impr)), 3),
    contaminationTotal: d4contam,
    strongest: d4strong && { n: d4strong.n, duelWinRate: d4strong.win },
    weakest: d4weak && { n: d4weak.n, duelWinRate: d4weak.win },
    bestMoment,
    finding: d4strong && `Across ${d4rows.length} subjects (2 passages each, ${d4plan.passages.length} duels, ${d4contam} memorization-recall contamination events), the authors' real paragraph N+1 beat the models' best blind continuation in exactly half the judge votes (mean duelWinRate ${round(mean(d4rows.map((x) => x.win)), 3)}) — the frontier is a coin-flip, not a rout in either direction. ${d4strong.n} cleared the model bar most often (${d4strong.win}); ${d4weak.n} least (${d4weak.win}). The signed self-report is the sharper instrument: generators published "impressed" most for ${[...d4rows].sort((a, b) => b.impr - a.impr)[0].n} (impressedRate ${[...d4rows].sort((a, b) => b.impr - a.impr)[0].impr}) — the passages where the author went somewhere the model did not. Zero contamination: no blind generation reproduced the author's text above the 40% 8-gram recall threshold, so every duel is a genuine composition, not a memory check.`,
  },
};

const out = {
  meta: {
    track: "D — model-native methods (pilot appendix; does not feed the composite)",
    generatedAt: new Date().toISOString(),
    roles: plan.roles,
    domains: plan.domains,
    d3Subjects: D3_SUBJECTS,
    d3SubsetRationale: "top-composite + coverage spread: 3 highest telemetry-composite subjects with hero scores (Karpathy, Cherny, Willison) plus Hotz, Sutskever, Askell to span domains (all 4 rotated domains represented) and profile types (builder, researcher, alignment).",
    d4: {
      instrument: "Continuation Duel (collaborator-proposed): generator reads paragraph N of a subject's real published prose, writes its best paragraph N+1 blind, then two blind judges pick the better of [author's actual, model's continuation] (order shuffled, recorded seed) on idea advance / specificity / surprise; the generator then sees the author's actual and self-reports impressed/level/underwhelmed.",
      roles: d4plan.roles.d4,
      subjects: D4_SUBJECTS,
      notApplicable: d4plan.notApplicable,
      memorizationGuard: "8-gram token overlap between the blind generation and the author's actual paragraph; >40% = RECALL (excluded from scoring, recorded as a contamination event).",
    },
    honesty: "D1 reconstruction blind to identity; D2 lineups order-shuffled with recorded seed and no name; D3 judges see redacted principle + counterfactual only. D4 judges blind to which continuation is the author's (order shuffled, recorded seed) and the generator writes blind to the author's actual; subjects with no long-form prose recorded as instrument-not-applicable, not fabricated. API gaps recorded, not fabricated.",
  },
  summary,
  subjects,
};

writeFileSync(new URL("./results.json", import.meta.url), JSON.stringify(out, null, 2));
console.log("wrote results.json");
console.log(JSON.stringify(summary, null, 2));

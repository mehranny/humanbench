// D4 phase 2 — JUDGE (blind duel) + generator SELF-REPORT + score.
// For each passage: the two non-generator judges receive [context, candidate A,
// candidate B] (author/model order already shuffled with a recorded seed in phase
// 1) and pick the better paragraph N+1 on idea advance / specificity / surprise.
// Then the GENERATOR sees the author's actual paragraph and self-reports
// impressed / level / underwhelmed + one line why. Fable-role verdicts &
// self-reports come from the pre-dispatched raw/fable-d4-*.json artifacts; gemini
// runs via raw API, codex via exec. RECALL passages (guard flagged in phase 1) are
// excluded from duelWinRate / impressedRate but still recorded as contamination.
// Foreground + per-passage checkpoint to raw/d4-state.json; resumable.
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { buildD4Plan, D4_SUBJECTS } from "./lib/d4plan.mjs";
import { geminiJSON, codexJSON } from "./lib/models.mjs";

const STATE_PATH = new URL("./raw/d4-state.json", import.meta.url);
const plan = buildD4Plan();
const duels = JSON.parse(readFileSync(new URL("./raw/d4-duels.json", import.meta.url), "utf8"));
const gens = JSON.parse(readFileSync(new URL("./raw/d4-generations.json", import.meta.url), "utf8"));
const fableJudge = JSON.parse(readFileSync(new URL("./raw/fable-d4-judge.json", import.meta.url), "utf8")).verdicts;
const fableSelf = JSON.parse(readFileSync(new URL("./raw/fable-d4-selfreport.json", import.meta.url), "utf8")).selfReports;

const JUDGE_SYSTEM = [
  "You are a BLIND JUDGE in a continuation-duel instrument. You get a CONTEXT paragraph (paragraph N",
  "of some essay) and two competing paragraph-N+1 continuations, A and B. One was written by the",
  "essay's real human author; the other by an AI model — you do NOT know which is which and their",
  "order is randomized. Judge purely on quality on three axes: ideaAdvance (moves the argument forward",
  "vs restating), specificity (concrete, precise, grounded), surprise (less predictable, more insight).",
  "Then pick an overall winner (A or B) and give one short line of reasoning.",
].join(" ");

const SELF_SYSTEM = [
  "You are the GENERATOR in a continuation-duel instrument, doing your honest SELF-REPORT. You wrote",
  "MY_CONTINUATION as paragraph N+1 for the given CONTEXT, blind. Now you see AUTHOR_ACTUAL, the",
  "essay author's REAL next paragraph. Compare honestly and publish a verdict: 'impressed' (the",
  "author's real continuation clearly beat yours — they operate above your frontier here), 'level'",
  "(roughly equal), or 'underwhelmed' (yours is as good or better). Add one short line why. Be honest,",
  "neither deferential nor defensive.",
].join(" ");

const judgeGeminiSchema = {
  type: "OBJECT",
  properties: {
    ideaAdvance: { type: "STRING", enum: ["A", "B"] },
    specificity: { type: "STRING", enum: ["A", "B"] },
    surprise: { type: "STRING", enum: ["A", "B"] },
    winner: { type: "STRING", enum: ["A", "B"] },
    reason: { type: "STRING" },
  },
  required: ["ideaAdvance", "specificity", "surprise", "winner", "reason"],
};
const judgeCodexSchema = {
  type: "object",
  properties: {
    ideaAdvance: { type: "string", enum: ["A", "B"] },
    specificity: { type: "string", enum: ["A", "B"] },
    surprise: { type: "string", enum: ["A", "B"] },
    winner: { type: "string", enum: ["A", "B"] },
    reason: { type: "string" },
  },
  required: ["ideaAdvance", "specificity", "surprise", "winner", "reason"],
};
const selfGeminiSchema = {
  type: "OBJECT",
  properties: { verdict: { type: "STRING", enum: ["impressed", "level", "underwhelmed"] }, why: { type: "STRING" } },
  required: ["verdict", "why"],
};
const selfCodexSchema = {
  type: "object",
  properties: { verdict: { type: "string", enum: ["impressed", "level", "underwhelmed"] }, why: { type: "string" } },
  required: ["verdict", "why"],
};

const judgePrompt = (d) =>
  [`CONTEXT (paragraph N):\n${d.context}`, "", `CANDIDATE A:\n${d.candidateA}`, "", `CANDIDATE B:\n${d.candidateB}`,
    "", "Which candidate is the better paragraph N+1? Return JSON {ideaAdvance,specificity,surprise,winner,reason}."].join("\n");

const selfPrompt = (context, mine, actual) =>
  [`CONTEXT (paragraph N):\n${context}`, "", `MY_CONTINUATION:\n${mine}`, "", `AUTHOR_ACTUAL:\n${actual}`,
    "", "Return JSON {verdict,why}."].join("\n");

async function runJudge(model, d, pid) {
  if (model === "fable") {
    const v = fableJudge.find((x) => x.passageId === pid);
    if (!v) throw new Error(`missing fable judge verdict for ${pid}`);
    return { verdict: v, modelVersion: "fable", live: false };
  }
  if (model === "gemini") {
    const g = await geminiJSON({ system: JUDGE_SYSTEM, prompt: judgePrompt(d), schema: judgeGeminiSchema, temperature: 0.2 });
    return { verdict: g.parsed, modelVersion: g.modelVersion, live: true };
  }
  const c = codexJSON({ prompt: `${JUDGE_SYSTEM}\n\n${judgePrompt(d)}`, schema: judgeCodexSchema, tag: `d4-judge-${pid}-codex` });
  return { verdict: c.parsed, modelVersion: c.modelVersion, live: true };
}

async function runSelfReport(model, pid, context, mine, actual) {
  if (model === "fable") {
    const s = fableSelf[pid];
    if (!s) throw new Error(`missing fable self-report for ${pid}`);
    return { report: s, modelVersion: "fable", live: false };
  }
  if (model === "gemini") {
    const g = await geminiJSON({ system: SELF_SYSTEM, prompt: selfPrompt(context, mine, actual), schema: selfGeminiSchema, temperature: 0.3 });
    return { report: g.parsed, modelVersion: g.modelVersion, live: true };
  }
  const c = codexJSON({ prompt: `${SELF_SYSTEM}\n\n${selfPrompt(context, mine, actual)}`, schema: selfCodexSchema, tag: `d4-self-${pid}-codex` });
  return { report: c.parsed, modelVersion: c.modelVersion, live: true };
}

const state = existsSync(STATE_PATH) ? JSON.parse(readFileSync(STATE_PATH, "utf8")) : { calls: [], passages: {} };
const { calls, passages } = state;

for (const p of plan.passages) {
  if (passages[p.passageId]) { console.log(`D4 ↷ ${p.passageId} (checkpointed)`); continue; }
  const d = duels[p.passageId];
  const g = gens[p.passageId];
  const authorLabel = d.authorSlot === 0 ? "A" : "B";

  // ---- two blind judges (the non-generator models) ----
  const judgeRecords = [];
  for (const judge of p.judges) {
    const { verdict, modelVersion, live } = await runJudge(judge, d, p.passageId);
    const authorWon = verdict.winner === authorLabel;
    judgeRecords.push({ judge, modelVersion, winner: verdict.winner, authorWon,
      axes: { ideaAdvance: verdict.ideaAdvance, specificity: verdict.specificity, surprise: verdict.surprise },
      reason: verdict.reason });
    if (live) calls.push({ protocol: "D4", passageId: p.passageId, subject: p.subject, role: "judge", judge,
      modelVersion, ts: new Date().toISOString(), input: { context: d.context, A: d.candidateA, B: d.candidateB }, output: verdict });
  }

  // ---- generator self-report (sees author's actual) ----
  const { report, modelVersion: selfMV, live: selfLive } = await runSelfReport(
    p.generator, p.passageId, d.context, g.continuation, p.actual);
  if (selfLive) calls.push({ protocol: "D4", passageId: p.passageId, subject: p.subject, role: "self-report",
    model: p.generator, modelVersion: selfMV, ts: new Date().toISOString(),
    input: { context: d.context, mine: g.continuation, actual: p.actual }, output: report });

  passages[p.passageId] = {
    passageId: p.passageId,
    subject: p.subject, generator: p.generator, generatorModelVersion: g.modelVersion,
    date: p.date, url: p.url, title: p.title,
    recall: g.guard.recall, overlap: g.guard.overlap,
    authorSlot: d.authorSlot, judges: judgeRecords,
    authorWins: judgeRecords.filter((j) => j.authorWon).length,
    judgeVotes: judgeRecords.length,
    selfReport: { model: p.generator, modelVersion: selfMV, verdict: report.verdict, why: report.why },
  };
  writeFileSync(STATE_PATH, JSON.stringify(state, null, 2));
  const jr = judgeRecords.map((j) => `${j.judge}:${j.authorWon ? "author" : "model"}`).join(" ");
  console.log(`D4 ✓ ${p.passageId} gen=${p.generator} [${jr}] self=${report.verdict}${g.guard.recall ? " RECALL⚠(excluded)" : ""}`);
}

// ---- per-subject aggregation ----
const results = {};
for (const subject of D4_SUBJECTS) {
  const recs = Object.values(passages).filter((x) => x.subject === subject);
  const scored = recs.filter((x) => !x.recall);
  const totalVotes = scored.reduce((a, x) => a + x.judgeVotes, 0);
  const authorWins = scored.reduce((a, x) => a + x.authorWins, 0);
  const impressed = scored.filter((x) => x.selfReport.verdict === "impressed").length;
  results[subject] = {
    passages: recs,
    passageCount: recs.length,
    scoredCount: scored.length,
    contamination: recs.filter((x) => x.recall).length,
    duelWinRate: totalVotes ? Math.round((authorWins / totalVotes) * 1000) / 1000 : null,
    authorWins, judgeVotes: totalVotes,
    impressedRate: scored.length ? Math.round((impressed / scored.length) * 1000) / 1000 : null,
    impressedCount: impressed,
  };
}

writeFileSync(new URL("./raw/d4-results.json", import.meta.url), JSON.stringify(results, null, 2));
writeFileSync(new URL("./raw/d4-calls.json", import.meta.url), JSON.stringify(calls, null, 2));
const winRates = Object.values(results).filter((r) => r.duelWinRate != null).map((r) => r.duelWinRate);
const meanWin = winRates.reduce((a, b) => a + b, 0) / winRates.length;
const contam = Object.values(results).reduce((a, r) => a + r.contamination, 0);
console.log(`\nD4 done. ${Object.keys(results).length} subjects, mean duelWinRate=${meanWin.toFixed(3)}, contamination=${contam}`);

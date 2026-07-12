import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { buildSystem, buildPrompt, type ConsultationSpec, type ExchangeRecord } from "./runner";

interface IndexResponse {
  model: string;
  version: string;
  file: string;
  caveat: string | null;
}

/**
 * Archive one consultation exchange in the v1 panel/NN-<slug> format.
 * Writes prompt.md, one response file per attempt (rejected attempts kept verbatim),
 * and a v1-shaped index.json. Returns the exchange directory path.
 * O3a: every response — final and rejected — is written to disk and listed in index.json.
 */
export function writeExchange(record: ExchangeRecord, spec: ConsultationSpec, dir: string): string {
  const exchangeDir = join(dir, record.slug);
  mkdirSync(exchangeDir, { recursive: true });

  const promptMd =
    buildSystem(spec) +
    "\n\n---\n\n" +
    buildPrompt(spec, spec.options ?? null) +
    "\n\nOptions above are rendered in canonical order; each judge's actually-served order is recorded as `optionOrder` in that judge's response file.";
  writeFileSync(join(exchangeDir, "prompt.md"), promptMd);

  const indexResponses: IndexResponse[] = [];

  for (const r of record.responses) {
    // Rejected attempts first, verbatim.
    r.rejectedAttempts.forEach((rej, i) => {
      const file = `response-${r.judgeId}-attempt${i + 1}-rejected.json`;
      writeFileSync(join(exchangeDir, file), JSON.stringify({ modelVersion: rej.modelVersion, json: rej.json }, null, 2));
      const reasons = [
        !rej.attributionOk ? "attribution mismatch" : null,
        !rej.objectionOk ? "missing/short objection" : null,
      ]
        .filter(Boolean)
        .join(", ");
      indexResponses.push({
        model: r.judgeId,
        version: rej.modelVersion,
        file,
        caveat: `rejected attempt ${i + 1}: ${reasons}`,
      });
    });

    // Accepted / final attempt (or the failed record for a judge whose call threw).
    const file = `response-${r.judgeId}.json`;
    writeFileSync(
      join(exchangeDir, file),
      JSON.stringify(
        {
          modelVersion: r.modelVersion,
          json: r.json,
          status: r.status,
          objectionOk: r.objectionOk,
          optionOrder: r.optionOrder,
          attempts: r.attempts,
          attributionOk: r.attributionOk,
          accepted: r.accepted,
          ...(r.error !== undefined ? { error: r.error } : {}),
        },
        null,
        2,
      ),
    );
    let caveat: string | null;
    if (r.status === "failed") {
      caveat = `judge failed (status=failed)${r.error ? `: ${r.error}` : ""}`;
    } else if (r.attempts > 1) {
      caveat = `re-asked ${r.attempts - 1}x; final attributionOk=${r.attributionOk}, objectionOk=${r.objectionOk}`;
    } else if (!r.attributionOk) {
      caveat = "attribution mismatch (not re-asked)";
    } else if (!r.objectionOk) {
      caveat = "objection insufficient (not re-asked)";
    } else {
      caveat = null;
    }
    indexResponses.push({ model: r.judgeId, version: r.modelVersion, file, caveat });
  }

  const index = {
    date: record.date,
    slug: record.slug,
    seed: spec.seed,
    purpose: record.purpose,
    models: [...new Set(record.responses.map((r) => r.judgeId))],
    prompt: "prompt.md",
    responses: indexResponses,
    "context-note": `${record.responses.length} judges consulted under the v2 panel protocol; rejected attempts are archived verbatim per the honesty rules — no judge response is ever hand-edited.`,
  };
  writeFileSync(join(exchangeDir, "index.json"), JSON.stringify(index, null, 2));

  return exchangeDir;
}

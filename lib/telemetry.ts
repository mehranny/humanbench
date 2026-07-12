export type ChannelKey = "code" | "papers" | "blog" | "talks" | "packages" | "x";

/** Median of the three judges' independent proposals, renormalized (see rubric.md). */
export const WEIGHTS: Record<ChannelKey, number> = {
  code: 0.263, papers: 0.211, blog: 0.158, talks: 0.158, packages: 0.105, x: 0.105,
};

export const CHANNELS = Object.keys(WEIGHTS) as ChannelKey[];

/** Log-scale raw magnitudes per channel, normalize 0–100 vs the channel max. null = no signal. */
export function channelScores(
  raw: Record<string, Partial<Record<ChannelKey, number | null>>>,
): Record<string, Record<ChannelKey, number | null>> {
  const out: Record<string, Record<ChannelKey, number | null>> = {};
  for (const ch of CHANNELS) {
    const logs = Object.fromEntries(
      Object.entries(raw).map(([p, v]) => {
        const x = v[ch];
        return [p, x == null ? null : Math.log10(1 + x)];
      }),
    ) as Record<string, number | null>;
    const max = Math.max(0, ...Object.values(logs).filter((v): v is number => v != null));
    for (const p of Object.keys(raw)) {
      const l = logs[p];
      (out[p] ??= {} as Record<ChannelKey, number | null>)[ch] =
        l == null ? null : max === 0 ? 0 : Math.round((l / max) * 1000) / 10;
    }
  }
  return out;
}

/** Weighted mean over active channels; null composite below minChannels. */
export function composite(
  chScores: Record<string, Record<ChannelKey, number | null>>,
  minChannels = 3,
): Record<string, { score: number | null; coverage: number }> {
  const out: Record<string, { score: number | null; coverage: number }> = {};
  for (const [p, chs] of Object.entries(chScores)) {
    const active = CHANNELS.filter((c) => chs[c] != null);
    if (active.length < minChannels) {
      out[p] = { score: null, coverage: active.length };
      continue;
    }
    const wSum = active.reduce((a, c) => a + WEIGHTS[c], 0);
    const score = active.reduce((a, c) => a + (chs[c]! * WEIGHTS[c]) / wSum, 0);
    out[p] = { score: Math.round(score * 10) / 10, coverage: active.length };
  }
  return out;
}

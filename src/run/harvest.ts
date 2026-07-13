import type { ChannelSummary } from "./dossier";

/** Thrown by the deferred-channel stubs (x / openalex / blog), scheduled for v2.1. */
export class NotImplementedError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "NotImplementedError";
  }
}

export interface GithubHarvest {
  login: string;
  publicRepos: number;
  totalStars: number;
  firstYear: number;
  spanYears: number;
  raw: number;
  provenance: string;
  capturedAt: string; // ISO date (YYYY-MM-DD) from the injected `now`
}

interface GithubUser {
  public_repos?: number;
  created_at: string;
}
interface GithubRepo {
  stargazers_count?: number;
}

/**
 * Public GitHub code signal, mirroring v1 scripts/harvest-github.mjs: public repos + summed stars
 * (top 100 by push) + activity span. Unauthenticated works (60 req/h); a token raises the limit.
 * `now` is injected — library code never calls Date.now(); the caller supplies the clock.
 */
export async function harvestGithub(opts: {
  login: string;
  token?: string;
  fetchImpl?: typeof fetch;
  now: Date;
}): Promise<GithubHarvest> {
  const doFetch = opts.fetchImpl ?? fetch;
  const headers: Record<string, string> = opts.token ? { authorization: `Bearer ${opts.token}` } : {};

  const getJson = async (url: string): Promise<unknown> => {
    const res = await doFetch(url, { headers });
    if (!res.ok) {
      let message = "unknown error";
      try {
        const body = await res.json();
        message = (body as { message?: string } | null)?.message ?? message;
      } catch {
        // non-JSON (or unparseable) error body — keep the clean status-bearing fallback message
      }
      throw new Error(`GET ${url} -> HTTP ${res.status}: ${message}`);
    }
    return res.json();
  };

  const user = (await getJson(`https://api.github.com/users/${opts.login}`)) as GithubUser;
  const repos = await getJson(`https://api.github.com/users/${opts.login}/repos?per_page=100&sort=pushed`);
  if (!Array.isArray(repos)) {
    throw new Error(`${opts.login}: repos response is not an array`);
  }
  const totalStars = (repos as GithubRepo[]).reduce((a, r) => a + (r.stargazers_count ?? 0), 0);
  const publicRepos = user.public_repos ?? 0;
  const firstYear = new Date(user.created_at).getFullYear();
  const spanYears = opts.now.getFullYear() - firstYear;
  const raw = totalStars + publicRepos * Math.max(1, spanYears);

  return {
    login: opts.login,
    publicRepos,
    totalStars,
    firstYear,
    spanYears,
    raw,
    provenance: `api.github.com/users/${opts.login}: ${publicRepos} repos, ${totalStars} stars (top 100 by push), since ${firstYear}`,
    capturedAt: opts.now.toISOString().slice(0, 10),
  };
}

/**
 * One OBSERVED [E4] telemetry-proxy line for the dossier builder. Deadpan: proxy, not substance.
 * Aggregate phrasing only — never interpolates the subject's login, display name, or repo names,
 * since dossier blinding depends on the emitted text carrying no re-identifying strings.
 */
export function githubChannelSummary(harvest: GithubHarvest): ChannelSummary {
  const years = Math.max(1, harvest.spanYears);
  return {
    channel: "github",
    observed: true,
    element: "E4",
    confidence: "M",
    date: harvest.capturedAt,
    text: `Public GitHub: ${harvest.publicRepos} repositories, ${harvest.totalStars} total stars, active ~${years} years (telemetry proxy for observable code output).`,
  };
}

/** Deferred to v2.1 — see README "Deferred channels". Declared so the interface is honest. */
export function harvestX(_opts: { handle: string }): never {
  throw new NotImplementedError("X (Twitter) harvest is deferred to v2.1; see README 'Deferred channels'.");
}
export function harvestOpenAlex(_opts: { authorId: string }): never {
  throw new NotImplementedError("OpenAlex harvest is deferred to v2.1; see README 'Deferred channels'.");
}
export function harvestBlog(_opts: { url: string }): never {
  throw new NotImplementedError("Blog harvest is deferred to v2.1; see README 'Deferred channels'.");
}

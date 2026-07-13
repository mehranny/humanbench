import { describe, it, expect, vi } from "vitest";
import {
  harvestGithub,
  githubChannelSummary,
  harvestX,
  harvestOpenAlex,
  harvestBlog,
  NotImplementedError,
} from "./harvest";

function fakeFetch(byUrl: Record<string, unknown>): typeof fetch {
  return vi.fn(async (url: string | URL | Request) => {
    const key = String(url);
    if (!(key in byUrl)) throw new Error(`unexpected fetch ${key}`);
    return { ok: true, status: 200, json: async () => byUrl[key] } as unknown as Response;
  }) as unknown as typeof fetch;
}

describe("harvestGithub", () => {
  const byUrl = {
    "https://api.github.com/users/someone": { public_repos: 4, created_at: "2019-05-01T00:00:00Z" },
    "https://api.github.com/users/someone/repos?per_page=100&sort=pushed": [
      { stargazers_count: 100 },
      { stargazers_count: 25 },
      { stargazers_count: 0 },
    ],
  };

  it("mirrors the v1 github fields with an injected now", async () => {
    const harvest = await harvestGithub({
      login: "someone",
      fetchImpl: fakeFetch(byUrl),
      now: new Date("2026-01-15T00:00:00Z"),
    });
    expect(harvest.login).toBe("someone");
    expect(harvest.publicRepos).toBe(4);
    expect(harvest.totalStars).toBe(125);
    expect(harvest.firstYear).toBe(2019);
    expect(harvest.spanYears).toBe(7); // 2026 - 2019
    expect(harvest.raw).toBe(125 + 4 * 7); // stars + repos * max(1, span)
    expect(harvest.capturedAt).toBe("2026-01-15");
    expect(harvest.provenance).toContain("4 repos");
    expect(harvest.provenance).toContain("125 stars");
  });

  it("sends the auth header only when a token is given", async () => {
    const f = fakeFetch(byUrl);
    await harvestGithub({ login: "someone", token: "gh-tok", fetchImpl: f, now: new Date("2026-01-15") });
    const firstCall = (f as unknown as { mock: { calls: unknown[][] } }).mock.calls[0];
    expect((firstCall[1] as { headers: Record<string, string> }).headers.authorization).toBe("Bearer gh-tok");
  });

  it("does not send an authorization header when no token is given", async () => {
    const f = fakeFetch(byUrl);
    await harvestGithub({ login: "someone", fetchImpl: f, now: new Date("2026-01-15") });
    const firstCall = (f as unknown as { mock: { calls: unknown[][] } }).mock.calls[0];
    expect((firstCall[1] as { headers: Record<string, string> }).headers.authorization).toBeUndefined();
  });

  it("throws on a non-array repos response", async () => {
    const bad = {
      "https://api.github.com/users/x": { public_repos: 1, created_at: "2020-01-01T00:00:00Z" },
      "https://api.github.com/users/x/repos?per_page=100&sort=pushed": { message: "Not Found" },
    };
    await expect(
      harvestGithub({ login: "x", fetchImpl: fakeFetch(bad), now: new Date("2026-01-01") }),
    ).rejects.toThrow(/not an array/);
  });

  it("rejects with a clean 404 message that does not leak the token", async () => {
    const notFoundFetch = vi.fn(
      async () =>
        ({ ok: false, status: 404, json: async () => ({ message: "Not Found" }) }) as unknown as Response,
    ) as unknown as typeof fetch;
    const secretToken = "gh-super-secret-token-xyz";
    await expect(
      harvestGithub({ login: "ghost", token: secretToken, fetchImpl: notFoundFetch, now: new Date("2026-01-01") }),
    ).rejects.toThrow(/404/);
    try {
      await harvestGithub({
        login: "ghost",
        token: secretToken,
        fetchImpl: notFoundFetch,
        now: new Date("2026-01-01"),
      });
      throw new Error("expected rejection");
    } catch (err) {
      const message = (err as Error).message;
      expect(message).toContain("404");
      expect(message).toContain("Not Found");
      expect(message).not.toContain(secretToken);
    }
  });

  it("rejects with a clean 403 rate-limit message that does not leak the token", async () => {
    const rateLimitFetch = vi.fn(
      async () =>
        ({
          ok: false,
          status: 403,
          json: async () => ({ message: "API rate limit exceeded" }),
        }) as unknown as Response,
    ) as unknown as typeof fetch;
    const secretToken = "gh-super-secret-token-xyz";
    try {
      await harvestGithub({
        login: "ghost",
        token: secretToken,
        fetchImpl: rateLimitFetch,
        now: new Date("2026-01-01"),
      });
      throw new Error("expected rejection");
    } catch (err) {
      const message = (err as Error).message;
      expect(message).toContain("403");
      expect(message).toContain("API rate limit exceeded");
      expect(message).not.toContain(secretToken);
    }
  });

  it("falls back to a clean status-bearing message when the error body is not JSON", async () => {
    const nonJsonFetch = vi.fn(
      async () =>
        ({
          ok: false,
          status: 500,
          json: async () => {
            throw new SyntaxError("Unexpected token in JSON");
          },
        }) as unknown as Response,
    ) as unknown as typeof fetch;
    const secretToken = "gh-super-secret-token-xyz";
    try {
      await harvestGithub({
        login: "ghost",
        token: secretToken,
        fetchImpl: nonJsonFetch,
        now: new Date("2026-01-01"),
      });
      throw new Error("expected rejection");
    } catch (err) {
      const message = (err as Error).message;
      expect(message).toContain("500");
      expect(message).not.toContain(secretToken);
    }
  });
});

describe("githubChannelSummary", () => {
  it("renders one OBSERVED E4 telemetry line", () => {
    const summary = githubChannelSummary({
      login: "someone",
      publicRepos: 4,
      totalStars: 125,
      firstYear: 2019,
      spanYears: 7,
      raw: 153,
      provenance: "p",
      capturedAt: "2026-01-15",
    });
    expect(summary.channel).toBe("github");
    expect(summary.observed).toBe(true);
    expect(summary.element).toBe("E4");
    expect(summary.date).toBe("2026-01-15");
    expect(summary.text).toContain("4 repositories");
    expect(summary.text).toContain("125 total stars");
  });

  it("never leaks the subject's login/handle into the emitted text (dossier blinding)", () => {
    const summary = githubChannelSummary({
      login: "someone-very-distinctive-handle",
      publicRepos: 4,
      totalStars: 125,
      firstYear: 2019,
      spanYears: 7,
      raw: 153,
      provenance: "p",
      capturedAt: "2026-01-15",
    });
    expect(summary.text).not.toContain("someone-very-distinctive-handle");
  });
});

describe("deferred channels (v2.1)", () => {
  it("harvestX throws NotImplementedError", () => {
    expect(() => harvestX({ handle: "x" })).toThrow(NotImplementedError);
  });
  it("harvestOpenAlex throws NotImplementedError", () => {
    expect(() => harvestOpenAlex({ authorId: "A1" })).toThrow(NotImplementedError);
  });
  it("harvestBlog throws NotImplementedError", () => {
    expect(() => harvestBlog({ url: "https://x" })).toThrow(/v2.1/);
  });
});

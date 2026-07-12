import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";

const refs = JSON.parse(readFileSync(new URL("../data/references.json", import.meta.url), "utf8"));
const claims = JSON.parse(readFileSync(new URL("../data/claims.json", import.meta.url), "utf8")) as {
  id: string;
  sourceUrl: string;
}[];
const ids = JSON.parse(readFileSync(new URL("../data/ids.json", import.meta.url), "utf8")) as Record<
  string,
  {
    github?: string | null;
    s2?: string | null;
    blog?: string | null;
    x?: string | null;
    openalex?: string | null;
    pypi?: string[] | null;
    npm?: string | null;
  }
>;

const byType = (t: string) => refs.references.filter((r: any) => r.type === t);
const claimIds = new Set(claims.map((c) => c.id));
const httpUrls = [...new Set(claims.filter((c) => c.sourceUrl.startsWith("http")).map((c) => c.sourceUrl))];

describe("references.json contract", () => {
  it("has stable meta and counts that sum to total", () => {
    const c = refs.counts;
    expect(c.primary + c.api + c.corpus + c.literature).toBe(c.total);
    expect(refs.references).toHaveLength(c.total);
  });

  it("every entry has a unique R-id and a citedBy array", () => {
    const ids = refs.references.map((r: any) => r.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const r of refs.references) {
      expect(r.id).toMatch(/^R\d+$/);
      expect(Array.isArray(r.citedBy)).toBe(true);
    }
  });

  it("every http sourceUrl in claims.json appears exactly once as a primary entry", () => {
    const primary = byType("primary");
    expect(primary).toHaveLength(httpUrls.length);
    const primaryUrls = primary.map((r: any) => r.url);
    expect(new Set(primaryUrls).size).toBe(primaryUrls.length); // no dupes
    for (const url of httpUrls) {
      const matches = primary.filter((r: any) => r.url === url);
      expect(matches).toHaveLength(1);
    }
  });

  it("every primary entry is a real http(s) URL cited by at least one claim", () => {
    for (const r of byType("primary")) {
      expect(r.url).toMatch(/^https?:\/\//);
      expect(r.citedBy.length).toBeGreaterThan(0);
    }
  });

  it("the primary cited-by map covers exactly the claims' http citations", () => {
    // union of all primary citedBy == set of claim ids whose sourceUrl is http
    const covered = new Set(byType("primary").flatMap((r: any) => r.citedBy));
    const expected = new Set(claims.filter((c) => c.sourceUrl.startsWith("http")).map((c) => c.id));
    expect(covered).toEqual(expected);
  });

  it("every citedBy id (any type) exists in claims.json", () => {
    for (const r of refs.references) {
      for (const id of r.citedBy) expect(claimIds.has(id)).toBe(true);
    }
  });

  it("corpus repo: refs cover exactly the claims whose sourceUrl is repo:", () => {
    const repoClaimIds = new Set(
      claims.filter((c) => c.sourceUrl.startsWith("repo:")).map((c) => c.id),
    );
    const corpusCited = new Set(byType("corpus").flatMap((r: any) => r.citedBy));
    expect(corpusCited).toEqual(repoClaimIds);
    for (const r of byType("corpus")) expect(r.ref).toMatch(/^repo:/);
  });

  it("has the five telemetry data APIs, each with a real URL and capture date", () => {
    const api = byType("api");
    expect(api).toHaveLength(5);
    const hosts = api.map((r: any) => new URL(r.url).host);
    for (const h of [
      "api.github.com",
      "api.openalex.org",
      "pypistats.org",
      "api.npmjs.org",
      "returnyoutubedislikeapi.com",
    ]) {
      expect(hosts).toContain(h);
    }
    for (const r of api) {
      expect(r.captured).toBeTruthy();
      expect(r.accessed).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    }
  });

  it("no literature entry lacks a citing surface in published content (ELEMENTS science strings)", () => {
    const dataTs = readFileSync(new URL("../../lib/rockstars/data.ts", import.meta.url), "utf8");
    const pageTsx = readFileSync(new URL("../../app/rockstars/page.tsx", import.meta.url), "utf8");
    const published = dataTs + "\n" + pageTsx;

    const lit = byType("literature");
    expect(lit.length).toBeGreaterThan(0);

    // Each literature entry's lead author must appear in published content (its
    // citing surface), and the element it grounds must exist in data.ts.
    const leadAuthor = (citation: string): string => {
      if (citation.startsWith("National Research Council")) return "NRC";
      const m = citation.match(/^([A-Za-zÀ-ÿ'-]+)/);
      if (!m) throw new Error(`cannot derive author from: ${citation}`);
      return m[1];
    };

    for (const r of lit) {
      expect(published).toContain(leadAuthor(r.citation));
      const elId = r.element.split(/[\/ ]/)[0];
      if (/^E\d$/.test(elId)) expect(dataTs).toContain(elId);
    }

    // Spot-check: the specific ELEMENTS science citations are all present.
    for (const token of [
      "Chi 1982",
      "NRC 2000",
      "Fiorella & Mayer 2013",
      "Roediger & Karpicke 2006",
      "Ericsson 1993",
      "Simonton 1997",
      "Simonton 1996",
      "Jung 2015",
      "Nichols 2019",
    ]) {
      expect(published).toContain(token);
    }
  });

  it("does not include unreferenced literature (no Gobet / Hambrick as standalone authors)", () => {
    // Hambrick appears only as a co-author on Macnamara; Gobet is not referenced at all.
    const lit = byType("literature");
    expect(lit.some((r: any) => /^Gobet/.test(r.citation))).toBe(false);
    expect(lit.some((r: any) => /^Hambrick/.test(r.citation))).toBe(false);
  });
});

describe("per-subject source inventory contract", () => {
  const inventory = refs.inventory as {
    subject: string;
    channels: { channel: string; url: string | null; captured: string | null; tier: string | null; note: string }[];
  }[];
  const bySubject = (s: string) => inventory.find((x) => x.subject === s);
  const urlsOf = (s: string) => new Set(bySubject(s)!.channels.map((c) => c.url).filter(Boolean));

  it("has one inventory block per subject and every ids.json subject is present", () => {
    expect(Array.isArray(inventory)).toBe(true);
    expect(inventory).toHaveLength(Object.keys(ids).length);
    expect(inventory).toHaveLength(refs.counts.inventorySubjects);
    for (const subject of Object.keys(ids)) expect(bySubject(subject)).toBeTruthy();
    // subjects are unique
    const names = inventory.map((s) => s.subject);
    expect(new Set(names).size).toBe(names.length);
  });

  it("every non-null ids.json channel appears as a real measured URL", () => {
    for (const [subject, id] of Object.entries(ids)) {
      const urls = urlsOf(subject);
      if (id.github) expect(urls).toContain(`https://github.com/${id.github}`);
      if (id.openalex) expect(urls).toContain(`https://openalex.org/${id.openalex}`);
      if (id.s2) expect(urls).toContain(`https://www.semanticscholar.org/author/${id.s2}`);
      if (id.blog) expect(urls).toContain(id.blog);
      if (id.x) expect(urls).toContain(`https://x.com/${id.x}`);
      if (Array.isArray(id.pypi))
        for (const p of id.pypi) expect(urls).toContain(`https://pypi.org/project/${p}/`);
      if (id.npm) expect(urls).toContain(`https://www.npmjs.com/package/${id.npm}`);
    }
  });

  it("every channel has a note; every non-null url is well-formed http(s)", () => {
    const total = inventory.reduce((n, s) => n + s.channels.length, 0);
    expect(total).toBe(refs.counts.inventoryChannels);
    for (const s of inventory) {
      expect(s.channels.length).toBeGreaterThan(0);
      for (const c of s.channels) {
        expect(typeof c.channel).toBe("string");
        expect(c.note).toBeTruthy();
        if (c.url) {
          expect(c.url).toMatch(/^https?:\/\//);
          expect(() => new URL(c.url as string)).not.toThrow();
        }
        // An empty cell is shown explicitly, not hidden: no url, no capture date, no tier.
        // (A URL-less channel that still carries a measurement — e.g. Talks — is allowed.)
        if (c.note === "no public signal identified") {
          expect(c.url).toBeNull();
          expect(c.captured).toBeNull();
          expect(c.tier).toBeNull();
        }
      }
    }
  });

  it("shows every one of the six core telemetry channels for every subject", () => {
    for (const s of inventory) {
      const labels = s.channels.map((c) => c.channel).join(" ");
      expect(labels).toMatch(/code/);
      expect(labels).toMatch(/papers/);
      expect(labels).toMatch(/Blog/);
      expect(labels).toMatch(/Talks/);
      expect(labels).toMatch(/packages|Packages/);
      expect(labels).toMatch(/(^|\s)X(\s|$)/);
    }
  });
});

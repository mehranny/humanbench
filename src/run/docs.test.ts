import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

function read(rel: string): string {
  return readFileSync(fileURLToPath(new URL(`../../${rel}`, import.meta.url)), "utf8");
}

describe("README contract", () => {
  const readme = read("README.md");

  it("contains the required sections", () => {
    expect(readme).toContain("## What this measures");
    expect(readme).toContain("## What this does not measure");
    expect(readme).toContain("## Quickstart");
    expect(readme).toContain("## Deferred channels");
  });

  it("puts the epistemics block BEFORE the quickstart", () => {
    const epistemics = readme.indexOf("## What this measures");
    const quickstart = readme.indexOf("## Quickstart");
    expect(epistemics).toBeGreaterThanOrEqual(0);
    expect(quickstart).toBeGreaterThan(epistemics);
  });

  it("documents the dry-run-first quickstart and the seed flag", () => {
    expect(readme).toContain("--dry-run");
    expect(readme).toContain("--seed 42");
    expect(readme).toContain("cp .env.example .env");
  });

  it("states track separation and links the pre-registration and panel logs", () => {
    expect(readme.toLowerCase()).toContain("no pooled composite");
    expect(readme).toContain("docs/pre-registration.md");
    expect(readme).toContain("npm run logs");
  });
});

describe("reproduction guide contract", () => {
  const repro = read("docs/reproduction.md");

  it("includes the dry-run verification step", () => {
    expect(repro).toContain("--dry-run");
    expect(repro).toContain("npm test");
  });
});

describe("package.json scripts", () => {
  const pkg = JSON.parse(read("package.json"));

  it("exposes bench, logs, test, and typecheck", () => {
    expect(pkg.scripts.bench).toContain("run-bench.mjs");
    expect(pkg.scripts.logs).toContain("render-logs.mjs");
    expect(pkg.scripts.test).toBe("vitest run");
    expect(pkg.scripts.typecheck).toBe("tsc --noEmit");
  });
});

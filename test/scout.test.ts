import fs from "node:fs";
import path from "node:path";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { parsePackageLock } from "../src/scout/lockfile.ts";
import { checkImports } from "../src/scout/imports.ts";
import { rankFindings } from "../src/scout/rank.ts";
import { loadConfig, validateRepoOwner } from "../src/config.ts";
import { redactSecrets } from "../src/log.ts";
import { queryOSV, compareSemver, findFixedVersion } from "../src/scout/osv.ts";

describe("DepWatch Phase 1 Tests", () => {
  const fixtureDir = path.resolve(process.cwd(), "test/fixtures");

  it("redacts secrets properly", () => {
    const raw = "My token is gsk_1234567890abcdef1234567890abcdef and ghp_abcdef1234567890abcdef1234567890abcdef";
    const cleaned = redactSecrets(raw);
    expect(cleaned).not.toContain("gsk_1234567890abcdef1234567890abcdef");
    expect(cleaned).toContain("[REDACTED]");
  });

  it("loads config and validates owner", () => {
    const config = loadConfig(path.resolve(process.cwd(), "depwatch.config.json"));
    expect(config.owner).toBe("theguynextd0r");
    expect(() => validateRepoOwner("other-owner", config)).toThrow();
    expect(() => validateRepoOwner("theguynextd0r", config)).not.toThrow();
  });

  it("parses package-lock.json v3 correctly", () => {
    const packages = parsePackageLock(fixtureDir);
    expect(packages.length).toBe(2);
    const lodash = packages.find((p) => p.name === "lodash");
    expect(lodash).toBeDefined();
    expect(lodash?.version).toBe("4.17.15");
    expect(lodash?.direct).toBe(true);
  });

  it("checks imports in source files", () => {
    // create a temp src file importing lodash
    const srcDir = path.join(fixtureDir, "src");
    fs.mkdirSync(srcDir, { recursive: true });
    fs.writeFileSync(path.join(srcDir, "index.ts"), "import _ from 'lodash';\nconsole.log(_.VERSION);");

    const imported = checkImports(fixtureDir, "lodash");
    expect(imported).toBe(true);

    const notImported = checkImports(fixtureDir, "some-other-pkg");
    expect(notImported).toBe(false);

    // cleanup
    fs.rmSync(srcDir, { recursive: true, force: true });
  });

  it("ranks findings correctly", () => {
    const mockFindings = [
      {
        id: "CVE-2021-1234",
        aliases: ["GHSA-xxxx-yyyy"],
        summary: "Prototype pollution in lodash",
        severity: "HIGH",
        cvssScore: 7.5,
        fixedVersion: "4.17.21",
        packageName: "lodash",
        packageVersion: "4.17.15",
        direct: true
      }
    ];

    const ranked = rankFindings(mockFindings, fixtureDir);
    expect(ranked.length).toBe(1);
    expect(ranked[0].score).toBeGreaterThan(0);
    expect(ranked[0].reason).toContain("High severity");
    expect(ranked[0].reason).toContain("direct dependency");
  });

  it("correctly determines fixed versions with semver ranges", () => {
    // minimist 1.2.5 example: ranges with 0.x line vs 1.x line
    const ranges = [
      {
        type: "SEMVER",
        events: [
          { introduced: "0" },
          { fixed: "0.2.4" }
        ]
      },
      {
        type: "SEMVER",
        events: [
          { introduced: "1.0.0" },
          { fixed: "1.2.6" }
        ]
      }
    ];

    expect(findFixedVersion(ranges, "1.2.5")).toBe("1.2.6");
    expect(findFixedVersion(ranges, "4.17.15")).toBeUndefined();

    const lodashRanges = [
      {
        type: "SEMVER",
        events: [
          { introduced: "0" },
          { fixed: "4.17.21" }
        ]
      }
    ];
    expect(findFixedVersion(lodashRanges, "4.17.15")).toBe("4.17.21");

    // No fix case
    const noFixRanges = [
      {
        type: "SEMVER",
        events: [
          { introduced: "0" }
        ]
      }
    ];
    expect(findFixedVersion(noFixRanges, "1.0.0")).toBeUndefined();
  });
  it("queries OSV with mocked fetch", async () => {
    const mockFetch = vi.fn().mockImplementation(async (url: string, init?: RequestInit) => {
      if (url.includes("querybatch")) {
        return {
          ok: true,
          json: async () => ({
            results: [
              { vulns: [{ id: "GHSA-jf85-cpcp-cn69" }] }
            ]
          })
        };
      } else if (url.includes("vulns/GHSA-jf85-cpcp-cn69")) {
        return {
          ok: true,
          json: async () => ({
            id: "GHSA-jf85-cpcp-cn69",
            summary: "Prototype pollution",
            severity: [{ type: "CVSS_V3", score: "7.3" }],
            affected: [{ package: { name: "lodash", ecosystem: "npm" }, ranges: [{ type: "SEMVER", events: [{ fixed: "4.17.21" }] }] }]
          })
        };
      }
      return { ok: false, status: 404 };
    });

    vi.stubGlobal("fetch", mockFetch);

    const findings = await queryOSV([{ name: "lodash", version: "4.17.15", direct: true }]);
    expect(findings.length).toBe(1);
    expect(findings[0].id).toBe("GHSA-jf85-cpcp-cn69");
    expect(findings[0].fixedVersion).toBe("4.17.21");

    vi.unstubAllGlobals();
  });
});

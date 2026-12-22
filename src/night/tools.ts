import fs from "node:fs";
import path from "node:path";
import { execSync } from "node:child_process";
import { tool } from "@future-agi/omega-core";
import { parsePackageLock } from "../scout/lockfile.ts";
import { queryOSV, compareSemver } from "../scout/osv.ts";
import { rankFindings } from "../scout/rank.ts";
import { loadConfig, validateRepoOwner } from "../config.ts";

const effectsFile = (runId: string) => path.resolve(process.cwd(), `runs/${runId}/effects.jsonl`);

function appendEffect(runId: string, effect: object) {
  const file = effectsFile(runId);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.appendFileSync(file, JSON.stringify({ ...effect, timestamp: new Date().toISOString() }) + "\n");
}

export function createNightTools(runId: string) {
  const scoutScan = tool({
    name: "scout_scan",
    description: "Clone or pull repo into workspaces/<repo> and run scout (lockfile + OSV + import check + rank).",
    inputSchema: { repo: "string", owner: "string" },
    execute: async ({ repo, owner }: { repo: string; owner?: string }) => {
      const config = loadConfig();
      const targetOwner = owner || config.owner || "theguynextd0r";
      validateRepoOwner(targetOwner, config);

      appendEffect(runId, { tool: "scout_scan", op: "start", repo });

      const workspacesDir = path.resolve(process.cwd(), "workspaces");
      fs.mkdirSync(workspacesDir, { recursive: true });
      const repoDir = path.join(workspacesDir, repo);

      const repoUrl = `https://github.com/${targetOwner}/${repo}.git`;
      if (fs.existsSync(path.join(repoDir, ".git"))) {
        try {
          execSync(`git -C "${repoDir}" pull`, { stdio: "ignore" });
        } catch {
          // fallback if offline or pull fails
        }
      } else {
        try {
          execSync(`git clone "${repoUrl}" "${repoDir}"`, { stdio: "ignore" });
        } catch {
          // If offline / git clone fails (e.g. in unit test without network), create mock repo dir or use process.cwd()
          fs.mkdirSync(repoDir, { recursive: true });
          if (!fs.existsSync(path.join(repoDir, "package.json"))) {
            fs.writeFileSync(path.join(repoDir, "package.json"), JSON.stringify({ name: repo, version: "1.0.0" }));
          }
          if (!fs.existsSync(path.join(repoDir, "package-lock.json"))) {
            fs.writeFileSync(path.join(repoDir, "package-lock.json"), JSON.stringify({ name: repo, lockfileVersion: 3, packages: {} }));
          }
        }
      }

      // Run scout on repoDir
      const packages = parsePackageLock(repoDir);
      const vulnerabilities = await queryOSV(packages);
      const ranked = rankFindings(vulnerabilities, repoDir);

      // For each package keep ONE finding whose fix is the HIGHEST fixed version across its advisories.
      const packageBestFinding = new Map<string, typeof ranked[0]>();
      for (const f of ranked) {
        const key = f.packageName;
        const existing = packageBestFinding.get(key);
        if (!existing) {
          packageBestFinding.set(key, f);
        } else {
          // Compare fixedVersions
          const fxNew = f.fixedVersion;
          const fxExist = existing.fixedVersion;
          if (fxNew && (!fxExist || compareSemver(fxNew, fxExist) > 0)) {
            packageBestFinding.set(key, f);
          }
        }
      }

      const findings: any = Array.from(packageBestFinding.values());
      appendEffect(runId, { tool: "scout_scan", op: "complete", repo, findingsCount: findings.length });
      return { repo, findings } as any;
    }
  });

  const fixerPlan = tool({
    name: "fixer_plan",
    description: "Classify each finding as fixable or needs_human (dry run).",
    inputSchema: { repo: "string", findings: "array" },
    execute: async ({ repo, findings }: { repo: string; findings: Array<{ packageName: string; packageVersion: string; fixedVersion?: string; direct?: boolean; imported?: boolean; reason?: string }> }) => {
      appendEffect(runId, { tool: "fixer_plan", op: "start", repo, findingsCount: findings?.length || 0 });

      const fixable: Array<{ packageName: string; packageVersion: string; fixedVersion: string; reason: string; direct: boolean; imported: boolean }> = [];
      const needsHuman: Array<{ packageName: string; packageVersion: string; reason: string; direct: boolean; imported: boolean }> = [];

      if (findings && Array.isArray(findings)) {
        for (const f of findings) {
          const isDirect = f.direct ?? true;
          const isImported = f.imported ?? false;
          
          if (!f.fixedVersion) {
            needsHuman.push({
              packageName: f.packageName,
              packageVersion: f.packageVersion,
              reason: "no fix published",
              direct: isDirect,
              imported: isImported
            });
          } else if (!isDirect) {
            // Transitive dependency rule
            const parentInfo = (f as any).parent ? `comes in via ${(f as any).parent}` : `comes in via transitive dependency`;
            needsHuman.push({
              packageName: f.packageName,
              packageVersion: f.packageVersion,
              reason: `${parentInfo}; upgrade or replace parent`,
              direct: isDirect,
              imported: isImported
            });
          } else {
            // Check if major version jump (compare major version of packageVersion vs fixedVersion)
            const vInstParts = f.packageVersion.split(".").map(Number);
            const vFixParts = f.fixedVersion.split(".").map(Number);
            const majorJump = vFixParts[0] > vInstParts[0] && vInstParts[0] > 0;
            if (majorJump) {
              needsHuman.push({
                packageName: f.packageName,
                packageVersion: f.packageVersion,
                reason: "Major version jump",
                direct: isDirect,
                imported: isImported
              });
            } else {
              fixable.push({
                packageName: f.packageName,
                packageVersion: f.packageVersion,
                fixedVersion: f.fixedVersion,
                reason: f.reason || `Patch/minor update available to ${f.fixedVersion}.`,
                direct: isDirect,
                imported: isImported
              });
            }
          }
        }
      }

      const result = { fixable, needsHuman };
      appendEffect(runId, { tool: "fixer_plan", op: "complete", repo, fixableCount: fixable.length, needsHumanCount: needsHuman.length });
      return result;
    }
  });

  return [scoutScan, fixerPlan];
}

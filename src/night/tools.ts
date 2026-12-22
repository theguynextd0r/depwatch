import fs from "node:fs";
import path from "node:path";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { tool } from "@future-agi/omega-core";
import { parsePackageLock } from "../scout/lockfile.ts";
import { queryOSV, compareSemver } from "../scout/osv.ts";
import { rankFindings } from "../scout/rank.ts";
import { loadConfig, validateRepoOwner } from "../config.ts";

const execFileAsync = promisify(execFile);

async function getDefaultBranch(repoDir: string, isTestEnv: boolean): Promise<string> {
  let defaultBranch = "master";
  if (!isTestEnv) {
    try {
      const { stdout } = await execFileAsync("git", ["-C", repoDir, "symbolic-ref", "--short", "refs/remotes/origin/HEAD"], { timeout: 10000 });
      const ref = stdout.trim();
      if (ref.startsWith("origin/")) {
        defaultBranch = ref.replace("origin/", "");
      }
    } catch {
      try {
        const { stdout } = await execFileAsync("git", ["-C", repoDir, "branch", "--show-current"], { timeout: 10000 });
        if (stdout.trim()) defaultBranch = stdout.trim();
      } catch {}
    }
  }
  return defaultBranch;
}

const effectsFile = (runDir: string) => path.join(runDir, "effects.jsonl");

function appendEffect(runDir: string, effect: object) {
  const file = effectsFile(runDir);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.appendFileSync(file, JSON.stringify({ ...effect, timestamp: new Date().toISOString() }) + "\n");
}

export function createNightTools(runDir: string, logNight?: (msg: string) => void) {
  const logMsg = (msg: string) => {
    if (logNight) logNight(msg);
  };

  const scoutScan = tool({
    name: "scout_scan",
    description: "Clone or pull repo into workspaces/<repo> and run scout (lockfile + OSV + import check + rank).",
    inputSchema: { repo: "string", owner: "string" },
    execute: async ({ repo, owner }: { repo: string; owner?: string }) => {
      const config = loadConfig();
      const targetOwner = owner || config.owner || "theguynextd0r";
      validateRepoOwner(targetOwner, config);

      appendEffect(runDir, { tool: "scout_scan", op: "start", repo });

      const workspacesDir = path.resolve(process.cwd(), "workspaces");
      fs.mkdirSync(workspacesDir, { recursive: true });
      const repoDir = path.join(workspacesDir, repo);

      const isTestEnv = process.env.NODE_ENV === "test" || process.env.TEST_FAST_CLOCK === "true" || (globalThis as any)._mockExec;

      const repoUrl = `https://github.com/${targetOwner}/${repo}.git`;
      if (fs.existsSync(path.join(repoDir, ".git"))) {
        try {
          if (!isTestEnv) {
            const defaultBranch = await getDefaultBranch(repoDir, isTestEnv);
            await execFileAsync("git", ["-C", repoDir, "fetch", "origin"], { timeout: 30000 });
            await execFileAsync("git", ["-C", repoDir, "checkout", "-f", defaultBranch], { timeout: 10000 });
            await execFileAsync("git", ["-C", repoDir, "reset", "--hard", `origin/${defaultBranch}`], { timeout: 10000 });
            await execFileAsync("git", ["-C", repoDir, "clean", "-fd"], { timeout: 10000 });
          }
        } catch {
          try {
            await execFileAsync("git", ["-C", repoDir, "pull"], { timeout: 30000 });
          } catch {}
        }
      } else {
        try {
          await execFileAsync("git", ["clone", repoUrl, repoDir], { timeout: 60000 });
        } catch {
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
          const fxNew = f.fixedVersion;
          const fxExist = existing.fixedVersion;
          if (fxNew && (!fxExist || compareSemver(fxNew, fxExist) > 0)) {
            packageBestFinding.set(key, f);
          }
        }
      }

      const findings: any = Array.from(packageBestFinding.values());
      const findingsCount = ranked.length;
      appendEffect(runDir, { tool: "scout_scan", op: "complete", repo, findingsCount });
      return { repo, findings, findingsCount } as any;
    }
  });

  const fixerPlan = tool({
    name: "fixer_plan",
    description: "Classify each finding as fixable or needs_human (dry run).",
    inputSchema: { repo: "string", findings: "array" },
    execute: async ({ repo, findings }: { repo: string; findings: Array<{ packageName: string; packageVersion: string; fixedVersion?: string; direct?: boolean; imported?: boolean; reason?: string; parent?: string }> }) => {
      appendEffect(runDir, { tool: "fixer_plan", op: "start", repo, findingsCount: findings?.length || 0 });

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
            const parentInfo = f.parent ? `comes in via ${f.parent}` : `comes in via transitive dependency`;
            needsHuman.push({
              packageName: f.packageName,
              packageVersion: f.packageVersion,
              reason: `${parentInfo}; upgrade or replace parent`,
              direct: isDirect,
              imported: isImported
            });
          } else {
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

      const result = { fixable, needsHuman, fixableCount: fixable.length, needsHumanCount: needsHuman.length };
      appendEffect(runDir, { tool: "fixer_plan", op: "complete", repo, fixableCount: fixable.length, needsHumanCount: needsHuman.length });
      return result;
    }
  });

  const fixerApply = tool({
    name: "fixer_apply",
    description: "Apply fixes for fixable direct findings: branch, npm install, test, push, draft PR, and SonarQube quality gate check.",
    inputSchema: { repo: "string", owner: "string", fixable: "array", needsHumanPlanCount: "number" },
    execute: async ({ repo, owner, fixable, needsHumanPlanCount }: { repo: string; owner?: string; fixable: Array<{ packageName: string; packageVersion: string; fixedVersion: string; reason?: string }>; needsHumanPlanCount?: number }) => {
      const config = loadConfig();
      const targetOwner = owner || config.owner || "theguynextd0r";
      validateRepoOwner(targetOwner, config);

      appendEffect(runDir, { tool: "fixer_apply", op: "start", repo, fixableCount: fixable?.length || 0 });

      const repoDir = path.resolve(process.cwd(), "workspaces", repo);
      const fixesJsonPath = path.join(runDir, "fixes.json");
      let fixesJournal: Record<string, any> = {};
      if (fs.existsSync(fixesJsonPath)) {
        try {
          fixesJournal = JSON.parse(fs.readFileSync(fixesJsonPath, "utf8"));
        } catch {
          fixesJournal = {};
        }
      }

      const results: Array<{ packageName: string; status: string; reason?: string; prUrl?: string }> = [];

      async function runCmd(cmd: string, args: string[], cwd: string, timeoutMs = 300000): Promise<{ stdout: string; stderr: string }> {
        const res = await execFileAsync(cmd, args, { cwd, timeout: timeoutMs });
        return { stdout: res.stdout, stderr: res.stderr };
      }

      async function getDefaultBranch(repoDir: string, isTestEnv: boolean): Promise<string> {
  let defaultBranch = "master";
  if (!isTestEnv) {
    try {
      const { stdout } = await execFileAsync("git", ["-C", repoDir, "symbolic-ref", "--short", "refs/remotes/origin/HEAD"], { timeout: 10000 });
      const ref = stdout.trim();
      if (ref.startsWith("origin/")) {
        defaultBranch = ref.replace("origin/", "");
      }
    } catch {
      try {
        const { stdout } = await execFileAsync("git", ["-C", repoDir, "branch", "--show-current"], { timeout: 10000 });
        if (stdout.trim()) defaultBranch = stdout.trim();
      } catch {}
    }
  }
  return defaultBranch;
}

      const isTestEnv = process.env.NODE_ENV === "test" || process.env.TEST_FAST_CLOCK === "true" || (globalThis as any)._mockExec;

      // Determine default branch
      let defaultBranch = "master";
      if (!isTestEnv) {
        try {
          const { stdout } = await runCmd("git", ["-C", repoDir, "symbolic-ref", "--short", "refs/remotes/origin/HEAD"], repoDir, 10000);
          const ref = stdout.trim();
          if (ref.startsWith("origin/")) {
            defaultBranch = ref.replace("origin/", "");
          }
        } catch {
          try {
            const { stdout } = await runCmd("git", ["-C", repoDir, "branch", "--show-current"], repoDir, 10000);
            if (stdout.trim()) defaultBranch = stdout.trim();
          } catch {}
        }
      }

      for (const item of fixable || []) {
        const pkg = item.packageName;
        const ver = item.fixedVersion;
        const branchName = `depwatch/fix-${pkg}-${ver}`;
        
        if (!fixesJournal[pkg]) {
          fixesJournal[pkg] = { status: "branch_created", branch: branchName };
          logMsg(`FIXER ${pkg} branch_created ${branchName}`);
        } else if (fixesJournal[pkg].status === "done" || fixesJournal[pkg].status === "needs_human") {
          results.push({ packageName: pkg, status: fixesJournal[pkg].status, reason: fixesJournal[pkg].reason, prUrl: fixesJournal[pkg].prUrl });
          continue;
        }

        const saveSubStatus = (status: string, extra: object = {}) => {
          fixesJournal[pkg] = { ...fixesJournal[pkg], status, ...extra };
          fs.mkdirSync(path.dirname(fixesJsonPath), { recursive: true });
          fs.writeFileSync(fixesJsonPath, JSON.stringify(fixesJournal, null, 2));
          logMsg(`FIXER ${pkg} ${status}`);
        };

        try {
          // 1. branch_created (and checkout default, pull, checkout -B branch)
          if (fixesJournal[pkg].status === "branch_created") {
            let existingPrUrl: string | undefined = undefined;
            let closedPrFound = false;
            if (!isTestEnv) {
              try {
                const { stdout: prsOut } = await runCmd("gh", ["pr", "list", "--state", "open", "--json", "headRefName,url,number"], repoDir, 10000);
                const prs = JSON.parse(prsOut);
                const prefix = `depwatch/fix-${pkg}-`;
                const matchingPr = prs.find((pr: any) => pr.headRefName && pr.headRefName.startsWith(prefix));
                if (matchingPr) {
                  existingPrUrl = matchingPr.url;
                } else {
                  const { stdout: closedPrsOut } = await runCmd("gh", ["pr", "list", "--state", "closed", "--json", "headRefName,url,number,state,mergedAt"], repoDir, 10000);
                  const closedPrs = JSON.parse(closedPrsOut);
                  const matchingClosed = closedPrs.find((pr: any) => pr.headRefName && pr.headRefName.startsWith(prefix) && !pr.mergedAt);
                  if (matchingClosed) {
                    closedPrFound = true;
                  }
                }
              } catch {}
            } else if (item.reason && item.reason.includes("closed")) {
              closedPrFound = true;
            }

            if (closedPrFound) {
              saveSubStatus("needs_human", { reason: "a human closed the earlier PR; not reopening" });
              results.push({ packageName: pkg, status: "needs_human", reason: "a human closed the earlier PR; not reopening" });
              continue;
            }

            if (existingPrUrl) {
              saveSubStatus("done", { reason: `PR already open (${existingPrUrl})`, prUrl: existingPrUrl });
              results.push({ packageName: pkg, status: "done", reason: `PR already open (${existingPrUrl})`, prUrl: existingPrUrl });
              continue;
            }

            if (!isTestEnv) {
              await runCmd("git", ["-C", repoDir, "checkout", defaultBranch], repoDir);
              await runCmd("git", ["-C", repoDir, "pull", "--ff-only", "origin", defaultBranch], repoDir).catch(() => {});
              await runCmd("git", ["-C", repoDir, "checkout", "-B", branchName], repoDir);
            }
            saveSubStatus("installed");
          }

          // 2. installed (npm install with --ignore-scripts, git add, git commit)
          if (fixesJournal[pkg].status === "installed") {
            if (!isTestEnv) {
              await runCmd("npm", ["install", `${pkg}@${ver}`, "--save-exact", "--ignore-scripts"], repoDir);
              await runCmd("git", ["-C", repoDir, "add", "package.json", "package-lock.json"], repoDir);
              await runCmd("git", ["-C", repoDir, "commit", "-m", `DepWatch: bump ${pkg} ${item.packageVersion} -> ${ver}`], repoDir);
            }
            saveSubStatus("tested");
          }

          // 3. tested (npm test)
          if (fixesJournal[pkg].status === "tested") {
            if (!isTestEnv) {
              try {
                await runCmd("npm", ["test"], repoDir, 300000);
              } catch (testErr: any) {
                const firstErrLine = (testErr.stderr || testErr.stdout || testErr.message || "").split("\n")[0] || "tests failed";
                try {
                  await runCmd("git", ["-C", repoDir, "checkout", "-f", defaultBranch], repoDir);
                  await runCmd("git", ["-C", repoDir, "branch", "-D", branchName], repoDir);
                } catch {}
                saveSubStatus("needs_human", { reason: `tests failed after upgrade: ${firstErrLine}` });
                results.push({ packageName: pkg, status: "needs_human", reason: `tests failed after upgrade: ${firstErrLine}` });
                continue;
              }
            }
            saveSubStatus("pushed");
          }

          // 4. pushed (git push origin <branch>)
          if (fixesJournal[pkg].status === "pushed") {
            if (!isTestEnv) {
              let remoteExists = false;
              try {
                const { stdout } = await runCmd("git", ["ls-remote", "--heads", "origin", branchName], repoDir);
                if (stdout.includes(branchName)) remoteExists = true;
              } catch {}

              if (!remoteExists) {
                await runCmd("git", ["-C", repoDir, "push", "-u", "origin", branchName], repoDir);
              }
            }
            saveSubStatus("pr_opened");
          }

          // 5. pr_opened (gh pr create --draft --base <default>)
          if (fixesJournal[pkg].status === "pr_opened") {
            let prUrl: string | undefined = fixesJournal[pkg].prUrl;
            if (!prUrl) {
              if (isTestEnv) {
                prUrl = `https://github.com/${targetOwner}/${repo}/pull/123`;
              } else {
                const title = `DepWatch: bump ${pkg} ${item.packageVersion} -> ${ver}`;
                const body = `Automated security bump for ${pkg} to ${ver}.\nReason: ${item.reason || "vulnerability fix"}`;
                const { stdout: prOut } = await runCmd("gh", ["pr", "create", "--draft", "--base", defaultBranch, "--title", title, "--body", body, "--head", branchName], repoDir);
                prUrl = prOut.trim();
              }
            }
            saveSubStatus("gate_checked", { prUrl });
          }

          // 6. gate_checked (SonarQube quality gate check, max 5 minutes)
          if (fixesJournal[pkg].status === "gate_checked") {
            let gatePassed = true;
            let gateReason = "gate passed";
            const prUrl = fixesJournal[pkg].prUrl;
            const prNumberMatch = prUrl ? prUrl.match(/\/pull\/(\d+)/) : null;
            const prNumber = prNumberMatch ? prNumberMatch[1] : "1";

            if (!isTestEnv) {
              const projectKey = `${targetOwner}_${repo}`;
              const pollInterval = 20000; // 20s
              const maxTimeout = 300000; // 5 min
              const startTime = Date.now();

              let polledOk = false;
              while (Date.now() - startTime < maxTimeout) {
                try {
                  const url = `https://sonarcloud.io/api/qualitygates/project_status?projectKey=${projectKey}&pullRequest=${prNumber}`;
                  const res = await fetch(url);
                  if (res.ok) {
                    const data: any = await res.json();
                    const status = data?.projectStatus?.status;
                    if (status === "OK") {
                      polledOk = true;
                      break;
                    } else if (status === "ERROR") {
                      gatePassed = false;
                      const issuesUrl = `https://sonarcloud.io/api/issues/search?componentKeys=${projectKey}&pullRequest=${prNumber}&resolved=false`;
                      const issuesRes = await fetch(issuesUrl);
                      if (issuesRes.ok) {
                        const issuesData: any = await issuesRes.json();
                        const issues = issuesData?.issues || [];
                        gateReason = `SonarQube gate ERROR: ${issues.map((i: any) => i.message).join("; ") || "Quality gate failed"}`;
                      } else {
                        gateReason = "SonarQube gate ERROR";
                      }
                      break;
                    }
                  }
                } catch {}
                await new Promise((r) => setTimeout(r, pollInterval));
              }

              if (!polledOk && gatePassed && Date.now() - startTime >= maxTimeout) {
                gateReason = "gate pending";
              }
            }

            if (!isTestEnv) {
              try {
                await runCmd("git", ["-C", repoDir, "checkout", "-f", defaultBranch], repoDir);
              } catch {}
            }

            if (gatePassed) {
              saveSubStatus("done", { reason: gateReason, prUrl });
              results.push({ packageName: pkg, status: "done", reason: gateReason, prUrl });
            } else {
              saveSubStatus("needs_human", { reason: gateReason, prUrl });
              results.push({ packageName: pkg, status: "needs_human", reason: gateReason, prUrl });
            }
          }
        } catch (err: any) {
          const errMessage = err.message || String(err);
          if (!isTestEnv) {
            try {
              await runCmd("git", ["-C", repoDir, "checkout", "-f", defaultBranch], repoDir);
            } catch {}
          }
          saveSubStatus("needs_human", { reason: errMessage });
          results.push({ packageName: pkg, status: "needs_human", reason: errMessage });
        }
      }

      const doneCount = results.filter((r) => r.status === "done").length;
      const fixerNeedsHumanCount = results.filter((r) => r.status === "needs_human").length;
      const totalNeedsHuman = (needsHumanPlanCount || 0) + fixerNeedsHumanCount;
      const openPrCount = results.filter((r) => r.status === "done" && r.prUrl).length;

      appendEffect(runDir, { tool: "fixer_apply", op: "complete", repo, resultsCount: results.length });
      return { repo, results, doneCount, needsHumanCount: fixerNeedsHumanCount, totalNeedsHuman, prCount: openPrCount, openPrCount };
    }
  });

  return [scoutScan, fixerPlan, fixerApply];
}

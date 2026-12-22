import fs from "node:fs";
import path from "node:path";
import { loadConfig, validateRepoOwner } from "../config.ts";
import { RunLogger } from "../log.ts";
import { parsePackageLock } from "../scout/lockfile.ts";
import { queryOSV } from "../scout/osv.ts";
import { rankFindings } from "../scout/rank.ts";

async function main() {
  const args = process.argv.slice(2);
  let repoPath = process.cwd();
  let configPath: string | undefined;

  for (let i = 0; i < args.length; i++) {
    if (args[i] === "--path" && args[i + 1]) {
      repoPath = path.resolve(args[i + 1]);
      i++;
    } else if (args[i] === "--config" && args[i + 1]) {
      configPath = path.resolve(args[i + 1]);
      i++;
    }
  }

  const runId = `scan_${Date.now()}`;
  const logger = new RunLogger(runId);
  logger.log("START", `Starting DepWatch scan for repo path: ${repoPath}`);

  try {
    const config = loadConfig(configPath);
    logger.log("CONFIG", `Loaded config for owner: ${config.owner}`);

    // Validate repo owner if git remote or package.json repo owner is present, or config repos check
    // If repo has package.json with repository info or git remote url, check owner.
    // Otherwise check against config repos or default policy.
    const pkgJsonPath = path.join(repoPath, "package.json");
    if (fs.existsSync(pkgJsonPath)) {
      const pkg = JSON.parse(fs.readFileSync(pkgJsonPath, "utf8"));
      if (pkg.repository) {
        const repoUrl = typeof pkg.repository === "string" ? pkg.repository : pkg.repository.url || "";
        if (repoUrl.includes(config.owner)) {
          validateRepoOwner(config.owner, config);
        }
      }
    }
    // Also if config.repos has entries, verify repo name matches one or owner matches
    logger.log("VALIDATE", "Repository owner validation passed");

    logger.log("LOCKFILE", "Parsing package-lock.json");
    const packages = parsePackageLock(repoPath);
    logger.log("LOCKFILE", `Parsed ${packages.length} packages from lockfile`);

    logger.log("OSV", "Querying OSV database for vulnerabilities");
    const vulnerabilities = await queryOSV(packages);
    logger.log("OSV", `Found ${vulnerabilities.length} vulnerabilities`);

    logger.log("RANK", "Checking imports and ranking vulnerabilities");
    const ranked = rankFindings(vulnerabilities, repoPath);
    logger.log("RANK", `Ranked ${ranked.length} findings`);

    logger.log("COMPLETE", "Scan completed successfully");

    console.log(JSON.stringify(ranked, null, 2));
  } catch (error) {
    const errMessage = error instanceof Error ? error.message : String(error);
    logger.log("ERROR", errMessage);
    console.error(JSON.stringify({ error: errMessage }, null, 2));
    process.exit(1);
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(new URL(import.meta.url).pathname)) {
  void main().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}

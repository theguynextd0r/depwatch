import fs from "node:fs";
import path from "node:path";

export interface PackageInfo {
  name: string;
  version: string;
  direct: boolean;
  parent?: string;
}

export function parsePackageLock(repoPath: string): PackageInfo[] {
  const lockPath = path.join(repoPath, "package-lock.json");
  if (!fs.existsSync(lockPath)) {
    throw new Error(`package-lock.json not found at ${lockPath}`);
  }

  const raw = fs.readFileSync(lockPath, "utf8");
  const lock = JSON.parse(raw);

  const packagesMap = lock.packages;
  if (!packagesMap || typeof packagesMap !== "object") {
    throw new Error("Invalid package-lock.json: missing 'packages' map (v2/v3 required).");
  }

  const rootPkg = packagesMap[""] || {};
  const rootDependencies = rootPkg.dependencies || {};
  const rootDevDependencies = rootPkg.devDependencies || {};
  const directDeps = new Set([
    ...Object.keys(rootDependencies),
    ...Object.keys(rootDevDependencies)
  ]);

  const results: Map<string, PackageInfo> = new Map();

  // First pass: identify direct dependencies and direct package-lock entries
  for (const [key, value] of Object.entries(packagesMap)) {
    if (key === "") continue;
    const pkg = value as { name?: string; version?: string; dependencies?: Record<string, string> };
    if (!pkg.version) continue;

    let name = pkg.name;
    if (!name) {
      const parts = key.split("node_modules/");
      name = parts[parts.length - 1];
    }
    if (!name) continue;

    // direct = listed in packages[""].dependencies or devDependencies of package-lock.json. Everything else is transitive
    const direct = directDeps.has(name);

    let parent: string | undefined = undefined;
    if (!direct) {
      // Find parent: check which package lists this package in its dependencies
      for (const [otherKey, otherVal] of Object.entries(packagesMap)) {
        if (otherKey === "") continue;
        const otherPkg = otherVal as { name?: string; dependencies?: Record<string, string> };
        if (otherPkg.dependencies && otherPkg.dependencies[name]) {
          let otherName = otherPkg.name;
          if (!otherName) {
            const parts = otherKey.split("node_modules/");
            otherName = parts[parts.length - 1];
          }
          if (otherName) {
            parent = otherName;
            break;
          }
        }
      }
      if (!parent) {
        const segments = key.split("node_modules/").filter(Boolean);
        if (segments.length >= 2) {
          parent = segments[segments.length - 2];
        }
      }
    }

    const identifier = `${name}@${pkg.version}`;
    if (!results.has(identifier)) {
      results.set(identifier, {
        name,
        version: pkg.version,
        direct,
        parent
      });
    }
  }

  return Array.from(results.values());
}

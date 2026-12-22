import fs from "node:fs";
import path from "node:path";

export interface PackageInfo {
  name: string;
  version: string;
  direct: boolean;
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

  // Also check top-level dependencies for direct determination if needed
  const rootPkg = packagesMap[""] || {};
  const rootDependencies = rootPkg.dependencies || {};
  const rootDevDependencies = rootPkg.devDependencies || {};
  const directDeps = new Set([
    ...Object.keys(rootDependencies),
    ...Object.keys(rootDevDependencies)
  ]);

  const results: Map<string, PackageInfo> = new Map();

  for (const [key, value] of Object.entries(packagesMap)) {
    if (key === "") continue; // skip root node itself
    const pkg = value as { name?: string; version?: string };
    if (!pkg.version) continue;

    // key is usually "node_modules/foo" or "node_modules/bar/node_modules/foo"
    // Extract package name from key or pkg.name
    let name = pkg.name;
    if (!name) {
      const parts = key.split("node_modules/");
      name = parts[parts.length - 1];
    }
    if (!name) continue;

    const direct = directDeps.has(name) || key === `node_modules/${name}`;

    // If multiple versions exist, keep or deduplicate, or store all. Storing latest/first or unique by name+version.
    const identifier = `${name}@${pkg.version}`;
    if (!results.has(identifier)) {
      results.set(identifier, {
        name,
        version: pkg.version,
        direct
      });
    }
  }

  return Array.from(results.values());
}

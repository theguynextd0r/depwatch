import fs from "node:fs";
import path from "node:path";

export function checkImports(repoPath: string, packageName: string): boolean {
  const srcDirs = ["src", "lib", "app", "."];
  const visited = new Set<string>();

  for (const dirName of srcDirs) {
    const targetDir = path.resolve(repoPath, dirName);
    if (!fs.existsSync(targetDir)) continue;

    const files = getSourceFiles(targetDir, visited);
    for (const filePath of files) {
      // Skip node_modules or .git or build outputs
      if (filePath.includes("node_modules") || filePath.includes(".git") || filePath.includes("dist")) {
        continue;
      }

      try {
        const content = fs.readFileSync(filePath, "utf8");
        if (isPackageImported(content, packageName)) {
          return true;
        }
      } catch {
        // ignore read errors
      }
    }
  }

  return false;
}

function getSourceFiles(dir: string, visited: Set<string>): string[] {
  const results: string[] = [];
  try {
    const entries = fs.readdirSync(dir, { withFileTypes: true });
    for (const entry of entries) {
      const fullPath = path.join(dir, entry.name);
      if (visited.has(fullPath)) continue;
      visited.add(fullPath);

      if (entry.isDirectory()) {
        if (entry.name === "node_modules" || entry.name === ".git" || entry.name === "dist") {
          continue;
        }
        results.push(...getSourceFiles(fullPath, visited));
      } else if (entry.isFile()) {
        const ext = path.extname(entry.name);
        if ([".js", ".ts", ".mjs", ".cjs", ".jsx", ".tsx"].includes(ext)) {
          results.push(fullPath);
        }
      }
    }
  } catch {
    // ignore
  }
  return results;
}

function isPackageImported(content: string, packageName: string): boolean {
  // Check common require / import patterns
  // e.g. require('pkg'), require("pkg/sub"), require('pkg/sub/path'), import ... from 'pkg', import('pkg')
  const escapedPkg = packageName.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  
  const patterns = [
    new RegExp(`\\brequire\\s*\\(\\s*['"]${escapedPkg}(?:\\/[^'"]*)?['"]\\s*\\)`, "m"),
    new RegExp(`\\bimport\\s+[^;]*?\\s+from\\s+['"]${escapedPkg}(?:\\/[^'"]*)?['"]`, "m"),
    new RegExp(`\\bimport\\s*\\(\\s*['"]${escapedPkg}(?:\\/[^'"]*)?['"]\\s*\\)`, "m"),
    new RegExp(`\\bexport\\s+[^;]*?\\s+from\\s+['"]${escapedPkg}(?:\\/[^'"]*)?['"]`, "m")
  ];

  for (const pattern of patterns) {
    if (pattern.test(content)) {
      return true;
    }
  }

  return false;
}

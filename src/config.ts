import fs from "node:fs";
import path from "node:path";

export interface DepWatchConfig {
  owner: string;
  repos: string[];
}

export function loadConfig(configPath?: string): DepWatchConfig {
  const resolvedPath = configPath || path.resolve(process.cwd(), "depwatch.config.json");
  if (!fs.existsSync(resolvedPath)) {
    throw new Error(`Config file not found at ${resolvedPath}`);
  }
  const raw = fs.readFileSync(resolvedPath, "utf8");
  const config = JSON.parse(raw) as DepWatchConfig;
  if (!config.owner || typeof config.owner !== "string") {
    throw new Error("Invalid config: 'owner' string is required.");
  }
  return config;
}

export function validateRepoOwner(repoOwner: string, config: DepWatchConfig): void {
  if (repoOwner !== config.owner) {
    throw new Error(`Security violation: Repository owner '${repoOwner}' does not match configured owner '${config.owner}'.`);
  }
}

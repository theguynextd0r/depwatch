import { VulnerabilityFinding } from "./osv.ts";
import { checkImports } from "./imports.ts";

export interface RankedFinding extends VulnerabilityFinding {
  score: number;
  reason: string;
  imported: boolean;
}

export function rankFindings(findings: VulnerabilityFinding[], repoPath: string): RankedFinding[] {
  const ranked: RankedFinding[] = [];

  for (const finding of findings) {
    let score = 0;
    const reasons: string[] = [];

    // Severity weight
    const sev = finding.severity.toUpperCase();
    if (sev === "CRITICAL") {
      score += 100;
      reasons.push("Critical severity");
    } else if (sev === "HIGH") {
      score += 75;
      reasons.push("High severity");
    } else if (sev === "MODERATE" || sev === "MEDIUM") {
      score += 50;
      reasons.push("Moderate severity");
    } else {
      score += 25;
      reasons.push("Low severity");
    }

    if (finding.cvssScore !== undefined) {
      reasons.push(`CVSS ${finding.cvssScore}`);
    }

    // Direct dependency bonus
    if (finding.direct) {
      score += 50;
      reasons.push("direct dependency");
    } else {
      reasons.push("transitive dependency");
    }

    // Imported bonus
    const imported = checkImports(repoPath, finding.packageName);
    if (imported) {
      score += 30;
      reasons.push("imported in source");
    } else {
      reasons.push("not imported in source");
    }

    if (finding.fixedVersion) {
      reasons.push(`fix available (${finding.fixedVersion})`);
    }

    const reason = `${finding.packageName}@${finding.packageVersion} (${finding.id}): ${reasons.join(", ")}.`;

    ranked.push({
      ...finding,
      score,
      reason,
      imported
    });
  }

  // Sort descending by score
  ranked.sort((a, b) => b.score - a.score);

  return ranked;
}

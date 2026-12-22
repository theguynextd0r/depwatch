import { PackageInfo } from "./lockfile.ts";

export interface VulnerabilityFinding {
  id: string;
  aliases: string[];
  summary: string;
  severity: string;
  cvssScore?: number;
  fixedVersion?: string;
  packageName: string;
  packageVersion: string;
  direct: boolean;
}

interface OSVQueryPackage {
  name: string;
  ecosystem: string;
}

interface OSVQueryVersion {
  version: string;
  package: OSVQueryPackage;
}

interface OSVBatchQuery {
  queries: OSVQueryVersion[];
}

interface OSVVulnerabilityRef {
  id: string;
  modified?: string;
}

interface OSVVulnerabilityResult {
  vulns?: OSVVulnerabilityRef[];
}

interface OSVBatchResponse {
  results: OSVVulnerabilityResult[];
}

interface OSVSeverity {
  type: string;
  score: string;
}

interface OSVAffected {
  package?: {
    name?: string;
    ecosystem?: string;
  };
  ranges?: Array<{
    type: string;
    events?: Array<{ introduced?: string; fixed?: string }>;
  }>;
}

interface OSVDetailResponse {
  id: string;
  aliases?: string[];
  summary?: string;
  details?: string;
  severity?: OSVSeverity[];
  database_specific?: {
    severity?: string;
  };
  affected?: OSVAffected[];
}

export function compareSemver(v1: string, v2: string): number {
  const p1 = v1.split(".").map(Number);
  const p2 = v2.split(".").map(Number);
  for (let i = 0; i < Math.max(p1.length, p2.length); i++) {
    const n1 = p1[i] || 0;
    const n2 = p2[i] || 0;
    if (n1 !== n2) {
      return n1 - n2;
    }
  }
  return 0;
}

export function findFixedVersion(affectedRanges: Array<{ type: string; events?: Array<{ introduced?: string; fixed?: string; last_affected?: string }> }>, installedVersion: string): string | undefined {
  let bestFix: string | undefined = undefined;

  for (const range of affectedRanges) {
    if (!range.events) continue;
    let introduced: string | undefined = undefined;
    let fixed: string | undefined = undefined;
    let lastAffected: string | undefined = undefined;

    for (const event of range.events) {
      if (event.introduced !== undefined) introduced = event.introduced;
      if (event.fixed !== undefined) fixed = event.fixed;
      if (event.last_affected !== undefined) lastAffected = event.last_affected;
    }

    // Check if installedVersion falls within this range [introduced, fixed) or [introduced, last_affected]
    let inRange = false;
    const isIntroducedZero = introduced === undefined || introduced === "0" || introduced === "0.0.0";
    
    // Check lower bound
    const satisfiesIntroduced = isIntroducedZero || (introduced !== undefined && compareSemver(installedVersion, introduced) >= 0);
    
    // Check upper bound
    let satisfiesUpper = false;
    if (fixed !== undefined) {
      satisfiesUpper = compareSemver(installedVersion, fixed) < 0;
    } else if (lastAffected !== undefined) {
      satisfiesUpper = compareSemver(installedVersion, lastAffected) <= 0;
    } else {
      // If no fixed or last_affected, range goes up to infinity (or unpatched)
      satisfiesUpper = true;
    }

    if (satisfiesIntroduced && satisfiesUpper) {
      if (fixed !== undefined && compareSemver(fixed, installedVersion) > 0) {
        if (!bestFix || compareSemver(fixed, bestFix) < 0) {
          bestFix = fixed;
        }
      }
    }
  }

  return bestFix;
}

async function fetchWithRetry(url: string, options: RequestInit, retries = 3, backoff = 1000): Promise<Response> {
  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 10000);
      const res = await fetch(url, { ...options, signal: controller.signal });
      clearTimeout(timeoutId);

      if ((res.status === 429 || res.status >= 500) && attempt < retries) {
        await new Promise((resolve) => setTimeout(resolve, backoff * Math.pow(2, attempt)));
        continue;
      }
      return res;
    } catch (err) {
      if (attempt === retries) throw err;
      await new Promise((resolve) => setTimeout(resolve, backoff * Math.pow(2, attempt)));
    }
  }
  throw new Error(`Failed to fetch ${url} after ${retries} retries`);
}

export async function queryOSV(packages: PackageInfo[]): Promise<VulnerabilityFinding[]> {
  if (packages.length === 0) return [];

  const queries: OSVQueryVersion[] = packages.map((pkg) => ({
    version: pkg.version,
    package: {
      name: pkg.name,
      ecosystem: "npm"
    }
  }));

  const batchBody: OSVBatchQuery = { queries };

  const res = await fetchWithRetry("https://api.osv.dev/v1/querybatch", {
    method: "POST",
    headers: {
      "Content-Type": "application/json"
    },
    body: JSON.stringify(batchBody)
  }, 3, 500);

  if (!res.ok) {
    throw new Error(`OSV batch query failed with status ${res.status}`);
  }

  const data = (await res.json()) as OSVBatchResponse;
  const findings: VulnerabilityFinding[] = [];
  const vulnIdsToFetch = new Set<string>();
  const vulnPkgMap = new Map<string, { name: string; version: string; direct: boolean }>();

  if (!data.results) return [];

  for (let i = 0; i < data.results.length; i++) {
    const result = data.results[i];
    const pkg = packages[i];
    if (result && result.vulns) {
      for (const vulnRef of result.vulns) {
        vulnIdsToFetch.add(vulnRef.id);
        // Track which package associated with this vuln ref if needed, or fetch details for each unique vuln
      }
    }
  }

  // Fetch details for each unique vuln ID
  for (const vulnId of vulnIdsToFetch) {
    try {
      const detailRes = await fetchWithRetry(`https://api.osv.dev/v1/vulns/${vulnId}`, {
        method: "GET"
      }, 3, 500);

      if (!detailRes.ok) continue;
      const detail = (await detailRes.json()) as OSVDetailResponse;

      const id = detail.id;
      const aliases = detail.aliases || [];
      const summary = detail.summary || detail.details || "No summary provided";
      
      let severity = "MODERATE";
      let cvssScore: number | undefined;

      if (detail.severity) {
        for (const sev of detail.severity) {
          if (sev.type === "CVSS_V3" || sev.type === "CVSS_V2") {
            const parsedScore = Number.parseFloat(sev.score);
            if (!Number.isNaN(parsedScore)) {
              cvssScore = parsedScore;
              if (cvssScore >= 9.0) severity = "CRITICAL";
              else if (cvssScore >= 7.0) severity = "HIGH";
              else if (cvssScore >= 4.0) severity = "MODERATE";
              else severity = "LOW";
            }
          }
        }
      }

      if (!cvssScore && detail.database_specific?.severity) {
        severity = detail.database_specific.severity.toUpperCase();
      }

      // Associate with matching packages in our lockfile list
      for (let i = 0; i < data.results.length; i++) {
        const result = data.results[i];
        const pkg = packages[i];
        if (result && result.vulns?.some((v) => v.id === id)) {
          // Find fixed version for npm packages
          let fixedVersion: string | undefined;
          if (detail.affected) {
            for (const aff of detail.affected) {
              if (aff.package?.ecosystem === "npm" && aff.ranges) {
                for (const range of aff.ranges) {
                  const fix = findFixedVersion([range], pkg.version);
                  if (fix) {
                    if (!fixedVersion || compareSemver(fix, fixedVersion) < 0) {
                      fixedVersion = fix;
                    }
                  }
                }
              }
            }
          }

          findings.push({
            id,
            aliases,
            summary,
            severity,
            cvssScore,
            fixedVersion,
            packageName: pkg.name,
            packageVersion: pkg.version,
            direct: pkg.direct
          });
        }
      }
    } catch {
      // ignore individual vuln fetch failure
    }
  }

  // Deduplicate findings by id + packageName + packageVersion
  const uniqueFindings = new Map<string, VulnerabilityFinding>();
  for (const f of findings) {
    const key = `${f.id}:${f.packageName}:${f.packageVersion}`;
    if (!uniqueFindings.has(key)) {
      uniqueFindings.set(key, f);
    }
  }

  return Array.from(uniqueFindings.values());
}

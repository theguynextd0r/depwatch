# DepWatch

DepWatch is an overnight dependency-security agent team for the WeMakeDevs Night Shift hackathon.

## Status: Phase 1 (Project Skeleton + Scout Scanner)

Phase 1 provides the deterministic base scanner:
- Config & Owner Safety (`depwatch.config.json` with strict repository owner validation)
- Secure Logging & Secret Redaction (`runs/<runId>/run.log` and `events.jsonl`)
- Scout Lockfile Parser (`package-lock.json` v2/v3 support)
- OSV Integration (`https://api.osv.dev/v1/querybatch` and vuln details with retry & timeout)
- Import Check (static source analysis checking require/import usage)
- Vulnerability Ranking (severity weighting, direct/transitive bonus, import bonus, automated reasons)
- CLI Scanner (`npm run scan -- --path <repo dir>`)
- Test suite with Vitest and fixtures

## AI Tools Used
- **Tirion**: Main agent implementation and coordination
- **Claude**: Planning and architecture guidance

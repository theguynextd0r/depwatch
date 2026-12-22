# Prompt 01: project skeleton + Scout scanner (no LLM, no Omega yet)

Project: DepWatch, an overnight dependency-security agent team for the WeMakeDevs Night Shift hackathon.
Later phases add Omega agents (Scout + Fixer). This phase builds only the deterministic base.

Stack: TypeScript, Node 22, ESM, tsx to run, vitest for tests. No other frameworks.

Build:
1. package.json scripts: build, test, scan. tsconfig strict. Keep .gitignore entries that exist.
2. depwatch.config.json: { "owner": "theguynextd0r", "repos": [] }.
   src/config.ts loads it and REFUSES any repo whose owner is not the configured owner (safety rule: only my repos).
3. src/log.ts: append-only run log. Each run gets runs/<runId>/run.log (one human line per step,
   ISO timestamp with timezone, step name, short message) and runs/<runId>/events.jsonl (same data as JSON).
   Never log secrets: redact anything that looks like a token (gsk_, ghp_, github_pat_, squ_, long hex).
4. src/scout/lockfile.ts: parse package-lock.json v2/v3 ("packages" map) into {name, version, direct: boolean}.
5. src/scout/osv.ts: query https://api.osv.dev/v1/querybatch for the packages, then GET /v1/vulns/{id}
   for details. Extract: id, aliases (CVE), summary, severity (CVSS score if present, else database_specific.severity),
   fixed versions for npm. Use global fetch, timeouts, and retry with backoff on 429/5xx.
6. src/scout/imports.ts: "import check": does the repo's source (excluding node_modules) import/require the package? 
   Call it an import check, not reachability.
7. src/scout/rank.ts: score = severity weight + direct-dependency bonus + imported bonus. Return findings sorted, each with a one-line reason.
8. src/cli/scan.ts: `npm run scan -- --path <repo dir>` runs steps 4-7, logs each step, prints ranked findings as JSON.
9. Tests with fixtures in test/fixtures (a small package-lock.json with lodash 4.17.15 and minimist 1.2.5). Mock fetch; no network in tests.
10. README.md: short "what it does / status: phase 1" section. List AI tools used: Tirion (main), Claude (planning only).

Quality rules (SonarQube Cloud will check every push): small functions, no `any`, handle errors explicitly,
no duplicated code, no secrets in code, no TODO comments left behind.

When done: run the tests, fix failures, then make one git commit. Do not push.

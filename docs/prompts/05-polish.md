# Prompt 05: polish found in the first real run

1. Summary prints "[object Object]": extract the reporter's text (string content, or join text parts) before writing the report.
   Add a "# DepWatch Morning Report - <repo> - <local date/time Africa/Lagos>" title line.
2. Imported check is "no" for lodash/minimist in the real run but correct in tests: make rankFindings / import check scan
   the CLONED repo folder workspaces/<repo> (excluding node_modules), not process.cwd(). Add a test that calls scout_scan's
   ranking with a repo dir different from cwd.
3. fixer_plan rule order: no fixed version -> "no fix published" FIRST, then transitive, then major jump.
4. Omega templates cannot evaluate .length or .filter: make fixer_plan return fixableCount/needsHumanCount and fixer_apply
   return doneCount/needsHumanCount/prCount, and reference those fields in the reporter input.
5. Add {"owner":"theguynextd0r","name":"depwatch"} as a second repo in depwatch.config.json (DepWatch also watches itself).
6. npm test + npm run build pass. No npx, no network. One commit. Do not push.

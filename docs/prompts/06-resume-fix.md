# Prompt 06: two bugs found by the pull-the-plug test

1. Resume picks the wrong night: nightId uses the current minute, so a restart creates a NEW night folder and never
   sees the unfinished run. Fix in src/cli/night.ts: on start, scan runs/night-*/night.json (newest first) and REUSE the
   first night whose deadline is still in the future and that has no "ended" flag; only otherwise create a new night folder.
   When the loop finishes, write "ended": true into night.json. Log "RESUMED night <folder>" to its night.log.
2. Duplicate PRs when the target version changes: before creating a branch, list open PRs whose head branch starts with
   "depwatch/fix-<pkg>-" (gh pr list --state open --json headRefName,url,number). If one exists, record it in fixes.json as
   done with reason "PR already open (<url>)" and skip. Never open a second PR for the same package.
3. Tests (fake runner, temp dirs, fake clock): a restart within the deadline reuses the same night folder and resumes the
   unfinished run (checkpoint present, no done file); an ended night is not reused; an open PR for the package with a
   different version is skipped. npm test + npm run build pass. No npx, no network. One commit. Do not push.

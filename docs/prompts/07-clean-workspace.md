# Prompt 07: crash leaves the clone on a fix branch (found by pull-the-plug test)

1. scout_scan, before scanning a repo that already has a clone: `git fetch origin`, `git checkout -f <default>`,
   `git reset --hard origin/<default>`, `git clean -fd` (execFile args arrays). Scout must ALWAYS scan the default branch.
   Reuse the existing defaultBranch helper; move it to one shared function so Scout and Fixer both use it.
2. Respect human decisions: in fixer_apply only OPEN PRs count as "already open". If a CLOSED, unmerged PR exists for
   depwatch/fix-<pkg>-*, do not reopen or recreate it: record needs_human, reason "a human closed the earlier PR; not reopening".
3. Tests (fake runner): scout resets to the default branch before scanning; a closed PR leads to needs_human and no new branch.
   npm test + npm run build pass. No npx, no network. One commit. Do not push.

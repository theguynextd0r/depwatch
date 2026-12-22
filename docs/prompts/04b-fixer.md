# Prompt 04b: real Fixer with SonarQube gate, crash-safe sub-steps

Add Omega tool "fixer_apply" (after fixer_plan, before reporter) that handles each "fixable" DIRECT finding:
1. Safety: refuse any repo whose owner != config owner. Never push to the default branch, never --force,
   only DRAFT PRs. Run every command through one helper using execFile with an args array (no shell strings)
   and a timeout. npm install always with --ignore-scripts.
2. Idempotent: branch name depwatch/fix-<pkg>-<version>. Before acting, check the journal, `git ls-remote --heads origin <branch>`
   and `gh pr list --head <branch> --state all --json url,number`. If a PR exists, record it and skip.
3. Steps, each saved to fixes.json as a sub-status before the next starts:
   branch_created -> installed (npm install <pkg>@<ver> --save-exact --ignore-scripts) -> tested (npm test, 5 min timeout)
   -> pushed (git push origin <branch>) -> pr_opened (gh pr create --draft, title "DepWatch: bump <pkg> <from> -> <to> (<advisory ids>)",
   body: advisories, test result, runId) -> gate_checked.
   On resume continue from the saved sub-status; never redo a finished sub-step.
   Tests fail -> needs_human, reason "tests failed after upgrade: <first error line>", delete the local branch.
4. SonarQube gate for the PR: poll https://sonarcloud.io/api/qualitygates/project_status?projectKey=<owner>_<repo>&pullRequest=<n>
   every 20 s for up to 10 min. OK -> done ("gate passed"). ERROR -> needs_human with the PR's issues from
   /api/issues/search?componentKeys=<key>&pullRequest=<n>&resolved=false. Timeout -> done, "gate pending" (say so honestly).
5. Log every sub-step to night.log. Morning report shows PR links and gate results.
6. Tests: inject a fake command runner (no real git/gh/npm/network): PR already exists -> skipped; resume from "pushed"
   does not push again; tests fail -> needs_human; gate ERROR -> needs_human. npm test + npm run build pass. One commit. Do not push.
